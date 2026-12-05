mod gguf;

use rusqlite::{params, Connection, OpenFlags, OptionalExtension};
use serde::Serialize;
use std::env;
use std::error::Error;
use std::fs::File;
use std::path::{Path, PathBuf};
use std::time::Duration;

type Result<T> = std::result::Result<T, Box<dyn Error>>;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ModelInfo {
    version: u32,
    tensor_count: u64,
    architecture: Option<String>,
    size: u64,
}

fn model_info(path: &Path) -> Result<ModelInfo> {
    let file = File::open(path)?;
    let size = file.metadata()?.len();
    let mut metadata = gguf::read_gguf_metadata(file)?;
    if metadata.version < 2 || metadata.tensor_count == 0 {
        return Err("Unsupported or empty GGUF model".into());
    }
    Ok(ModelInfo {
        version: metadata.version,
        tensor_count: metadata.tensor_count,
        architecture: metadata.metadata.remove("general.architecture"),
        size,
    })
}

fn connect(path: &Path, writable: bool) -> Result<Connection> {
    let flags = if writable {
        OpenFlags::SQLITE_OPEN_READ_WRITE
    } else {
        OpenFlags::SQLITE_OPEN_READ_ONLY
    };
    let connection = Connection::open_with_flags(path, flags)?;
    connection.busy_timeout(Duration::from_secs(5))?;
    Ok(connection)
}

fn selected_model(path: &Path) -> Result<Option<String>> {
    let connection = connect(path, false)?;
    let stored: Option<String> = connection
        .query_row("SELECT value FROM preferences WHERE key = 'lastModel'", [], |row| row.get(0))
        .optional()?;
    stored.map(|value| serde_json::from_str(&value)).transpose().map_err(Into::into)
}

fn remember_model(path: &Path, model: &str) -> Result<()> {
    let connection = connect(path, true)?;
    let value = serde_json::to_string(model)?;
    connection.execute(
        "INSERT INTO preferences (key, value) VALUES ('lastModel', ?1) \
         ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        params![value],
    )?;
    Ok(())
}

fn run() -> Result<()> {
    let mut args = env::args_os().skip(1);
    let command = args.next().ok_or("Expected a Jan core command")?;
    let path = PathBuf::from(args.next().ok_or("Expected a model or database path")?);
    let value = args.next();
    if args.next().is_some() {
        return Err("Unexpected extra argument".into());
    }
    match (command.to_str(), value) {
        (Some("model-info"), None) => println!("{}", serde_json::to_string(&model_info(&path)?)?),
        (Some("selected-model"), None) => println!("{}", serde_json::to_string(&selected_model(&path)?)?),
        (Some("remember-model"), Some(model)) => {
            let model = model.to_str().filter(|value| !value.is_empty()).ok_or("Expected a model ID")?;
            remember_model(&path, model)?;
            println!("null");
        }
        _ => return Err("Unknown Jan core command or invalid arguments".into()),
    }
    Ok(())
}

fn main() {
    if let Err(error) = run() {
        eprintln!("{error}");
        std::process::exit(1);
    }
}
