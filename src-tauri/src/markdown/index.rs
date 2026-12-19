//! Knowledge Index hợp nhất cho phân hệ Markdown (Vault/Link + Multi-Repo):
//! - Parser wikilinks `[[target#heading|alias]]`, `#tag` (body + YAML frontmatter) và headings,
//!   khớp 100% quy tắc với TypeScript (`src/features/markdown/knowledge/parser.ts`) qua fixture chung.
//! - Cache `mtime_ms` trong RAM: `full = true` luôn trả snapshot đầy đủ từ cache;
//!   `full = false` chỉ quét tăng dần các file thay đổi và trả delta (`notes` + `removedKeys`).

use rusqlite::Connection;
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::Path;
use std::time::UNIX_EPOCH;

use super::repo::IGNORED_DIRS;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MdIndexedHeading {
    pub text: String,
    pub line_number: usize,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MdExtractedLink {
    pub target: String,
    pub heading: Option<String>,
    pub alias: Option<String>,
    pub line_number: usize,
    pub context: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MdParsedKnowledge {
    pub headings: Vec<MdIndexedHeading>,
    pub links: Vec<MdExtractedLink>,
    pub tags: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MdIndexedNote {
    pub key: String,
    pub source_kind: String, // "standalone" | "repo"
    pub source_label: String,
    pub doc_id: Option<String>,
    pub repo_id: Option<String>,
    /// Với Repo: đường dẫn tương đối trên đĩa. Với Standalone: đường dẫn thư mục ảo trong Vault.
    pub rel_path: Option<String>,
    pub title: String,
    pub stem: String,
    pub mtime_ms: i64,
    pub headings: Vec<MdIndexedHeading>,
    pub links: Vec<MdExtractedLink>,
    pub tags: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MdKnowledgeIndexDelta {
    pub is_full: bool,
    pub notes: Vec<MdIndexedNote>,
    pub removed_keys: Vec<String>,
}

#[derive(Default)]
pub struct KnowledgeIndexCache {
    notes: HashMap<String, MdIndexedNote>,
}

// ============================================================================
// Parser (khớp 100% với `src/features/markdown/knowledge/parser.ts`)
// ============================================================================

fn is_tag_char(ch: char) -> bool {
    ch.is_alphabetic() || ch.is_numeric() || matches!(ch, '_' | '/' | '-')
}

fn is_tag_boundary_before(ch: Option<char>) -> bool {
    match ch {
        None => true,
        Some(c) => c.is_whitespace() || matches!(c, '(' | '[' | '{' | ',' | ';'),
    }
}

pub fn normalize_tag(raw: &str) -> Option<String> {
    let mut s = raw.trim();
    if (s.starts_with('"') && s.ends_with('"') && s.len() >= 2)
        || (s.starts_with('\'') && s.ends_with('\'') && s.len() >= 2)
    {
        s = s[1..s.len() - 1].trim();
    }
    if let Some(stripped) = s.strip_prefix('#') {
        s = stripped;
    }
    let s = s.trim_start_matches('/').trim_end_matches(['-', '/']);
    if s.is_empty() {
        return None;
    }
    if !s.chars().all(is_tag_char) {
        return None;
    }
    if !s.chars().any(|c| c.is_alphabetic() || c == '_') {
        return None;
    }
    Some(s.to_string())
}

fn push_unique_tag(tags: &mut Vec<String>, seen: &mut HashSet<String>, raw: &str) {
    if let Some(norm) = normalize_tag(raw) {
        let key = norm.to_lowercase();
        if seen.insert(key) {
            tags.push(norm);
        }
    }
}

/// Tách dòng thành các đoạn văn bản nằm ngoài inline code (`...`).
fn extract_non_code_segments(line: &str) -> Vec<&str> {
    let bytes = line.as_bytes();
    let len = bytes.len();
    let mut segments = Vec::new();
    let mut seg_start = 0usize;
    let mut i = 0usize;

    while i < len {
        if bytes[i] == b'`' {
            let mut tick_count = 0usize;
            while i + tick_count < len && bytes[i + tick_count] == b'`' {
                tick_count += 1;
            }
            let mut search = i + tick_count;
            let mut close_pos = None;
            while search < len {
                if bytes[search] == b'`' {
                    let mut run = 0usize;
                    while search + run < len && bytes[search + run] == b'`' {
                        run += 1;
                    }
                    if run == tick_count {
                        close_pos = Some(search);
                        break;
                    }
                    search += run;
                } else {
                    search += 1;
                }
            }

            if let Some(cp) = close_pos {
                if i > seg_start {
                    segments.push(&line[seg_start..i]);
                }
                i = cp + tick_count;
                seg_start = i;
                continue;
            } else {
                i += tick_count;
                continue;
            }
        }
        i += 1;
    }

    if seg_start < len {
        segments.push(&line[seg_start..]);
    }
    segments
}

/// Quét tay wikilink `[[...]]` (không dùng lookbehind) và trả về chuỗi đã che `[[...]]`
/// để tránh nhận nhầm `#heading` bên trong wikilink thành `#tag`.
fn extract_wikilinks_from_segment(
    segment: &str,
    line_number: usize,
    context: &str,
    out: &mut Vec<MdExtractedLink>,
) -> String {
    let bytes = segment.as_bytes();
    let len = bytes.len();
    let mut i = 0usize;
    let mut masked = String::with_capacity(len);
    let mut last_copied = 0usize;

    while i + 1 < len {
        if bytes[i] == b'[' && bytes[i + 1] == b'[' {
            let prev = if i > 0 { Some(bytes[i - 1]) } else { None };
            let Some(rel_close) = segment[i + 2..].find("]]") else {
                break;
            };
            let close_idx = i + 2 + rel_close;
            let inner = &segment[i + 2..close_idx];

            if prev != Some(b'!') && prev != Some(b'\\') && !inner.is_empty() && !inner.contains('[') {
                let (left_part, alias) = if let Some(pipe_idx) = inner.find('|') {
                    let escaped_pipe = pipe_idx > 0 && inner.as_bytes()[pipe_idx - 1] == b'\\';
                    let left = if escaped_pipe {
                        &inner[..pipe_idx - 1]
                    } else {
                        &inner[..pipe_idx]
                    };
                    let raw_alias = inner[pipe_idx + 1..].trim();
                    let alias_opt = if raw_alias.is_empty() {
                        None
                    } else {
                        Some(raw_alias.to_string())
                    };
                    (left, alias_opt)
                } else {
                    (inner, None)
                };

                let (target_raw, heading) = if let Some(hash_idx) = left_part.find('#') {
                    let raw_h = left_part[hash_idx + 1..].trim();
                    let h_opt = if raw_h.is_empty() {
                        None
                    } else {
                        Some(raw_h.to_string())
                    };
                    (&left_part[..hash_idx], h_opt)
                } else {
                    (left_part, None)
                };

                let target = target_raw.trim();
                if !target.is_empty() {
                    out.push(MdExtractedLink {
                        target: target.to_string(),
                        heading,
                        alias,
                        line_number,
                        context: context.to_string(),
                    });
                }
            }

            if prev != Some(b'\\') {
                masked.push_str(&segment[last_copied..i]);
                masked.push(' ');
                last_copied = close_idx + 2;
            }
            i = close_idx + 2;
            continue;
        }
        i += 1;
    }

    masked.push_str(&segment[last_copied..]);
    masked
}

fn extract_tags_from_segment(segment: &str, tags: &mut Vec<String>, seen: &mut HashSet<String>) {
    let chars: Vec<char> = segment.chars().collect();
    let mut i = 0usize;

    while i < chars.len() {
        if chars[i] == '#' {
            let prev = if i > 0 { Some(chars[i - 1]) } else { None };
            if is_tag_boundary_before(prev) {
                let mut j = i + 1;
                while j < chars.len() && is_tag_char(chars[j]) {
                    j += 1;
                }
                if j > i + 1 {
                    let candidate: String = chars[i + 1..j].iter().collect();
                    push_unique_tag(tags, seen, &candidate);
                    i = j;
                    continue;
                }
            }
        }
        i += 1;
    }
}

fn parse_frontmatter_tags(lines: &[&str], tags: &mut Vec<String>, seen: &mut HashSet<String>) -> usize {
    if lines.is_empty() || lines[0].trim() != "---" {
        return 0;
    }
    let mut end_idx = None;
    for (i, line) in lines.iter().enumerate().skip(1) {
        let t = line.trim();
        if t == "---" || t == "..." {
            end_idx = Some(i);
            break;
        }
    }
    let Some(end_idx) = end_idx else {
        return 0;
    };

    let mut in_tag_list = false;
    for &line in &lines[1..end_idx] {
        let trimmed = line.trim();
        if trimmed.is_empty() || trimmed.starts_with('#') {
            continue;
        }

        if in_tag_list {
            if let Some(rest) = trimmed.strip_prefix("- ") {
                push_unique_tag(tags, seen, rest);
                continue;
            } else if line.starts_with(' ') || line.starts_with('\t') {
                continue;
            } else {
                in_tag_list = false;
            }
        }

        let Some(colon_idx) = line.find(':') else {
            continue;
        };
        let key = line[..colon_idx].trim().to_ascii_lowercase();
        if key != "tags" && key != "tag" {
            continue;
        }

        let rest = line[colon_idx + 1..].trim();
        if rest.is_empty() {
            in_tag_list = true;
            continue;
        }

        let inner = if rest.starts_with('[') && rest.ends_with(']') {
            &rest[1..rest.len() - 1]
        } else {
            rest
        };
        for part in inner.split(',') {
            push_unique_tag(tags, seen, part);
        }
    }

    end_idx + 1
}

fn parse_fence_open(trimmed: &str) -> Option<(u8, usize)> {
    let bytes = trimmed.as_bytes();
    if bytes.len() < 3 {
        return None;
    }
    let ch = bytes[0];
    if ch != b'`' && ch != b'~' {
        return None;
    }
    let len = bytes.iter().take_while(|&&b| b == ch).count();
    if len >= 3 {
        Some((ch, len))
    } else {
        None
    }
}

fn is_fence_close(trimmed: &str, fence: (u8, usize)) -> bool {
    let bytes = trimmed.as_bytes();
    let len = bytes.iter().take_while(|&&b| b == fence.0).count();
    len >= fence.1 && trimmed[len..].trim().is_empty()
}

fn parse_atx_heading(trimmed: &str) -> Option<String> {
    let bytes = trimmed.as_bytes();
    let hashes = bytes.iter().take_while(|&&b| b == b'#').count();
    if hashes == 0 || hashes > 6 {
        return None;
    }
    let rest = &trimmed[hashes..];
    if !rest.starts_with(char::is_whitespace) {
        return None;
    }
    let text = rest.trim().trim_end_matches('#').trim();
    if text.is_empty() {
        None
    } else {
        Some(text.to_string())
    }
}

fn truncate_chars(s: &str, max_chars: usize) -> String {
    s.chars().take(max_chars).collect()
}

pub fn parse_markdown_knowledge(source: &str) -> MdParsedKnowledge {
    let lines: Vec<&str> = source.lines().collect();
    let mut headings = Vec::new();
    let mut links = Vec::new();
    let mut tags = Vec::new();
    let mut seen_tags = HashSet::new();

    let start_idx = parse_frontmatter_tags(&lines, &mut tags, &mut seen_tags);
    let mut active_fence: Option<(u8, usize)> = None;

    for (i, &line) in lines.iter().enumerate().skip(start_idx) {
        let trimmed = line.trim();
        let line_number = i + 1;

        if let Some(fence) = active_fence {
            if is_fence_close(trimmed, fence) {
                active_fence = None;
            }
            continue;
        }

        if let Some(opened) = parse_fence_open(trimmed) {
            active_fence = Some(opened);
            continue;
        }

        if let Some(text) = parse_atx_heading(trimmed) {
            headings.push(MdIndexedHeading { text, line_number });
        }

        let context = truncate_chars(trimmed, 220);
        for seg in extract_non_code_segments(line) {
            let outside_links = extract_wikilinks_from_segment(seg, line_number, &context, &mut links);
            extract_tags_from_segment(&outside_links, &mut tags, &mut seen_tags);
        }
    }

    MdParsedKnowledge {
        headings,
        links,
        tags,
    }
}

// ============================================================================
// Incremental Scanner + mtime Cache (Standalone Vault/Link + Multi-Repo)
// ============================================================================

fn is_indexable_md_file(path: &Path) -> bool {
    let Some(ext) = path.extension().and_then(|e| e.to_str()) else {
        return false;
    };
    matches!(ext.to_ascii_lowercase().as_str(), "md" | "mdx")
}

fn file_mtime_ms(path: &Path) -> Option<i64> {
    let meta = fs::metadata(path).ok()?;
    let modified = meta.modified().ok()?;
    let dur = modified.duration_since(UNIX_EPOCH).ok()?;
    Some(dur.as_millis() as i64)
}

fn stem_lowercase(title_or_name: &str) -> String {
    let stripped = title_or_name
        .strip_suffix(".md")
        .or_else(|| title_or_name.strip_suffix(".MD"))
        .or_else(|| title_or_name.strip_suffix(".mdx"))
        .or_else(|| title_or_name.strip_suffix(".MDX"))
        .unwrap_or(title_or_name);
    stripped.trim().to_lowercase()
}

struct StandaloneRow {
    id: String,
    folder_id: Option<String>,
    title: String,
    storage_mode: String,
    file_path: String,
    updated_at: i64,
}

struct RepoRow {
    id: String,
    name: String,
    root_path: String,
}

fn load_folder_paths(conn: &Connection) -> Result<HashMap<String, String>, String> {
    let mut stmt = conn
        .prepare("SELECT id, name, parent_id FROM md_folders WHERE deleted_at IS NULL")
        .map_err(|e| format!("prepare md_folders: {e}"))?;
    let rows = stmt
        .query_map([], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, Option<String>>(2)?,
            ))
        })
        .map_err(|e| format!("query md_folders: {e}"))?;

    let mut raw: HashMap<String, (String, Option<String>)> = HashMap::new();
    for r in rows {
        let (id, name, parent_id) = r.map_err(|e| format!("row md_folders: {e}"))?;
        raw.insert(id, (name, parent_id));
    }

    let mut resolved: HashMap<String, String> = HashMap::new();
    for id in raw.keys() {
        let mut parts = Vec::new();
        let mut cur = Some(id.clone());
        let mut guard = 0usize;
        while let Some(cid) = cur {
            if guard > 64 {
                break;
            }
            guard += 1;
            if let Some((name, parent)) = raw.get(&cid) {
                parts.push(name.clone());
                cur = parent.clone();
            } else {
                break;
            }
        }
        parts.reverse();
        resolved.insert(id.clone(), parts.join("/"));
    }
    Ok(resolved)
}

fn load_standalone_rows(
    conn: &Connection,
    only_doc_id: Option<&str>,
) -> Result<Vec<StandaloneRow>, String> {
    let mut out = Vec::new();
    if let Some(doc_id) = only_doc_id {
        let mut stmt = conn
            .prepare(
                "SELECT id, folder_id, title, storage_mode, file_path, updated_at
                 FROM md_documents WHERE id = ?1 AND deleted_at IS NULL",
            )
            .map_err(|e| format!("prepare md_documents(id): {e}"))?;
        let mut rows = stmt
            .query([doc_id])
            .map_err(|e| format!("query md_documents(id): {e}"))?;
        if let Some(r) = rows.next().map_err(|e| format!("next md_documents: {e}"))? {
            out.push(StandaloneRow {
                id: r.get(0).map_err(|e| e.to_string())?,
                folder_id: r.get(1).map_err(|e| e.to_string())?,
                title: r.get(2).map_err(|e| e.to_string())?,
                storage_mode: r.get(3).map_err(|e| e.to_string())?,
                file_path: r.get(4).map_err(|e| e.to_string())?,
                updated_at: r.get(5).map_err(|e| e.to_string())?,
            });
        }
    } else {
        let mut stmt = conn
            .prepare(
                "SELECT id, folder_id, title, storage_mode, file_path, updated_at
                 FROM md_documents WHERE deleted_at IS NULL",
            )
            .map_err(|e| format!("prepare md_documents: {e}"))?;
        let rows = stmt
            .query_map([], |r| {
                Ok(StandaloneRow {
                    id: r.get(0)?,
                    folder_id: r.get(1)?,
                    title: r.get(2)?,
                    storage_mode: r.get(3)?,
                    file_path: r.get(4)?,
                    updated_at: r.get(5)?,
                })
            })
            .map_err(|e| format!("query md_documents: {e}"))?;
        for r in rows {
            out.push(r.map_err(|e| format!("row md_documents: {e}"))?);
        }
    }
    Ok(out)
}

fn load_repo_rows(conn: &Connection, only_repo_id: Option<&str>) -> Result<Vec<RepoRow>, String> {
    let mut out = Vec::new();
    if let Some(repo_id) = only_repo_id {
        let mut stmt = conn
            .prepare(
                "SELECT id, name, root_path FROM md_repos WHERE id = ?1 AND deleted_at IS NULL",
            )
            .map_err(|e| format!("prepare md_repos(id): {e}"))?;
        let mut rows = stmt
            .query([repo_id])
            .map_err(|e| format!("query md_repos(id): {e}"))?;
        if let Some(r) = rows.next().map_err(|e| format!("next md_repos: {e}"))? {
            out.push(RepoRow {
                id: r.get(0).map_err(|e| e.to_string())?,
                name: r.get(1).map_err(|e| e.to_string())?,
                root_path: r.get(2).map_err(|e| e.to_string())?,
            });
        }
    } else {
        let mut stmt = conn
            .prepare("SELECT id, name, root_path FROM md_repos WHERE deleted_at IS NULL")
            .map_err(|e| format!("prepare md_repos: {e}"))?;
        let rows = stmt
            .query_map([], |r| {
                Ok(RepoRow {
                    id: r.get(0)?,
                    name: r.get(1)?,
                    root_path: r.get(2)?,
                })
            })
            .map_err(|e| format!("query md_repos: {e}"))?;
        for r in rows {
            out.push(r.map_err(|e| format!("row md_repos: {e}"))?);
        }
    }
    Ok(out)
}

fn collect_repo_md_files(root: &Path, dir: &Path, out: &mut Vec<String>) {
    let Ok(read_dir) = fs::read_dir(dir) else {
        return;
    };
    for entry in read_dir.flatten() {
        let path = entry.path();
        let Some(name) = path.file_name().and_then(|n| n.to_str()) else {
            continue;
        };
        if IGNORED_DIRS.contains(&name) {
            continue;
        }
        let Ok(ft) = entry.file_type() else {
            continue;
        };
        if ft.is_symlink() {
            continue;
        }
        if ft.is_dir() {
            collect_repo_md_files(root, &path, out);
        } else if ft.is_file() && is_indexable_md_file(&path) {
            if let Ok(rel) = path.strip_prefix(root) {
                let rel_str = rel.to_string_lossy().replace('\\', "/");
                out.push(rel_str);
            }
        }
    }
}

impl KnowledgeIndexCache {
    fn upsert_standalone(
        &mut self,
        row: &StandaloneRow,
        folder_paths: &HashMap<String, String>,
    ) -> Option<MdIndexedNote> {
        let key = format!("standalone:{}", row.id);
        let path = Path::new(&row.file_path);
        let disk_mtime = file_mtime_ms(path);
        let effective_mtime = if row.storage_mode == "link" {
            disk_mtime?
        } else {
            disk_mtime.unwrap_or(row.updated_at).max(row.updated_at)
        };

        let virtual_rel = match row.folder_id.as_ref().and_then(|fid| folder_paths.get(fid)) {
            Some(dir) if !dir.is_empty() => format!("{dir}/{}.md", row.title),
            _ => format!("{}.md", row.title),
        };
        let source_label = if row.storage_mode == "link" {
            "Link".to_string()
        } else {
            "Vault".to_string()
        };
        let stem = stem_lowercase(&row.title);

        if let Some(existing) = self.notes.get(&key) {
            if existing.mtime_ms == effective_mtime
                && existing.title == row.title
                && existing.rel_path.as_deref() == Some(virtual_rel.as_str())
                && existing.source_label == source_label
            {
                return None;
            }
        }

        let content = fs::read_to_string(path).unwrap_or_default();
        let parsed = parse_markdown_knowledge(&content);
        let note = MdIndexedNote {
            key: key.clone(),
            source_kind: "standalone".to_string(),
            source_label,
            doc_id: Some(row.id.clone()),
            repo_id: None,
            rel_path: Some(virtual_rel),
            title: row.title.clone(),
            stem,
            mtime_ms: effective_mtime,
            headings: parsed.headings,
            links: parsed.links,
            tags: parsed.tags,
        };
        self.notes.insert(key, note.clone());
        Some(note)
    }

    fn upsert_repo_file(&mut self, repo: &RepoRow, rel_path: &str) -> Result<Option<MdIndexedNote>, String> {
        let normalized_rel = rel_path.replace('\\', "/").trim_start_matches('/').to_string();
        let key = format!("repo:{}:{}", repo.id, normalized_rel);
        let full_path = Path::new(&repo.root_path).join(&normalized_rel);
        if !full_path.is_file() || !is_indexable_md_file(&full_path) {
            self.notes.remove(&key);
            return Err(key);
        }
        let Some(mtime_ms) = file_mtime_ms(&full_path) else {
            self.notes.remove(&key);
            return Err(key);
        };

        let file_name = Path::new(&normalized_rel)
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or(&normalized_rel);
        let title = file_name
            .strip_suffix(".md")
            .or_else(|| file_name.strip_suffix(".MD"))
            .or_else(|| file_name.strip_suffix(".mdx"))
            .or_else(|| file_name.strip_suffix(".MDX"))
            .unwrap_or(file_name)
            .to_string();
        let stem = stem_lowercase(file_name);

        if let Some(existing) = self.notes.get(&key) {
            if existing.mtime_ms == mtime_ms
                && existing.source_label == repo.name
                && existing.title == title
            {
                return Ok(None);
            }
        }

        let content = match fs::read_to_string(&full_path) {
            Ok(c) => c,
            Err(_) => {
                self.notes.remove(&key);
                return Err(key);
            }
        };
        let parsed = parse_markdown_knowledge(&content);
        let note = MdIndexedNote {
            key: key.clone(),
            source_kind: "repo".to_string(),
            source_label: repo.name.clone(),
            doc_id: None,
            repo_id: Some(repo.id.clone()),
            rel_path: Some(normalized_rel),
            title,
            stem,
            mtime_ms,
            headings: parsed.headings,
            links: parsed.links,
            tags: parsed.tags,
        };
        self.notes.insert(key, note.clone());
        Ok(Some(note))
    }

    pub fn scan(
        &mut self,
        conn: &Connection,
        full: bool,
        changed_repo_id: Option<&str>,
        changed_rel_paths: Option<&[String]>,
        changed_doc_id: Option<&str>,
    ) -> Result<MdKnowledgeIndexDelta, String> {
        let folder_paths = load_folder_paths(conn)?;

        if full {
            let mut active_keys: HashSet<String> = HashSet::new();

            // 1. Standalone docs
            let docs = load_standalone_rows(conn, None)?;
            for doc in &docs {
                let key = format!("standalone:{}", doc.id);
                if self.upsert_standalone(doc, &folder_paths).is_some()
                    || self.notes.contains_key(&key)
                {
                    active_keys.insert(key);
                }
            }

            // 2. Repo files
            let repos = load_repo_rows(conn, None)?;
            for repo in &repos {
                let root = Path::new(&repo.root_path);
                if !root.is_dir() {
                    continue;
                }
                let mut rels = Vec::new();
                collect_repo_md_files(root, root, &mut rels);
                for rel in rels {
                    let key = format!("repo:{}:{}", repo.id, rel);
                    if self.upsert_repo_file(repo, &rel).is_ok() {
                        active_keys.insert(key);
                    }
                }
            }

            self.notes.retain(|k, _| active_keys.contains(k));
            let mut snapshot: Vec<MdIndexedNote> = self.notes.values().cloned().collect();
            snapshot.sort_by(|a, b| a.key.cmp(&b.key));
            return Ok(MdKnowledgeIndexDelta {
                is_full: true,
                notes: snapshot,
                removed_keys: Vec::new(),
            });
        }

        // Incremental delta scan
        let mut updated = Vec::new();
        let mut removed = Vec::new();

        if let Some(doc_id) = changed_doc_id {
            let key = format!("standalone:{doc_id}");
            let rows = load_standalone_rows(conn, Some(doc_id))?;
            if let Some(doc) = rows.first() {
                if let Some(note) = self.upsert_standalone(doc, &folder_paths) {
                    updated.push(note);
                }
            } else if self.notes.remove(&key).is_some() {
                removed.push(key);
            }
        }

        if let Some(repo_id) = changed_repo_id {
            let repos = load_repo_rows(conn, Some(repo_id))?;
            if let Some(repo) = repos.first() {
                if let Some(paths) = changed_rel_paths {
                    if paths.is_empty() {
                        // Quét lại toàn bộ repo này nếu watcher không liệt kê file cụ thể
                        let prefix = format!("repo:{}:", repo.id);
                        let mut active_in_repo = HashSet::new();
                        let root = Path::new(&repo.root_path);
                        if root.is_dir() {
                            let mut rels = Vec::new();
                            collect_repo_md_files(root, root, &mut rels);
                            for rel in rels {
                                let key = format!("{prefix}{rel}");
                                match self.upsert_repo_file(repo, &rel) {
                                    Ok(Some(note)) => {
                                        active_in_repo.insert(key);
                                        updated.push(note);
                                    }
                                    Ok(None) => {
                                        active_in_repo.insert(key);
                                    }
                                    Err(rk) => removed.push(rk),
                                }
                            }
                        }
                        let stale: Vec<String> = self
                            .notes
                            .keys()
                            .filter(|k| k.starts_with(&prefix) && !active_in_repo.contains(*k))
                            .cloned()
                            .collect();
                        for sk in stale {
                            self.notes.remove(&sk);
                            removed.push(sk);
                        }
                    } else {
                        for rel in paths {
                            match self.upsert_repo_file(repo, rel) {
                                Ok(Some(note)) => updated.push(note),
                                Ok(None) => {}
                                Err(rk) => removed.push(rk),
                            }
                        }
                    }
                }
            } else {
                // Repo đã bị gỡ -> xoá toàn bộ note của repo đó
                let prefix = format!("repo:{repo_id}:");
                let stale: Vec<String> = self
                    .notes
                    .keys()
                    .filter(|k| k.starts_with(&prefix))
                    .cloned()
                    .collect();
                for sk in stale {
                    self.notes.remove(&sk);
                    removed.push(sk);
                }
            }
        }

        Ok(MdKnowledgeIndexDelta {
            is_full: false,
            notes: updated,
            removed_keys: removed,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[derive(Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct FixtureLink {
        target: String,
        heading: Option<String>,
        alias: Option<String>,
        line_number: usize,
    }

    #[derive(Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct FixtureExpected {
        headings: Vec<MdIndexedHeading>,
        links: Vec<FixtureLink>,
        tags: Vec<String>,
    }

    #[derive(Deserialize)]
    struct FixtureCase {
        name: String,
        input: String,
        expected: FixtureExpected,
    }

    #[test]
    fn parser_matches_shared_fixtures() {
        let raw = include_str!("../../../docs/superpowers/fixtures/knowledge-parser-fixtures.json");
        let cases: Vec<FixtureCase> = serde_json::from_str(raw).expect("valid fixture json");
        assert!(!cases.is_empty());

        for case in cases {
            let actual = parse_markdown_knowledge(&case.input);
            assert_eq!(
                actual.headings, case.expected.headings,
                "headings mismatch in fixture '{}'",
                case.name
            );
            assert_eq!(
                actual.tags, case.expected.tags,
                "tags mismatch in fixture '{}'",
                case.name
            );
            assert_eq!(
                actual.links.len(),
                case.expected.links.len(),
                "links len mismatch in fixture '{}': actual={:?}",
                case.name,
                actual.links
            );
            for (a, e) in actual.links.iter().zip(case.expected.links.iter()) {
                assert_eq!(a.target, e.target, "target mismatch in '{}'", case.name);
                assert_eq!(a.heading, e.heading, "heading mismatch in '{}'", case.name);
                assert_eq!(a.alias, e.alias, "alias mismatch in '{}'", case.name);
                assert_eq!(
                    a.line_number, e.line_number,
                    "line_number mismatch in '{}'",
                    case.name
                );
            }
        }
    }
}
