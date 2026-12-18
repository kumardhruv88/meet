//! WatchAlong desktop: the website in a native window, plus the studio
//! commands the Go Live panel calls through `window.__TAURI_INTERNALS__`
//! (apps/web/src/lib/desktop.ts).

mod ffmpeg;
mod ring;

use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdin, Stdio};
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use tauri::{ipc::InvokeBody, AppHandle, Manager, State, WebviewUrl, WebviewWindowBuilder};

/// Where the window points; `WATCHALONG_URL` overrides it (staging, local dev).
fn app_url() -> String {
    std::env::var("WATCHALONG_URL").unwrap_or_else(|_| {
        if cfg!(debug_assertions) {
            "http://localhost:3000".into()
        } else {
            "https://watchalong.app".into()
        }
    })
}

#[derive(Clone)]
struct Tools {
    ffmpeg: PathBuf,
    encoder: String,
}

struct Pipeline {
    child: Child,
    stdin: Option<ChildStdin>,
    segments: Option<PathBuf>,
    record: Option<PathBuf>,
    clip_seconds: u32,
    writes: u64,
}

#[derive(Default)]
struct Studio {
    tools: Mutex<Option<Option<Tools>>>,
    pipeline: Mutex<Option<Pipeline>>,
}

impl Studio {
    /// Finds FFmpeg and its best encoder once.
    fn tools(&self) -> Option<Tools> {
        let mut cached = self.tools.lock().expect("studio lock");
        if cached.is_none() {
            *cached = Some(ffmpeg::locate().map(|path| {
                let encoder = ffmpeg::probe_encoder(&path);
                Tools { ffmpeg: path, encoder }
            }));
        }
        cached.clone().flatten()
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Capabilities {
    version: String,
    ffmpeg: bool,
    encoder: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct PipelineOptions {
    rtmp: Vec<String>,
    record: bool,
    clip_seconds: u32,
    fps: u32,
    video_kbps: u32,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct PipelineState {
    running: bool,
    record_path: Option<String>,
}

fn now_secs() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0)
}

/// `Videos/WatchAlong`, created on demand.
fn videos_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let base = app.path().video_dir().or_else(|_| app.path().home_dir()).map_err(|e| e.to_string())?;
    let dir = base.join("WatchAlong");
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir)
}

fn segment_indexes(dir: &Path) -> Vec<u64> {
    fs::read_dir(dir)
        .map(|entries| {
            entries
                .filter_map(Result::ok)
                .filter_map(|e| ring::segment_index(&e.file_name().to_string_lossy()))
                .collect()
        })
        .unwrap_or_default()
}

/// Closes FFmpeg's input so it finalises its files, then waits for it.
fn finish(mut pipeline: Pipeline) -> PipelineState {
    drop(pipeline.stdin.take());
    let _ = pipeline.child.wait();
    if let Some(dir) = &pipeline.segments {
        let _ = fs::remove_dir_all(dir);
    }
    PipelineState { running: false, record_path: pipeline.record.map(|p| p.to_string_lossy().into_owned()) }
}

#[tauri::command]
async fn studio_capabilities(app: AppHandle, studio: State<'_, Studio>) -> Result<Capabilities, String> {
    let tools = studio.tools();
    Ok(Capabilities {
        version: app.package_info().version.to_string(),
        ffmpeg: tools.is_some(),
        encoder: tools.map(|t| t.encoder),
    })
}

#[tauri::command]
async fn pipeline_start(
    app: AppHandle,
    studio: State<'_, Studio>,
    options: PipelineOptions,
) -> Result<PipelineState, String> {
    let tools = studio.tools().ok_or("FFmpeg was not found on this computer.")?;
    if let Some(old) = studio.pipeline.lock().map_err(|e| e.to_string())?.take() {
        finish(old);
    }
    let segments = if options.clip_seconds > 0 {
        let dir = app.path().app_cache_dir().map_err(|e| e.to_string())?.join(format!("clips-{}", now_secs()));
        fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
        Some(dir)
    } else {
        None
    };
    let record = if options.record {
        Some(videos_dir(&app)?.join(format!("watchalong-{}.mp4", now_secs())))
    } else {
        None
    };
    if segments.is_none() && record.is_none() && options.rtmp.is_empty() {
        return Ok(PipelineState { running: false, record_path: None });
    }
    let args = ffmpeg::args(
        &ffmpeg::Encoding { encoder: tools.encoder, fps: options.fps, video_kbps: options.video_kbps },
        &ffmpeg::Outputs { segments: segments.clone(), record: record.clone(), rtmp: options.rtmp },
    );
    let log = app.path().app_log_dir().ok().and_then(|d| {
        fs::create_dir_all(&d).ok()?;
        fs::File::create(d.join("ffmpeg.log")).ok()
    });
    let mut cmd = ffmpeg::command(&tools.ffmpeg);
    cmd.args(&args).stdin(Stdio::piped());
    if let Some(file) = log {
        cmd.stderr(file);
    }
    let mut child = cmd.spawn().map_err(|e| format!("Could not start FFmpeg: {e}"))?;
    let stdin = child.stdin.take();
    *studio.pipeline.lock().map_err(|e| e.to_string())? = Some(Pipeline {
        child,
        stdin,
        segments,
        record: record.clone(),
        clip_seconds: options.clip_seconds,
        writes: 0,
    });
    Ok(PipelineState { running: true, record_path: record.map(|p| p.to_string_lossy().into_owned()) })
}

/// One WebM chunk from the browser's MediaRecorder, as raw bytes.
#[tauri::command]
async fn pipeline_write(studio: State<'_, Studio>, request: tauri::ipc::Request<'_>) -> Result<(), String> {
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err("Expected raw bytes.".into());
    };
    let mut guard = studio.pipeline.lock().map_err(|e| e.to_string())?;
    let pipeline = guard.as_mut().ok_or("The studio pipeline is not running.")?;
    let stdin = pipeline.stdin.as_mut().ok_or("The studio pipeline is closed.")?;
    stdin.write_all(bytes).map_err(|_| "FFmpeg stopped; see ffmpeg.log in the app's log folder.".to_string())?;
    pipeline.writes += 1;
    // Trim the clip buffer every few seconds (chunks arrive four times a second).
    if pipeline.writes % 16 == 0 {
        if let Some(dir) = &pipeline.segments {
            for index in ring::to_prune(&segment_indexes(dir), ring::keep_count(pipeline.clip_seconds)) {
                let _ = fs::remove_file(dir.join(ring::segment_name(index)));
            }
        }
    }
    Ok(())
}

#[tauri::command]
async fn pipeline_stop(studio: State<'_, Studio>) -> Result<PipelineState, String> {
    let taken = studio.pipeline.lock().map_err(|e| e.to_string())?.take();
    Ok(taken.map(finish).unwrap_or(PipelineState { running: false, record_path: None }))
}

/// Saves the last `seconds` of the stream as an MP4 in Videos/WatchAlong.
#[tauri::command]
async fn clip_save(app: AppHandle, studio: State<'_, Studio>, seconds: u32) -> Result<String, String> {
    let tools = studio.tools().ok_or("FFmpeg was not found on this computer.")?;
    let dir = {
        let guard = studio.pipeline.lock().map_err(|e| e.to_string())?;
        guard.as_ref().and_then(|p| p.segments.clone()).ok_or("Start the studio to keep clips.")?
    };
    let picked = ring::for_clip(&segment_indexes(&dir), seconds.clamp(5, 120));
    if picked.is_empty() {
        return Err("Nothing to clip yet; give it a few seconds.".into());
    }
    let paths: Vec<String> = picked
        .iter()
        .map(|i| dir.join(ring::segment_name(*i)).to_string_lossy().replace('\\', "/"))
        .collect();
    let list = dir.join(format!("clip-{}.txt", now_secs()));
    fs::write(&list, ring::concat_list(&paths)).map_err(|e| e.to_string())?;
    let out = videos_dir(&app)?.join(format!("clip-{}.mp4", now_secs()));
    let ok = ffmpeg::command(&tools.ffmpeg)
        .args(ffmpeg::concat_args(&list, &out))
        .status()
        .map(|s| s.success())
        .unwrap_or(false);
    let _ = fs::remove_file(&list);
    if !ok {
        return Err("The clip could not be saved.".into());
    }
    Ok(out.to_string_lossy().into_owned())
}

/// Shows a saved file in the system file manager. Only our own Videos folder.
#[tauri::command]
async fn reveal_file(app: AppHandle, path: String) -> Result<(), String> {
    let path = PathBuf::from(path);
    let root = videos_dir(&app)?;
    if !path.starts_with(&root) || !path.is_file() {
        return Err("That file is not one of your WatchAlong videos.".into());
    }
    #[cfg(target_os = "windows")]
    let mut cmd = {
        let mut c = std::process::Command::new("explorer");
        c.arg(format!("/select,{}", path.display()));
        c
    };
    #[cfg(target_os = "macos")]
    let mut cmd = {
        let mut c = std::process::Command::new("open");
        c.arg("-R").arg(&path);
        c
    };
    #[cfg(not(any(target_os = "windows", target_os = "macos")))]
    let mut cmd = {
        let mut c = std::process::Command::new("xdg-open");
        c.arg(&root);
        c
    };
    cmd.spawn().map(|_| ()).map_err(|e| e.to_string())
}

pub fn run() {
    tauri::Builder::default()
        .manage(Studio::default())
        .invoke_handler(tauri::generate_handler![
            studio_capabilities,
            pipeline_start,
            pipeline_write,
            pipeline_stop,
            clip_save,
            reveal_file
        ])
        .setup(|app| {
            let url = app_url().parse().map_err(|e| format!("bad WATCHALONG_URL: {e}"))?;
            WebviewWindowBuilder::new(app, "main", WebviewUrl::External(url))
                .title("WatchAlong")
                .inner_size(1400.0, 900.0)
                .min_inner_size(960.0, 600.0)
                .build()?;
            Ok(())
        })
        .on_window_event(|window, event| {
            // Closing the window finalises any recording in progress.
            if let tauri::WindowEvent::CloseRequested { .. } = event {
                let studio = window.state::<Studio>();
                let taken = studio.pipeline.lock().ok().and_then(|mut p| p.take());
                if let Some(pipeline) = taken {
                    finish(pipeline);
                }
            }
        })
        .run(tauri::generate_context!())
        .expect("error while running WatchAlong");
}
