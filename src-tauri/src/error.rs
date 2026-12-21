use serde::Serialize;
use thiserror::Error;

#[derive(Debug, Error)]
pub enum AppError {
    #[error("Database error: {0}")]
    Db(#[from] rusqlite::Error),
    #[error("IO error: {0}")]
    Io(#[from] std::io::Error),
    #[error("Lock error: {0}")]
    Lock(String),
    #[error("Not found: {0}")]
    NotFound(String),
    #[error("Invalid input: {0}")]
    InvalidInput(String),
    #[error("Auth error: {0}")]
    Auth(String),
    #[error("NEEDS_REAUTH: {0}")]
    NeedsReauth(String),
    #[error("Network error: {0}")]
    Network(String),
    #[error("QUOTA_EXCEEDED: {0}")]
    QuotaExceeded(String),
    #[error("DISK_FULL: {0}")]
    DiskFull(String),
    #[error("INCOMPATIBLE_SCHEMA: {0}")]
    IncompatibleSchema(String),
}

impl Serialize for AppError {
    fn serialize<S>(&self, serializer: S) -> Result<S::Ok, S::Error>
    where
        S: serde::Serializer,
    {
        serializer.serialize_str(&self.to_string())
    }
}

pub type AppResult<T> = Result<T, AppError>;
