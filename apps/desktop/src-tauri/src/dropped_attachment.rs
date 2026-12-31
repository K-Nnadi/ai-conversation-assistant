use base64::Engine;
use serde::Serialize;
use std::fs;
use std::path::PathBuf;

const MAX_UPLOAD_BYTES: u64 = 10 * 1024 * 1024;
const ALLOWED_EXTENSIONS: [&str; 5] = [".pdf", ".docx", ".md", ".markdown", ".txt"];

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct DroppedAttachment {
    pub filename: String,
    pub mime_type: String,
    pub content_base64: String,
}

pub fn read_dropped_attachment(path: &str) -> Result<DroppedAttachment, String> {
    let trimmed = path.trim();
    if trimmed.is_empty() {
        return Err("Drop a PDF, Word, Markdown, or text file.".into());
    }

    let path = PathBuf::from(trimmed);
    if !path.is_absolute() {
        return Err("Drop a file from this computer.".into());
    }

    let metadata = fs::metadata(&path).map_err(|_| "The file could not be read.".to_string())?;
    if !metadata.is_file() {
        return Err("Drop a PDF, Word, Markdown, or text file.".into());
    }

    let filename = path
        .file_name()
        .and_then(|name| name.to_str())
        .map(str::trim)
        .filter(|name| !name.is_empty())
        .ok_or_else(|| "Drop a PDF, Word, Markdown, or text file.".to_string())?
        .to_string();

    let extension = extension_of(&filename);
    if !ALLOWED_EXTENSIONS.contains(&extension.as_str()) {
        return Err("Unsupported file. Upload a PDF, .docx, Markdown, or text file.".into());
    }

    if metadata.len() == 0 {
        return Err("The selected file is empty.".into());
    }
    if metadata.len() > MAX_UPLOAD_BYTES {
        return Err("Files must be 10 MB or smaller.".into());
    }

    let bytes = fs::read(&path).map_err(|_| "The file could not be read.".to_string())?;
    if bytes.is_empty() {
        return Err("The selected file is empty.".into());
    }
    if bytes.len() as u64 > MAX_UPLOAD_BYTES {
        return Err("Files must be 10 MB or smaller.".into());
    }
    if !matches_magic(&extension, &bytes) {
        return Err("The file contents do not match the selected file type.".into());
    }

    Ok(DroppedAttachment {
        filename,
        mime_type: default_mime(&extension).into(),
        content_base64: base64::engine::general_purpose::STANDARD.encode(bytes),
    })
}

fn extension_of(filename: &str) -> String {
    let lowered = filename.trim().to_ascii_lowercase();
    match lowered.rfind('.') {
        Some(index) => lowered[index..].to_string(),
        None => String::new(),
    }
}

fn default_mime(extension: &str) -> &'static str {
    match extension {
        ".pdf" => "application/pdf",
        ".docx" => "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        ".md" | ".markdown" => "text/markdown",
        _ => "text/plain",
    }
}

fn matches_magic(extension: &str, bytes: &[u8]) -> bool {
    if extension == ".pdf" {
        return bytes.starts_with(b"%PDF");
    }
    if extension == ".docx" {
        return bytes.len() >= 4 && bytes[0] == 0x50 && bytes[1] == 0x4b;
    }
    !looks_binary(bytes)
}

fn looks_binary(bytes: &[u8]) -> bool {
    let sample = &bytes[..bytes.len().min(800)];
    if sample.is_empty() {
        return false;
    }
    let mut suspicious = 0usize;
    for value in sample {
        if *value == 0 {
            return true;
        }
        if *value < 7 || (*value > 14 && *value < 32 && *value != 27) {
            suspicious += 1;
        }
    }
    (suspicious as f32) / (sample.len() as f32) > 0.3
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn temp_file(name: &str, bytes: &[u8]) -> PathBuf {
        let stamp = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .expect("time")
            .as_nanos();
        let dir = std::env::temp_dir().join(format!("ca-drop-{stamp}"));
        fs::create_dir_all(&dir).expect("temp dir");
        let path = dir.join(name);
        let mut file = fs::File::create(&path).expect("temp file");
        file.write_all(bytes).expect("write");
        path
    }

    #[test]
    fn reads_an_allowed_markdown_file() {
        let path = temp_file("notes.md", b"# Retry policy");
        let dropped = read_dropped_attachment(path.to_str().unwrap()).expect("read");
        assert_eq!(dropped.filename, "notes.md");
        assert_eq!(dropped.mime_type, "text/markdown");
        assert_eq!(
            dropped.content_base64,
            base64::engine::general_purpose::STANDARD.encode(b"# Retry policy")
        );
    }

    #[test]
    fn rejects_an_unsupported_extension_without_returning_contents() {
        let path = temp_file("payload.exe", b"MZ secret-bytes");
        let error = read_dropped_attachment(path.to_str().unwrap()).unwrap_err();
        assert_eq!(
            error,
            "Unsupported file. Upload a PDF, .docx, Markdown, or text file."
        );
        assert!(!error.contains("secret-bytes"));
        assert!(!error.contains("MZ"));
    }

    #[test]
    fn rejects_empty_oversized_and_mismatched_files() {
        let empty = temp_file("empty.txt", b"");
        assert_eq!(
            read_dropped_attachment(empty.to_str().unwrap()).unwrap_err(),
            "The selected file is empty."
        );

        let huge = temp_file("huge.txt", &vec![b'a'; (MAX_UPLOAD_BYTES as usize) + 1]);
        assert_eq!(
            read_dropped_attachment(huge.to_str().unwrap()).unwrap_err(),
            "Files must be 10 MB or smaller."
        );

        let fake_pdf = temp_file("notes.pdf", b"not a pdf");
        assert_eq!(
            read_dropped_attachment(fake_pdf.to_str().unwrap()).unwrap_err(),
            "The file contents do not match the selected file type."
        );
    }

    #[test]
    fn rejects_directories_relative_paths_and_missing_files() {
        let dir = std::env::temp_dir();
        assert_eq!(
            read_dropped_attachment(dir.to_str().unwrap()).unwrap_err(),
            "Drop a PDF, Word, Markdown, or text file."
        );
        assert_eq!(
            read_dropped_attachment("notes.md").unwrap_err(),
            "Drop a file from this computer."
        );
        let missing = std::env::temp_dir().join("ca-missing-drop-notes.md");
        assert_eq!(
            read_dropped_attachment(missing.to_str().unwrap()).unwrap_err(),
            "The file could not be read."
        );
    }
}
