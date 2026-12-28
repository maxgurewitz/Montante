//! The built game over plain HTTP, for playing on one's own network, and the
//! few questions that a page or a check may ask of the server.

use std::fs;
use std::io::{BufRead, BufReader, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::path::{Component, Path, PathBuf};
use std::sync::atomic::{AtomicUsize, Ordering::Relaxed};
use std::sync::mpsc::{sync_channel, Sender, SyncSender};
use std::sync::{Arc, Mutex};
use std::time::Duration;

/// A question for the loop that holds the rooms.
pub struct Ask {
    pub path: String,
    pub query: String,
    pub reply: SyncSender<Option<String>>,
}
#[derive(Clone)]
pub struct Site {
    pub files: PathBuf,
    /// Where the rooms are and which certificate to trust, as JSON.
    pub address: Arc<Mutex<String>>,
    pub ask: Sender<Ask>,
}
const MOST_VISITORS: usize = 64;
/// Tells the page that its rooms are here.
const ENTRY: &str = "<head><meta name=\"montante-rooms\">";

impl Site {
    pub fn serve(self, listener: TcpListener) {
        static VISITORS: AtomicUsize = AtomicUsize::new(0);
        for stream in listener.incoming().flatten() {
            if VISITORS.fetch_add(1, Relaxed) >= MOST_VISITORS {
                VISITORS.fetch_sub(1, Relaxed);
                continue;
            }
            let site = self.clone();
            let visit = move || {
                let _ = site.visit(stream);
                VISITORS.fetch_sub(1, Relaxed);
            };
            if std::thread::Builder::new().stack_size(128 * 1024).spawn(visit).is_err() {
                VISITORS.fetch_sub(1, Relaxed);
            }
        }
    }
    fn visit(&self, mut stream: TcpStream) -> std::io::Result<()> {
        stream.set_read_timeout(Some(Duration::from_secs(10)))?;
        stream.set_write_timeout(Some(Duration::from_secs(30)))?;
        let mut from = BufReader::new(stream.try_clone()?.take(16 * 1024));
        let mut line = String::new();
        from.read_line(&mut line)?;
        let mut header = String::new();
        while from.read_line(&mut header)? > 2 {
            header.clear();
        }
        let mut words = line.split(' ');
        let (method, target) = (words.next().unwrap_or(""), words.next().unwrap_or("/"));
        let (path, query) = target.split_once('?').unwrap_or((target, ""));
        let head = method == "HEAD";
        let (status, kind, cache, body) = if method == "GET" || head { self.answer(path, query) } else { ("405 Method Not Allowed", "text/plain", "no-store", Vec::new()) };
        write!(
            stream,
            "HTTP/1.1 {status}\r\ncontent-type: {kind}\r\ncontent-length: {}\r\ncache-control: {cache}\r\naccess-control-allow-origin: *\r\nconnection: close\r\n\r\n",
            body.len()
        )?;
        if !head {
            stream.write_all(&body)?;
        }
        stream.flush()
    }
    fn answer(&self, path: &str, query: &str) -> (&'static str, &'static str, &'static str, Vec<u8>) {
        const JSON: &str = "application/json";
        if path == "/rooms.json" {
            return ("200 OK", JSON, "no-store", self.address.lock().unwrap().clone().into_bytes());
        }
        if matches!(path, "/health" | "/step" | "/stats") {
            let (reply, answer) = sync_channel(1);
            let asked = self.ask.send(Ask { path: path.into(), query: query.into(), reply });
            if let (Ok(()), Ok(Some(body))) = (asked, answer.recv_timeout(Duration::from_secs(20))) {
                return ("200 OK", JSON, "no-store", body.into_bytes());
            }
        } else if let Some((name, body)) = self.file(path) {
            let cache = if name.starts_with("assets") { "public,max-age=31536000,immutable" } else { "no-cache" };
            return ("200 OK", kind(&name), cache, body);
        }
        ("404 Not Found", "text/plain", "no-store", b"Not found".to_vec())
    }
    fn file(&self, path: &str) -> Option<(PathBuf, Vec<u8>)> {
        // The build may live under /qa/. Serve it from there and from the root.
        let path = unescape(path)?;
        let inner = path.trim_start_matches('/');
        let inner = inner.strip_prefix("qa/").unwrap_or(if inner == "qa" { "" } else { inner });
        let name = PathBuf::from(if inner.is_empty() { "index.html" } else { inner });
        // Nothing outside the folder has a name here.
        if !name.components().all(|part| matches!(part, Component::Normal(_))) {
            return None;
        }
        let body = fs::read(self.files.join(&name)).ok()?;
        if name == Path::new("index.html") {
            return Some((name, String::from_utf8(body).ok()?.replacen("<head>", ENTRY, 1).into_bytes()));
        }
        Some((name, body))
    }
}

fn unescape(text: &str) -> Option<String> {
    let (mut bytes, mut from) = (Vec::with_capacity(text.len()), text.bytes());
    while let Some(byte) = from.next() {
        bytes.push(if byte == b'%' {
            let digits = [from.next()?, from.next()?];
            u8::from_str_radix(std::str::from_utf8(&digits).ok()?, 16).ok()?
        } else {
            byte
        });
    }
    String::from_utf8(bytes).ok().filter(|text| !text.contains('\0'))
}
fn kind(name: &Path) -> &'static str {
    match name.extension().and_then(|e| e.to_str()).unwrap_or("") {
        "html" => "text/html; charset=utf-8",
        "js" | "mjs" => "text/javascript",
        "css" => "text/css",
        "json" | "webmanifest" => "application/json",
        "svg" => "image/svg+xml",
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "webp" => "image/webp",
        "avif" => "image/avif",
        "ico" => "image/x-icon",
        "mp3" => "audio/mpeg",
        "ogg" => "audio/ogg",
        "wav" => "audio/wav",
        "m4a" => "audio/mp4",
        "woff2" => "font/woff2",
        "wasm" => "application/wasm",
        _ => "application/octet-stream",
    }
}
/// The value of one field in the part of an address after the "?".
pub fn field(query: &str, name: &str) -> Option<String> {
    query.split('&').filter_map(|pair| pair.split_once('=')).find(|(key, _)| *key == name).and_then(|(_, value)| unescape(value))
}
