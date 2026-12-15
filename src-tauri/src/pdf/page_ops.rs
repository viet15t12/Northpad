//! Thao tác trang PDF bằng `lopdf` phía Rust (P4):
//! xoay, xoá, sắp xếp lại thứ tự, chèn trang trắng, tách (split) và gộp (merge).
//! Mọi thao tác ghi file đều dùng `.tmp` rồi `rename` nguyên tử để không làm hỏng PDF.

use lopdf::{dictionary, Document, Object, ObjectId};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashMap};
use std::path::Path;

/// Một phần tử trong danh sách trang đích khi chỉnh sửa trang.
#[derive(Deserialize, Clone, Debug)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum PageSpec {
    /// Lấy 1 trang từ file gốc (1-based) kèm góc xoay bổ sung (0/90/180/270).
    Page {
        #[serde(rename = "sourcePage")]
        source_page: u32,
        #[serde(rename = "rotateDelta", default)]
        rotate_delta: i32,
    },
    /// Chèn 1 trang trắng mới (mặc định khổ A4: 595 x 842 pt).
    Blank {
        #[serde(default = "default_a4_width")]
        width: f32,
        #[serde(default = "default_a4_height")]
        height: f32,
    },
}

fn default_a4_width() -> f32 {
    595.0
}
fn default_a4_height() -> f32 {
    842.0
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct PageOpsResult {
    pub page_count: u32,
    /// Ánh xạ trang cũ (1-based) -> trang mới (1-based) để cập nhật lại chú thích & bookmark.
    pub page_map: HashMap<u32, u32>,
}

/// Ghi `Document` ra file đích bằng cách ghi `.tmp` rồi `rename` nguyên tử (spec mục 7).
pub fn save_atomic(doc: &mut Document, dest: &Path) -> Result<(), String> {
    if let Some(parent) = dest.parent() {
        std::fs::create_dir_all(parent).map_err(|e| format!("tạo thư mục đích: {e}"))?;
    }
    let tmp = dest.with_extension("pdf.tmp");
    doc.save(&tmp).map_err(|e| format!("ghi file PDF tạm: {e}"))?;
    if let Err(e) = std::fs::rename(&tmp, dest) {
        let _ = std::fs::remove_file(&tmp);
        return Err(format!("đổi tên file PDF: {e}"));
    }
    Ok(())
}

/// Phân tích chuỗi khoảng trang (ví dụ `"1-5, 8, 10-12"`) thành danh sách trang 1-based hợp lệ.
pub fn parse_page_ranges(spec: &str, max_pages: u32) -> Result<Vec<u32>, String> {
    let mut out = Vec::new();
    for raw_part in spec.split(',') {
        let part = raw_part.trim();
        if part.is_empty() {
            continue;
        }
        if let Some((a, b)) = part.split_once('-') {
            let start: u32 = a
                .trim()
                .parse()
                .map_err(|_| format!("khoảng trang không hợp lệ: {part}"))?;
            let end: u32 = b
                .trim()
                .parse()
                .map_err(|_| format!("khoảng trang không hợp lệ: {part}"))?;
            if start == 0 || end == 0 || start > end || end > max_pages {
                return Err(format!("khoảng trang {part} vượt giới hạn 1..{max_pages}"));
            }
            for p in start..=end {
                out.push(p);
            }
        } else {
            let p: u32 = part
                .parse()
                .map_err(|_| format!("số trang không hợp lệ: {part}"))?;
            if p == 0 || p > max_pages {
                return Err(format!("trang {p} vượt giới hạn 1..{max_pages}"));
            }
            out.push(p);
        }
    }
    if out.is_empty() {
        return Err("chưa chọn trang nào".into());
    }
    Ok(out)
}

/// Áp dụng danh sách thao tác trang (xoay, xoá, sắp xếp lại, chèn trang trắng) lên `src` -> `dest`.
pub fn apply_page_ops(src: &Path, dest: &Path, ops: &[PageSpec]) -> Result<PageOpsResult, String> {
    if ops.is_empty() {
        return Err("không thể lưu PDF với 0 trang".into());
    }
    let mut doc = Document::load(src).map_err(|e| format!("mở PDF: {e}"))?;
    let pages_map: BTreeMap<u32, ObjectId> = doc.get_pages();

    // Tìm Pages root object ID
    let catalog_id = doc
        .trailer
        .get(b"Root")
        .and_then(|o| o.as_reference())
        .map_err(|_| "không tìm thấy Root catalog của PDF".to_string())?;
    let pages_root_id = doc
        .get_dictionary(catalog_id)
        .and_then(|d| d.get(b"Pages"))
        .and_then(|o| o.as_reference())
        .map_err(|_| "không tìm thấy cây Pages của PDF".to_string())?;

    let mut new_kids: Vec<Object> = Vec::with_capacity(ops.len());
    let mut page_map: HashMap<u32, u32> = HashMap::new();

    for (idx, op) in ops.iter().enumerate() {
        let new_page_num = (idx as u32) + 1;
        match op {
            PageSpec::Page {
                source_page,
                rotate_delta,
            } => {
                let &orig_id = pages_map
                    .get(source_page)
                    .ok_or_else(|| format!("không tìm thấy trang {source_page}"))?;

                // Nếu 1 trang gốc được lặp lại nhiều lần hoặc đổi xoay, cập nhật xoay trên dict trang
                let page_id = if page_map.contains_key(source_page) {
                    // Nhân bản dictionary trang khi trang gốc xuất hiện nhiều lần
                    let cloned = doc
                        .get_object(orig_id)
                        .map_err(|e| format!("đọc trang {source_page}: {e}"))?
                        .clone();
                    doc.add_object(cloned)
                } else {
                    page_map.insert(*source_page, new_page_num);
                    orig_id
                };

                if let Ok(dict) = doc.get_dictionary_mut(page_id) {
                    dict.set("Parent", Object::Reference(pages_root_id));
                    if *rotate_delta != 0 {
                        let cur_rot = dict
                            .get(b"Rotate")
                            .ok()
                            .and_then(|o| o.as_i64().ok())
                            .unwrap_or(0);
                        let next_rot = ((cur_rot + (*rotate_delta as i64)) % 360 + 360) % 360;
                        dict.set("Rotate", Object::Integer(next_rot));
                    }
                }
                new_kids.push(Object::Reference(page_id));
            }
            PageSpec::Blank { width, height } => {
                let resources_id = doc.add_object(dictionary! {});
                let content_id = doc.add_object(lopdf::Stream::new(dictionary! {}, Vec::new()));
                let blank_page_id = doc.add_object(dictionary! {
                    "Type" => "Page",
                    "Parent" => pages_root_id,
                    "MediaBox" => vec![0.into(), 0.into(), (*width).into(), (*height).into()],
                    "Resources" => resources_id,
                    "Contents" => content_id,
                });
                new_kids.push(Object::Reference(blank_page_id));
            }
        }
    }

    let new_count = new_kids.len() as i64;
    if let Ok(pages_dict) = doc.get_dictionary_mut(pages_root_id) {
        pages_dict.set("Kids", Object::Array(new_kids));
        pages_dict.set("Count", Object::Integer(new_count));
    }

    doc.prune_objects();
    save_atomic(&mut doc, dest)?;

    Ok(PageOpsResult {
        page_count: new_count as u32,
        page_map,
    })
}

/// Tách/trích xuất PDF theo chuỗi khoảng trang (vd: `"1-5, 8, 10-12"`).
pub fn split_pdf(src: &Path, dest: &Path, range_spec: &str) -> Result<u32, String> {
    let doc = Document::load(src).map_err(|e| format!("mở PDF: {e}"))?;
    let max_pages = doc.get_pages().len() as u32;
    let pages = parse_page_ranges(range_spec, max_pages)?;
    let ops: Vec<PageSpec> = pages
        .into_iter()
        .map(|p| PageSpec::Page {
            source_page: p,
            rotate_delta: 0,
        })
        .collect();
    let res = apply_page_ops(src, dest, &ops)?;
    Ok(res.page_count)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn make_sample_pdf(path: &Path, num_pages: u32) {
        let mut doc = Document::with_version("1.5");
        let pages_id = doc.new_object_id();
        let mut kids = Vec::new();
        for _ in 0..num_pages {
            let content_id = doc.add_object(lopdf::Stream::new(dictionary! {}, Vec::new()));
            let page_id = doc.add_object(dictionary! {
                "Type" => "Page",
                "Parent" => pages_id,
                "MediaBox" => vec![0.into(), 0.into(), 595.into(), 842.into()],
                "Contents" => content_id,
            });
            kids.push(Object::Reference(page_id));
        }
        doc.objects.insert(
            pages_id,
            Object::Dictionary(dictionary! {
                "Type" => "Pages",
                "Kids" => kids,
                "Count" => num_pages as i64,
            }),
        );
        let catalog_id = doc.add_object(dictionary! {
            "Type" => "Catalog",
            "Pages" => pages_id,
        });
        doc.trailer.set("Root", catalog_id);
        doc.save(path).unwrap();
    }

    #[test]
    fn parses_page_ranges_correctly() {
        assert_eq!(parse_page_ranges("1-3, 5, 7-8", 10).unwrap(), vec![1, 2, 3, 5, 7, 8]);
        assert!(parse_page_ranges("0-2", 10).is_err());
        assert!(parse_page_ranges("5-3", 10).is_err());
        assert!(parse_page_ranges("1-11", 10).is_err());
    }

    #[test]
    fn rotate_reorder_delete_and_insert_blank_page() {
        let dir = std::env::temp_dir().join(format!("esach_page_ops_{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let src = dir.join("src.pdf");
        let dst = dir.join("dst.pdf");
        make_sample_pdf(&src, 4);

        // Giữ trang 3 (xoay 90°), chèn 1 trang trắng, rồi trang 1 (xoá trang 2 & 4)
        let ops = vec![
            PageSpec::Page { source_page: 3, rotate_delta: 90 },
            PageSpec::Blank { width: 595.0, height: 842.0 },
            PageSpec::Page { source_page: 1, rotate_delta: 0 },
        ];
        let res = apply_page_ops(&src, &dst, &ops).unwrap();
        assert_eq!(res.page_count, 3);
        assert_eq!(res.page_map.get(&3), Some(&1));
        assert_eq!(res.page_map.get(&1), Some(&3));
        assert_eq!(res.page_map.get(&2), None);

        let out_doc = Document::load(&dst).unwrap();
        assert_eq!(out_doc.get_pages().len(), 3);

        // Split test
        let split_dst = dir.join("split.pdf");
        let split_count = split_pdf(&src, &split_dst, "1-2, 4").unwrap();
        assert_eq!(split_count, 3);

        let _ = std::fs::remove_dir_all(&dir);
    }
}

