//! Quản lý `md_vault/`, lưu ảnh clipboard và ghi file nguyên tử (atomic write).
//!
//! P0: Cung cấp các helper an toàn (`write_atomic`, `cleanup_tmp`).
//! P2: Bổ sung CRUD file trong vault, relink file ngoài và lưu ảnh dán từ clipboard.

use std::fs;
use std::path::Path;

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

