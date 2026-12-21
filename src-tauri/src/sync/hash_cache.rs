//! Local SHA-256 hash cache keyed by (path, size, mtime_ms).

use std::collections::HashMap;
use std::fs::{self, File};
use std::io::Read;
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

use crate::error::AppResult;

#[derive(Debug, Clone)]
pub struct FileHashResult {
    pub sha256: String,
    pub size: u64,
    pub cache_hit: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct CacheEntry {
    size: u64,
    mtime_ms: i64,
    sha256: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
struct CacheDiskFormat {
    version: u32,
    entries: HashMap<String, CacheEntry>,
}

pub struct HashCache {
    cache_path: PathBuf,
    entries: HashMap<String, CacheEntry>,
    dirty: bool,
}

impl HashCache {
    pub fn load(cache_path: &Path) -> Self {
        let entries = fs::read_to_string(cache_path)
            .ok()
            .and_then(|s| serde_json::from_str::<CacheDiskFormat>(&s).ok())
            .filter(|d| d.version == 1)
            .map(|d| d.entries)
            .unwrap_or_default();
        Self {
            cache_path: cache_path.to_path_buf(),
            entries,
            dirty: false,
        }
    }

    pub fn hash_file(&mut self, path: &Path) -> AppResult<FileHashResult> {
        let meta = fs::metadata(path)?;
        let size = meta.len();
        let mtime_ms = meta
            .modified()
            .ok()
            .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
            .map(|d| d.as_millis() as i64)
            .unwrap_or(0);
        let key = path.to_string_lossy().to_string();

        if let Some(existing) = self.entries.get(&key) {
            if existing.size == size && existing.mtime_ms == mtime_ms {
                return Ok(FileHashResult {
                    sha256: existing.sha256.clone(),
                    size,
                    cache_hit: true,
                });
            }
        }

        let (sha256, computed_size) = compute_sha256_streaming(path)?;
        self.entries.insert(
            key,
            CacheEntry {
                size: computed_size,
                mtime_ms,
                sha256: sha256.clone(),
            },
        );
        self.dirty = true;
        Ok(FileHashResult {
            sha256,
            size: computed_size,
            cache_hit: false,
        })
    }

    pub fn verify_file_matches(&mut self, path: &Path, expected_sha256: &str) -> bool {
        if !path.is_file() {
            return false;
        }
        self.hash_file(path)
            .map(|r| r.sha256.eq_ignore_ascii_case(expected_sha256))
            .unwrap_or(false)
    }

    pub fn save(&mut self) -> AppResult<()> {
        if !self.dirty && self.cache_path.exists() {
            return Ok(());
        }
        if let Some(parent) = self.cache_path.parent() {
            fs::create_dir_all(parent)?;
        }
        let disk = CacheDiskFormat {
            version: 1,
            entries: self.entries.clone(),
        };
        let bytes = serde_json::to_vec(&disk).map_err(|e| {
            std::io::Error::new(std::io::ErrorKind::Other, format!("serialize cache: {e}"))
        })?;
        let tmp = self.cache_path.with_extension("json.tmp");
        fs::write(&tmp, bytes)?;
        fs::rename(&tmp, &self.cache_path)?;
        self.dirty = false;
        Ok(())
    }
}

pub fn compute_sha256_streaming(path: &Path) -> AppResult<(String, u64)> {
    let mut file = File::open(path)?;
    let mut hasher = Sha256::new();
    let mut buf = [0u8; 64 * 1024];
    let mut total = 0u64;
    loop {
        let n = file.read(&mut buf)?;
        if n == 0 {
            break;
        }
        hasher.update(&buf[..n]);
        total += n as u64;
    }
    let digest = hasher.finalize();
    let mut hex = String::with_capacity(digest.len() * 2);
    for b in digest {
        use std::fmt::Write;
        let _ = write!(&mut hex, "{b:02x}");
    }
    Ok((hex, total))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn hash_cache_hits_on_unchanged_file_and_persists() {
        let tmp = std::env::temp_dir().join(format!("esach_hcache_{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&tmp).unwrap();
        let file = tmp.join("sample.bin");
        let cache_file = tmp.join("gdrive_hash_cache.json");
        std::fs::write(&file, b"hello northpad backup").unwrap();

        let mut cache = HashCache::load(&cache_file);
        let r1 = cache.hash_file(&file).unwrap();
        assert!(!r1.cache_hit);
        assert_eq!(r1.size, 21);

        let r2 = cache.hash_file(&file).unwrap();
        assert!(r2.cache_hit);
        assert_eq!(r2.sha256, r1.sha256);

        cache.save().unwrap();
        let mut reloaded = HashCache::load(&cache_file);
        let r3 = reloaded.hash_file(&file).unwrap();
        assert!(r3.cache_hit);
        assert_eq!(r3.sha256, r1.sha256);
        assert!(reloaded.verify_file_matches(&file, &r1.sha256));

        let _ = std::fs::remove_dir_all(&tmp);
    }

    #[test]
    fn hash_cache_invalidates_when_file_changes() {
        let tmp = std::env::temp_dir().join(format!("esach_hcache2_{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&tmp).unwrap();
        let file = tmp.join("sample.bin");
        let cache_file = tmp.join("gdrive_hash_cache.json");
        std::fs::write(&file, b"version 1").unwrap();

        let mut cache = HashCache::load(&cache_file);
        let r1 = cache.hash_file(&file).unwrap();
        assert!(!r1.cache_hit);

        std::fs::write(&file, b"version 2 - longer").unwrap();
        let r2 = cache.hash_file(&file).unwrap();
        assert!(!r2.cache_hit);
        assert_ne!(r2.sha256, r1.sha256);
        assert_eq!(r2.size, 18);

        let _ = std::fs::remove_dir_all(&tmp);
    }
}
