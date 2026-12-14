//! Duyệt cây thư mục thực (Multi-Repo), lọc đuôi file mặc định, kiểm tra an toàn đường dẫn,
//! tìm kiếm toàn văn trong repo và đọc metadata ảnh.

use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Component, Path, PathBuf};

/// Các thư mục luôn bị ẩn trong cây Repo.
pub const IGNORED_DIRS: &[&str] = &[".git", "node_modules", "target", "dist", ".DS_Store"];

/// Đuôi file tài liệu hiển thị mặc định.
pub const DEFAULT_DOC_EXTS: &[&str] = &["md", "mdx", "txt"];

/// Đuôi file ảnh/SVG hiển thị mặc định.
pub const DEFAULT_IMAGE_EXTS: &[&str] = &[
    "png", "jpg", "jpeg", "gif", "webp", "avif", "bmp", "svg",
];

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MdRepoEntry {
    pub name: String,
    pub rel_path: String,
    pub is_dir: bool,
    pub is_image: bool,
    pub size: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MdRepoSearchHit {
    pub repo_id: String,
    pub rel_path: String,
    pub line_number: usize,
    pub line_text: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MdImageInfo {
    pub size_bytes: u64,
    pub width: Option<u32>,
    pub height: Option<u32>,
    pub ext: String,
}

pub fn is_image_file(path: &Path) -> bool {
    let Some(ext) = path.extension().and_then(|e| e.to_str()) else {
        return false;
    };
    DEFAULT_IMAGE_EXTS.contains(&ext.to_ascii_lowercase().as_str())
}

/// Kiểm tra xem file có thuộc nhóm hiển thị mặc định không.
pub fn is_default_visible_file(path: &Path) -> bool {
    let Some(ext) = path.extension().and_then(|e| e.to_str()) else {
        return false;
    };
    let lower = ext.to_ascii_lowercase();
    DEFAULT_DOC_EXTS.contains(&lower.as_str()) || DEFAULT_IMAGE_EXTS.contains(&lower.as_str())
}

/// Nhận diện xem `root_path` có nằm trong Git repository không.
pub fn detect_git_repo(root_path: &Path) -> bool {
    let mut cur = Some(root_path);
    while let Some(dir) = cur {
        if dir.join(".git").exists() {
            return true;
        }
        cur = dir.parent();
    }
    false
}

/// Chuẩn hoá và đảm bảo `rel_path` (đã tồn tại) nằm tuyệt đối bên trong `root_path`.
pub fn resolve_within_root(root_path: &Path, rel_path: &str) -> Result<PathBuf, String> {
    let canonical_root = root_path
        .canonicalize()
        .map_err(|e| format!("không đọc được thư mục gốc: {e}"))?;
    let trimmed = rel_path.trim_start_matches('/');
    let candidate = if trimmed.is_empty() {
        canonical_root.clone()
    } else {
        canonical_root.join(trimmed)
    };
    let canonical_target = candidate
        .canonicalize()
        .map_err(|e| format!("không tìm thấy đường dẫn đích: {e}"))?;
    if !canonical_target.starts_with(&canonical_root) {
        return Err("Đường dẫn vượt ra ngoài thư mục cho phép".to_string());
    }
    Ok(canonical_target)
}

/// Kiểm tra đường dẫn mới (chưa tồn tại) để tạo file/thư mục an toàn bên trong `root_path`.
pub fn resolve_new_within_root(root_path: &Path, rel_path: &str) -> Result<PathBuf, String> {
    let canonical_root = root_path
        .canonicalize()
        .map_err(|e| format!("không đọc được thư mục gốc: {e}"))?;
    let rel = Path::new(rel_path.trim_start_matches('/'));
    if rel.as_os_str().is_empty() {
        return Err("Đường dẫn mới không được để trống".to_string());
    }
    for comp in rel.components() {
        if matches!(comp, Component::ParentDir | Component::RootDir | Component::Prefix(_)) {
            return Err("Đường dẫn không hợp lệ".to_string());
        }
    }
    let full = canonical_root.join(rel);
    if let Some(parent) = full.parent() {
        if parent.exists() {
            let cp = parent
                .canonicalize()
                .map_err(|e| format!("không đọc được thư mục cha: {e}"))?;
            if !cp.starts_with(&canonical_root) {
                return Err("Thư mục cha vượt ra ngoài thư mục cho phép".to_string());
            }
        }
    }
    Ok(full)
}

fn to_rel_unix(root: &Path, target: &Path) -> String {
    target
        .strip_prefix(root)
        .unwrap_or(target)
        .components()
        .filter_map(|c| c.as_os_str().to_str())
        .collect::<Vec<_>>()
        .join("/")
}

/// Đọc một cấp thư mục con trong repo (lazy-load).
pub fn list_dir_entries(
    root_path: &Path,
    rel_dir: &str,
    show_all_files: bool,
) -> Result<Vec<MdRepoEntry>, String> {
    let canonical_root = root_path
        .canonicalize()
        .map_err(|e| format!("không đọc được thư mục gốc: {e}"))?;
    let target_dir = resolve_within_root(&canonical_root, rel_dir)?;
    if !target_dir.is_dir() {
        return Err("Đường dẫn không phải thư mục".to_string());
    }

    let read = fs::read_dir(&target_dir).map_err(|e| format!("không đọc được thư mục: {e}"))?;
    let mut entries = Vec::new();
    for item in read.flatten() {
        let path = item.path();
        let Some(name) = path.file_name().and_then(|n| n.to_str()).map(str::to_string) else {
            continue;
        };
        if IGNORED_DIRS.contains(&name.as_str()) {
            continue;
        }
        let Ok(meta) = item.metadata() else {
            continue;
        };
        let is_dir = meta.is_dir();
        if !is_dir && !show_all_files && !is_default_visible_file(&path) {
            continue;
        }
        let rel_path = to_rel_unix(&canonical_root, &path);
        entries.push(MdRepoEntry {
            name,
            rel_path,
            is_dir,
            is_image: !is_dir && is_image_file(&path),
            size: if is_dir { 0 } else { meta.len() },
        });
    }

    entries.sort_by(|a, b| {
        b.is_dir
            .cmp(&a.is_dir)
            .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
    });
    Ok(entries)
}

/// Tìm kiếm toàn văn nhanh trong repo (bỏ qua thư mục ẩn/build và file nhị phân).
pub fn search_in_repo(
    repo_id: &str,
    root_path: &Path,
    query: &str,
    case_sensitive: bool,
    max_results: usize,
) -> Result<Vec<MdRepoSearchHit>, String> {
    let q = query.trim();
    if q.is_empty() {
        return Ok(Vec::new());
    }
    let canonical_root = root_path
        .canonicalize()
        .map_err(|e| format!("không đọc được thư mục gốc: {e}"))?;
    let needle = if case_sensitive {
        q.to_string()
    } else {
        q.to_lowercase()
    };

    let mut hits = Vec::new();
    let mut stack = vec![canonical_root.clone()];

    while let Some(dir) = stack.pop() {
        if hits.len() >= max_results {
            break;
        }
        let Ok(entries) = fs::read_dir(&dir) else {
            continue;
        };
        for entry in entries.flatten() {
            if hits.len() >= max_results {
                break;
            }
            let path = entry.path();
            let Some(name) = path.file_name().and_then(|n| n.to_str()) else {
                continue;
            };
            if IGNORED_DIRS.contains(&name) || name.starts_with('.') {
                continue;
            }
            let Ok(meta) = entry.metadata() else {
                continue;
            };
            if meta.is_dir() {
                stack.push(path);
                continue;
            }
            if meta.len() > 2 * 1024 * 1024 || is_image_file(&path) {
                continue;
            }
            let Ok(content) = fs::read_to_string(&path) else {
                continue;
            };
            let rel_path = to_rel_unix(&canonical_root, &path);
            for (idx, line) in content.lines().enumerate() {
                let matched = if case_sensitive {
                    line.contains(&needle)
                } else {
                    line.to_lowercase().contains(&needle)
                };
                if matched {
                    hits.push(MdRepoSearchHit {
                        repo_id: repo_id.to_string(),
                        rel_path: rel_path.clone(),
                        line_number: idx + 1,
                        line_text: line.chars().take(240).collect(),
                    });
                    if hits.len() >= max_results {
                        break;
                    }
                }
            }
        }
    }

    Ok(hits)
}

/// Đọc kích thước & dung lượng ảnh nhẹ (hỗ trợ PNG/GIF/JPEG cơ bản, không kéo thêm crate).
pub fn read_image_info(path: &Path) -> Result<MdImageInfo, String> {
    let meta = fs::metadata(path).map_err(|e| format!("không đọc được ảnh: {e}"))?;
    let bytes = fs::read(path).map_err(|e| format!("không đọc được dữ liệu ảnh: {e}"))?;
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();

    let (width, height) = parse_image_dimensions(&bytes).unwrap_or((None, None));
    Ok(MdImageInfo {
        size_bytes: meta.len(),
        width,
        height,
        ext,
    })
}

fn parse_image_dimensions(bytes: &[u8]) -> Option<(Option<u32>, Option<u32>)> {
    // PNG: 8-byte signature + IHDR chunk (width @ 16..20, height @ 20..24)
    if bytes.len() >= 24 && &bytes[0..8] == b"\x89PNG\r\n\x1a\n" {
        let w = u32::from_be_bytes([bytes[16], bytes[17], bytes[18], bytes[19]]);
        let h = u32::from_be_bytes([bytes[20], bytes[21], bytes[22], bytes[23]]);
        return Some((Some(w), Some(h)));
    }
    // GIF: width @ 6..8, height @ 8..10 (little-endian)
    if bytes.len() >= 10 && (&bytes[0..6] == b"GIF87a" || &bytes[0..6] == b"GIF89a") {
        let w = u16::from_le_bytes([bytes[6], bytes[7]]) as u32;
        let h = u16::from_le_bytes([bytes[8], bytes[9]]) as u32;
        return Some((Some(w), Some(h)));
    }
    // JPEG: scan SOF0..SOF2 markers
    if bytes.len() >= 4 && bytes[0] == 0xFF && bytes[1] == 0xD8 {
        let mut i = 2;
        while i + 9 < bytes.len() {
            if bytes[i] != 0xFF {
                i += 1;
                continue;
            }
            let marker = bytes[i + 1];
            if marker == 0xC0 || marker == 0xC1 || marker == 0xC2 {
                let h = u16::from_be_bytes([bytes[i + 5], bytes[i + 6]]) as u32;
                let w = u16::from_be_bytes([bytes[i + 7], bytes[i + 8]]) as u32;
                return Some((Some(w), Some(h)));
            }
            let seg_len = u16::from_be_bytes([bytes[i + 2], bytes[i + 3]]) as usize;
            if seg_len < 2 {
                break;
            }
            i += 2 + seg_len;
        }
    }
    None
}
