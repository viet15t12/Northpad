//! Quản lý `md_vault/`, lưu ảnh clipboard và ghi file nguyên tử (atomic write).

use std::fs;
use std::path::{Path, PathBuf};

/// Ghi file nguyên tử bằng cách ghi ra file tạm cùng thư mục rồi `rename`.
pub fn write_atomic(target: &Path, bytes: &[u8]) -> Result<(), String> {
    let parent = target
        .parent()
        .ok_or_else(|| "Đường dẫn đích không có thư mục cha".to_string())?;
    fs::create_dir_all(parent).map_err(|e| format!("tạo thư mục cha: {e}"))?;

    let tmp_name = format!(
        ".{}.tmp.{}",
        target
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("file"),
        uuid::Uuid::new_v4()
    );
    let tmp_path = parent.join(tmp_name);
    fs::write(&tmp_path, bytes).map_err(|e| format!("ghi file tạm: {e}"))?;
    fs::rename(&tmp_path, target).map_err(|e| {
        let _ = fs::remove_file(&tmp_path);
        format!("đổi tên file tạm: {e}")
    })
}

/// Dọn các file `.tmp.*` còn sót lại nếu app crash giữa lúc ghi.
pub fn cleanup_tmp(dir: &Path) {
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        if let Some(name) = path.file_name().and_then(|n| n.to_str()) {
            if name.contains(".tmp.") && path.is_file() {
                let _ = fs::remove_file(path);
            }
        }
    }
}

/// Chuẩn hoá phần mở rộng ảnh cho phép khi dán từ clipboard.
pub fn normalize_image_ext(ext: &str) -> &'static str {
    match ext.trim().trim_start_matches('.').to_ascii_lowercase().as_str() {
        "jpg" | "jpeg" => "jpg",
        "webp" => "webp",
        "gif" => "gif",
        "avif" => "avif",
        "bmp" => "bmp",
        _ => "png",
    }
}

/// Lưu ảnh dán từ clipboard vào thư mục đích và trả về `(đường dẫn đầy đủ, tên file)`.
pub fn save_image_bytes(
    target_dir: &Path,
    bytes: &[u8],
    ext: &str,
) -> Result<(PathBuf, String), String> {
    if bytes.is_empty() {
        return Err("Dữ liệu ảnh trống".to_string());
    }
    if bytes.len() > 25 * 1024 * 1024 {
        return Err("Ảnh vượt quá giới hạn 25 MB".to_string());
    }
    let clean_ext = normalize_image_ext(ext);
    let short_id = &uuid::Uuid::new_v4().to_string()[..8];
    let ts = super::now_ms();
    let filename = format!("img-{ts}-{short_id}.{clean_ext}");
    let full_path = target_dir.join(&filename);
    write_atomic(&full_path, bytes)?;
    Ok((full_path, filename))
}
