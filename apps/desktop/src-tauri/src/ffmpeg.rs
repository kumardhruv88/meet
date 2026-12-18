//! FFmpeg as the studio's encoder (docs/17 §2): the web studio records WebM
//! and streams it here; one FFmpeg process encodes H.264/AAC once and fans
//! out to clip segments, an MP4 recording and RTMP destinations.

use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

/// Hardware encoders worth trying, best first, then x264.
#[cfg(target_os = "windows")]
const ENCODERS: &[&str] = &["h264_nvenc", "h264_amf", "h264_qsv", "libx264"];
#[cfg(target_os = "macos")]
const ENCODERS: &[&str] = &["h264_videotoolbox", "libx264"];
#[cfg(not(any(target_os = "windows", target_os = "macos")))]
const ENCODERS: &[&str] = &["h264_nvenc", "libx264"];

/// A command that never opens a console window and stays quiet.
pub fn command(program: &Path) -> Command {
    let mut cmd = Command::new(program);
    cmd.stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null());
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    cmd
}

/// FFmpeg from `WATCHALONG_FFMPEG`, or from the PATH.
pub fn locate() -> Option<PathBuf> {
    if let Ok(custom) = std::env::var("WATCHALONG_FFMPEG") {
        let path = PathBuf::from(custom);
        if path.is_file() {
            return Some(path);
        }
    }
    let path = PathBuf::from("ffmpeg");
    let ok = command(&path).arg("-version").status().map(|s| s.success()).unwrap_or(false);
    ok.then_some(path)
}

/// The first encoder that can actually encode a few frames on this machine
/// (a listed hardware encoder may still lack a GPU or driver).
pub fn probe_encoder(ffmpeg: &Path) -> String {
    for encoder in ENCODERS {
        let ok = command(ffmpeg)
            .args(["-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i"])
            .arg("color=c=black:s=256x144:d=0.2")
            .args(["-frames:v", "3", "-c:v", encoder, "-f", "null", "-"])
            .status()
            .map(|s| s.success())
            .unwrap_or(false);
        if ok {
            return (*encoder).to_string();
        }
    }
    "libx264".to_string()
}

pub struct Outputs {
    /// Directory for one-second clip segments.
    pub segments: Option<PathBuf>,
    pub record: Option<PathBuf>,
    pub rtmp: Vec<String>,
}

pub struct Encoding {
    pub encoder: String,
    pub fps: u32,
    pub video_kbps: u32,
}

/// True when a URL can sit inside an FFmpeg tee list unescaped.
pub fn tee_safe(target: &str) -> bool {
    !target.contains(['|', '[', ']']) && !target.chars().any(char::is_whitespace)
}

/// FFmpeg arguments: WebM on stdin, one H.264/AAC encode, a tee of outputs.
pub fn args(enc: &Encoding, out: &Outputs) -> Vec<String> {
    let fps = enc.fps.clamp(24, 60);
    let kbps = enc.video_kbps.clamp(1_000, 12_000);
    let gop = fps.to_string();
    let mut a: Vec<String> = [
        "-hide_banner", "-loglevel", "error", "-fflags", "+genpts", "-f", "matroska", "-i", "pipe:0",
        "-map", "0:v:0", "-map", "0:a:0?", "-fps_mode", "cfr", "-r",
    ]
    .iter()
    .map(|s| s.to_string())
    .collect();
    a.push(fps.to_string());
    a.extend(["-c:v".into(), enc.encoder.clone()]);
    if enc.encoder == "libx264" {
        a.extend(["-preset", "veryfast", "-tune", "zerolatency"].map(String::from));
    }
    a.extend([
        "-b:v".into(),
        format!("{kbps}k"),
        "-maxrate".into(),
        format!("{kbps}k"),
        "-bufsize".into(),
        format!("{}k", kbps * 2),
        // A keyframe every second: clip segments cut cleanly, RTMP ingests are happy.
        "-g".into(),
        gop.clone(),
        "-keyint_min".into(),
        gop,
        "-force_key_frames".into(),
        "expr:gte(t,n_forced*1)".into(),
        "-pix_fmt".into(),
        "yuv420p".into(),
    ]);
    a.extend(
        ["-c:a", "aac", "-b:a", "160k", "-ar", "48000", "-ac", "2", "-flags", "+global_header", "-f", "tee"]
            .map(String::from),
    );
    let mut targets: Vec<String> = Vec::new();
    if let Some(dir) = &out.segments {
        targets.push(format!(
            "[f=segment:bsfs/v=dump_extra:segment_time={}:segment_format=mpegts:reset_timestamps=1]{}",
            crate::ring::SEGMENT_SECONDS,
            slash(&dir.join("seg%06d.ts"))
        ));
    }
    if let Some(file) = &out.record {
        targets.push(format!(
            "[f=mp4:movflags=+frag_keyframe+empty_moov+default_base_moof]{}",
            slash(file)
        ));
    }
    for url in out.rtmp.iter().filter(|u| tee_safe(u)) {
        // One failing platform must not stop the others.
        targets.push(format!("[f=flv:onfail=ignore]{url}"));
    }
    a.push(targets.join("|"));
    a
}

/// Joins clip segments into an MP4 without re-encoding.
pub fn concat_args(list: &Path, out: &Path) -> Vec<String> {
    vec![
        "-hide_banner".into(),
        "-loglevel".into(),
        "error".into(),
        "-y".into(),
        "-f".into(),
        "concat".into(),
        "-safe".into(),
        "0".into(),
        "-i".into(),
        slash(list),
        "-c".into(),
        "copy".into(),
        "-movflags".into(),
        "+faststart".into(),
        slash(out),
    ]
}

/// FFmpeg reads forward slashes everywhere, including inside tee lists on Windows.
fn slash(path: &Path) -> String {
    path.to_string_lossy().replace('\\', "/")
}

#[cfg(test)]
mod tests {
    use super::*;

    fn enc(encoder: &str) -> Encoding {
        Encoding { encoder: encoder.into(), fps: 60, video_kbps: 6_000 }
    }

    #[test]
    fn builds_one_encode_with_every_output() {
        let a = args(
            &enc("libx264"),
            &Outputs {
                segments: Some(PathBuf::from("C:\\tmp\\segs")),
                record: Some(PathBuf::from("/v/rec.mp4")),
                rtmp: vec!["rtmp://live.twitch.tv/app/key".into(), "rtmp://bad|url".into()],
            },
        );
        let tee = a.last().unwrap();
        assert!(tee.contains("segment_time=1"));
        assert!(tee.contains("C:/tmp/segs/seg%06d.ts"));
        assert!(tee.contains("[f=mp4:movflags=+frag_keyframe+empty_moov+default_base_moof]/v/rec.mp4"));
        assert!(tee.ends_with("[f=flv:onfail=ignore]rtmp://live.twitch.tv/app/key"));
        assert!(!tee.contains("bad"));
        assert!(a.windows(2).any(|w| w == ["-preset", "veryfast"]));
        assert!(a.windows(2).any(|w| w == ["-g", "60"]));
        assert!(a.windows(2).any(|w| w == ["-b:v", "6000k"]));
    }

    #[test]
    fn clamps_and_skips_x264_options_for_hardware() {
        let a = args(
            &Encoding { encoder: "h264_nvenc".into(), fps: 240, video_kbps: 50_000 },
            &Outputs { segments: None, record: None, rtmp: vec![] },
        );
        assert!(!a.contains(&"-preset".to_string()));
        assert!(a.windows(2).any(|w| w == ["-r", "60"]));
        assert!(a.windows(2).any(|w| w == ["-b:v", "12000k"]));
    }

    #[test]
    fn tee_safety_and_concat() {
        assert!(tee_safe("rtmps://ingest.example/app/abc-123"));
        assert!(!tee_safe("rtmp://x/a b"));
        assert!(!tee_safe("rtmp://x/[a]"));
        let c = concat_args(Path::new("C:\\t\\list.txt"), Path::new("C:\\v\\clip.mp4"));
        assert_eq!(c.last().unwrap(), "C:/v/clip.mp4");
        assert!(c.contains(&"C:/t/list.txt".to_string()));
    }
}
