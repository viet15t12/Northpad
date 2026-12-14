//! Duyệt cây thư mục thực (Multi-Repo), lọc đuôi file mặc định và kiểm tra an toàn đường dẫn.
//!
//! P0: Định nghĩa bộ lọc đuôi file (spec mục 3.1) và hàm `resolve_within_root` chống path traversal.
//! P3: Triển khai lazy-load cây thư mục, CRUD file/folder trên đĩa và tìm kiếm toàn văn trong repo.

use std::path::{Path, PathBuf};

/// Các thư mục luôn bị ẩn trong cây Repo.
pub const IGNORED_DIRS: &[&str] = &[".git", "node_modules", "target", "dist", ".DS_Store"];

/// Đuôi file tài liệu hiển thị mặc định.
pub const DEFAULT_DOC_EXTS: &[&str] = &["md", "mdx", "txt"];

/// Đuôi file ảnh/SVG hiển thị mặc định.
pub const DEFAULT_IMAGE_EXTS: &[&str] = &[
    "png", "jpg", "jpeg", "gif", "webp", "avif", "bmp", "svg",
];

/// Kiểm tra xem file có thuộc nhóm hiển thị mặc định không.
pub fn is_default_visible_file(path: &Path) -> bool {
    let Some(ext) = path.extension().and_then(|e| e.to_str()) else {
        return false;
    };
    let lower = ext.to_ascii_lowercase();
    DEFAULT_DOC_EXTS.contains(&lower.as_str()) || DEFAULT_IMAGE_EXTS.contains(&lower.as_str())
}

/// Chuẩn hoá và đảm bảo `rel_path` nằm tuyệt đối bên trong `root_path` (chặn `..` / symlink thoát root).
pub fn resolve_within_root(root_path: &Path, rel_path: &str) -> Result<PathBuf, String> {
    let canonical_root = root_path
        .canonicalize()
        .map_err(|e| format!("không đọc được thư mục gốc: {e}"))?;
    let candidate = canonical_root.join(rel_path);
    let canonical_target = candidate
        .canonicalize()
        .map_err(|e| format!("không tìm thấy đường dẫn đích: {e}"))?;
    if !canonical_target.starts_with(&canonical_root) {
        return Err("Đường dẫn vượt ra ngoài thư mục cho phép".to_string());
    }
    Ok(canonical_target)
}

