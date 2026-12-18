//! The clip ring buffer (docs/17 GL-7): FFmpeg writes one-second MPEG-TS
//! segments, each starting on a keyframe. We keep the newest few and stitch
//! the last N seconds together when the streamer hits "Clip".

/// Seconds per segment; the encoder puts a keyframe at every boundary.
pub const SEGMENT_SECONDS: u32 = 1;

/// Parses `seg000123.ts` into 123.
pub fn segment_index(name: &str) -> Option<u64> {
    name.strip_prefix("seg")?.strip_suffix(".ts")?.parse().ok()
}

/// Segment file name for an index, matching FFmpeg's `seg%06d.ts`.
pub fn segment_name(index: u64) -> String {
    format!("seg{index:06}.ts")
}

/// How many segments to keep for clips of up to `clip_seconds`: the clip
/// itself, the one still being written, and one spare.
pub fn keep_count(clip_seconds: u32) -> usize {
    (clip_seconds.div_ceil(SEGMENT_SECONDS) + 2) as usize
}

/// Indexes to delete so that only the newest `keep` remain.
pub fn to_prune(indexes: &[u64], keep: usize) -> Vec<u64> {
    let mut sorted = indexes.to_vec();
    sorted.sort_unstable();
    let drop = sorted.len().saturating_sub(keep);
    sorted.truncate(drop);
    sorted
}

/// Finished segments covering the last `seconds`, oldest first. The newest
/// segment is still being written, so it is left out.
pub fn for_clip(indexes: &[u64], seconds: u32) -> Vec<u64> {
    let mut sorted = indexes.to_vec();
    sorted.sort_unstable();
    sorted.pop();
    let want = seconds.div_ceil(SEGMENT_SECONDS) as usize;
    let start = sorted.len().saturating_sub(want);
    sorted.split_off(start)
}

/// An FFmpeg concat list; single quotes in paths are escaped the concat way.
pub fn concat_list(paths: &[String]) -> String {
    paths
        .iter()
        .map(|p| format!("file '{}'\n", p.replace('\'', "'\\''")))
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names_round_trip() {
        assert_eq!(segment_name(42), "seg000042.ts");
        assert_eq!(segment_index("seg000042.ts"), Some(42));
        assert_eq!(segment_index("clip.mp4"), None);
        assert_eq!(segment_index("segabc.ts"), None);
    }

    #[test]
    fn keeps_enough_for_the_longest_clip() {
        assert_eq!(keep_count(60), 62);
        assert_eq!(to_prune(&[5, 1, 4, 2, 3], 3), vec![1, 2]);
        assert!(to_prune(&[1, 2], 5).is_empty());
    }

    #[test]
    fn picks_finished_segments_for_a_clip() {
        let all: Vec<u64> = (0..100).collect();
        let clip = for_clip(&all, 30);
        assert_eq!(clip.len(), 30);
        assert_eq!(clip.first(), Some(&69));
        assert_eq!(clip.last(), Some(&98));
        // Early in a stream there is less to give.
        assert_eq!(for_clip(&[0, 1, 2], 30), vec![0, 1]);
        assert!(for_clip(&[], 30).is_empty());
    }

    #[test]
    fn escapes_concat_paths() {
        assert_eq!(
            concat_list(&["C:/a/seg1.ts".into(), "/x/it's.ts".into()]),
            "file 'C:/a/seg1.ts'\nfile '/x/it'\\''s.ts'\n"
        );
    }
}
