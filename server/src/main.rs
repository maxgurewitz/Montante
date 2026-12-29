//! One process and one loop for every room, and a few threads that hand out
//! the page. `docs/online-design.md` says how it all fits together.

use ring::rand::SecureRandom;
use rooms::lobby::{Lobby, LIMITS};
use rooms::net::{server_config, wait, Ear, Net, Word};
use rooms::room::{LineId, Out, Room, Seat};
use rooms::site::{field, Ask, Site};
use rooms::wire::Code;
use quinn_proto::ServerConfig;
use rustls::pki_types::{pem::PemObject, CertificateDer, PrivateKeyDer};
use std::collections::{BTreeMap, VecDeque};
use std::error::Error;
use std::net::{TcpListener, UdpSocket};
use std::sync::mpsc::channel;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

const TICK: Duration = Duration::from_nanos(1_000_000_000 / 60);
const TICK_MS: f64 = 1000.0 / 60.0;
/// Someone who called has this long to say who they are.
const NAMELESS: Duration = Duration::from_secs(10);
const DAY: Duration = Duration::from_secs(24 * 60 * 60);
/// The page that a link opens. Only the test page takes a server from a link.
const GAME_PAGE: &str = "https://maxgurewitz.github.io/Montante/qa/";

fn setting<T: std::str::FromStr>(name: &str, usual: T) -> T {
    std::env::var(name).ok().and_then(|text| text.parse().ok()).unwrap_or(usual)
}

fn main() -> Result<(), Box<dyn Error>> {
    let (host, port) = (setting("HOST", "0.0.0.0".to_string()), setting("PORT", 8787u16));
    let limits = rooms::lobby::Limits { rooms: setting("MAX_ROOMS", LIMITS.rooms), grace: setting("GRACE_MS", LIMITS.grace), empty: setting("EMPTY_MS", LIMITS.empty), ..LIMITS };
    let mut key = setting("ROOMS_KEY", String::new()).into_bytes();
    if key.is_empty() {
        key = vec![0; 32];
        ring::rand::SystemRandom::new().fill(&mut key).map_err(|_| "no random numbers")?;
    }
    // Checks can stand in for the clock, delay everything that is said and lose
    // one packet in so many.
    let checks = (setting("QA_STEPPED", 0) == 1).then(|| Checks { lag: setting("QA_LAG", 0.0), loss: setting("QA_LOSS", 0), ..Default::default() });

    let (config, hash) = certify(&host)?;
    // Two people to a room, and some room at the door.
    let mut net = Net::serve(UdpSocket::bind((&*host, port))?, config, limits.rooms * 2 + 64)?;
    let address = Arc::new(Mutex::new(describe(port, &hash)));
    let (ask, asked) = channel();
    let site = Site { files: setting("SITE_DIR", "dist-qa".to_string()).into(), address: address.clone(), ask };
    let listener = TcpListener::bind((&*host, port))?;
    std::thread::spawn(move || site.serve(listener));
    println!("Montante rooms on http://localhost:{port} (up to {} at once)", limits.rooms);
    // Where the internet finds this server, if it is told.
    let public = std::env::var("PUBLIC_ADDRESS").ok().filter(|name| !name.is_empty());
    let page = setting("GAME_PAGE", GAME_PAGE.to_string());
    let announce = |hash: &Option<String>| if let Some(public) = &public { println!("Play at {}", invitation(&page, public, hash)) };
    announce(&hash);
    // Every link holds the fingerprint of a certificate made here, so that one
    // stays for as long as browsers let it. A real one may be new any day.
    let lasts = if hash.is_some() { DAY * 12 } else { DAY };

    let mut hall = Hall { lobby: Lobby::new(limits, &key), began: Instant::now(), checks };
    let (mut due, mut certified, mut ticks) = (Instant::now(), Instant::now(), 0u32);
    loop {
        let stepped = hall.checks.is_some();
        wait(net.socket(), if stepped { Duration::from_millis(2) } else { due.saturating_duration_since(Instant::now()) });
        net.receive(&mut hall);
        for question in asked.try_iter() {
            let answer = hall.answer(&question, &mut net);
            let _ = question.reply.send(answer);
        }
        let now = Instant::now();
        if now < due && !stepped {
            continue;
        }
        if stepped {
            net.tick(&mut hall);
            continue;
        }
        // After a long pause, let the time go instead of racing through it.
        if now - due > Duration::from_millis(500) {
            due = now;
        }
        while due <= now {
            hall.step(&mut net);
            due += TICK;
            ticks += 1;
        }
        if ticks >= 15 {
            ticks = 0;
            hall.look_after(&mut net);
            if certified.elapsed() > lasts {
                certified = now;
                match certify(&host) {
                    Ok((config, hash)) => {
                        net.renew(config);
                        *address.lock().unwrap() = describe(port, &hash);
                        if hash.is_some() {
                            announce(&hash);
                        }
                    }
                    Err(why) => eprintln!("Still using the old certificate: {why}"),
                }
            }
        }
        net.tick(&mut hall);
    }
}

// ---- Who the server is
/// A certificate from files, read again every day, or else one made here.
/// Browsers trust the second kind for two weeks at most, and only if the page
/// tells them its fingerprint. The page asks for it, or has it from a link.
fn certify(host: &str) -> Result<(ServerConfig, Option<String>), Box<dyn Error>> {
    if let (Ok(cert), Ok(key)) = (std::env::var("CERT_FILE"), std::env::var("KEY_FILE")) {
        let chain = CertificateDer::pem_file_iter(cert)?.collect::<Result<Vec<_>, _>>()?;
        return Ok((server_config(chain, PrivateKeyDer::from_pem_file(key)?)?, None));
    }
    let key = rcgen::KeyPair::generate()?;
    let mut about = rcgen::CertificateParams::new(vec!["localhost".to_string(), "127.0.0.1".to_string(), host.to_string()])?;
    let now = time::OffsetDateTime::now_utc();
    about.not_before = now - time::Duration::hours(1);
    about.not_after = now + time::Duration::days(13);
    let cert = about.self_signed(&key)?.der().clone();
    let hash = base64(ring::digest::digest(&ring::digest::SHA256, &cert).as_ref());
    let key = PrivateKeyDer::try_from(key.serialize_der())?;
    Ok((server_config(vec![cert], key)?, Some(hash)))
}
fn describe(port: u16, hash: &Option<String>) -> String {
    match hash {
        Some(hash) => format!(r#"{{"port":{port},"hash":"{hash}"}}"#),
        None => format!(r#"{{"port":{port}}}"#),
    }
}
/// The link to share: the game's page, and where to find this server.
fn invitation(page: &str, public: &str, hash: &Option<String>) -> String {
    let cert = hash.as_ref().map(|hash| format!("&cert={hash}")).unwrap_or_default();
    format!("{page}?fixture=co-op&server={public}{cert}")
}
/// The kind of base 64 that fits in a link as it is.
fn base64(bytes: &[u8]) -> String {
    const LETTERS: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
    let mut text = String::new();
    for three in bytes.chunks(3) {
        let n = three.iter().chain(&[0, 0]).take(3).fold(0u32, |n, &b| n << 8 | b as u32);
        for i in 0..=three.len() {
            text.push(LETTERS[(n >> (18 - 6 * i)) as usize & 63] as char);
        }
    }
    text
}

// ---- The rooms, and what stands between them and the network
struct Hall {
    lobby: Lobby,
    began: Instant,
    checks: Option<Checks>,
}
impl Hall {
    /// In milliseconds.
    fn now(&self) -> u64 {
        self.checks.as_ref().map_or_else(|| self.began.elapsed().as_millis() as u64, |c| c.now as u64)
    }
    fn step(&mut self, net: &mut Net) {
        self.lobby.step(&mut Mouth { net, checks: self.checks.as_mut() });
    }
    fn look_after(&mut self, net: &mut Net) {
        let strangers: Vec<LineId> = net.lines().filter(|&line| !self.lobby.seated(line) && net.age(line) > NAMELESS).collect();
        for line in strangers {
            net.close(line);
        }
        let now = self.now();
        self.lobby.look_after(now, &mut Mouth { net, checks: self.checks.as_mut() });
    }
    fn deliver(&mut self, line: LineId, word: Word, net: &mut Net) {
        let now = self.now();
        let mut out = Mouth { net, checks: self.checks.as_mut() };
        match word {
            Word::Ready => {}
            Word::Packet(bytes) => self.lobby.packet(line, bytes, now),
            Word::Message(kind, bytes) => self.lobby.message(line, kind, bytes, now, &mut out),
            Word::Copy { epoch, first, last, bytes } => self.lobby.copy(line, epoch, first, last, bytes, &mut out),
            Word::Gone => self.lobby.drop(line, now, &mut out),
        }
    }
    fn answer(&mut self, Ask { path, query, .. }: &Ask, net: &mut Net) -> Option<String> {
        if path == "/health" {
            let (mut rooms, mut kept, mut strays) = (0, 0, 0);
            for room in self.lobby.rooms() {
                rooms += 1;
                kept += size_of::<Room>() + room.held_bytes();
                strays += room.strays;
            }
            return Some(format!(r#"{{"rooms":{rooms},"players":{},"lines":{},"roomBytes":{kept},"strays":{strays}}}"#, self.lobby.players(), net.open()));
        }
        self.checks.as_ref()?;
        if path == "/stats" {
            let about = |r: &Room| {
                let presence = |s: &Seat| format!("{:?}", s.presence).to_lowercase();
                format!(
                    r#"{{"code":"{}","running":{},"tick":{},"seed":{},"progress":{},"strays":{},"odd":{},"seats":["{}","{}"]}}"#,
                    text(r.code), r.running, r.tick, r.seed, r.progress(), r.strays, r.odd, presence(&r.seats[0]), presence(&r.seats[1])
                )
            };
            return Some(format!("[{}]", self.lobby.rooms().map(about).collect::<Vec<_>>().join(",")));
        }
        // Let some time pass, once everything that was sent has arrived. Then no
        // result depends on how busy this computer is.
        let wanted = field(query, "heard").unwrap_or_default();
        for _ in 0..400 {
            if self.checks.as_ref()?.caught_up(&wanted) {
                break;
            }
            wait(net.socket(), Duration::from_millis(1));
            net.receive(self);
            net.tick(self);
        }
        let mut left = field(query, "ms").and_then(|ms| ms.parse().ok()).unwrap_or(0.0);
        while left > 0.01 {
            let part = f64::min(left, TICK_MS);
            left -= part;
            self.checks.as_mut()?.now += part;
            while let Some((line, parcel)) = self.checks.as_mut()?.next_due() {
                self.hand_over(line, parcel, net);
            }
            self.step(net);
            self.look_after(net);
        }
        net.tick(self);
        self.checks.as_mut()?.forget(net);
        let checks = self.checks.as_ref()?;
        let sent: Vec<_> = checks.tallies.iter().map(|(name, t)| format!(r#""{name}":[{},{}]"#, t.sent.0, t.sent.1)).collect();
        Some(format!(r#"{{"now":{},"sent":{{{}}}}}"#, checks.now, sent.join(",")))
    }
    fn hand_over(&mut self, line: LineId, parcel: Parcel, net: &mut Net) {
        match parcel {
            Parcel::Packet(bytes) => self.deliver(line, Word::Packet(&bytes), net),
            Parcel::Message(kind, bytes) => self.deliver(line, Word::Message(kind, &bytes), net),
            Parcel::Copy(epoch, first, last, bytes) => self.deliver(line, Word::Copy { epoch, first, last, bytes: &bytes }, net),
            Parcel::Gone => self.deliver(line, Word::Gone, net),
            down => {
                if let Some(checks) = &mut self.checks {
                    checks.speak(line, down, net);
                }
            }
        }
    }
}
impl Ear for Hall {
    fn hear(&mut self, line: LineId, word: Word, net: &mut Net) {
        if let Some(checks) = &mut self.checks {
            checks.count_heard(net.name(line), &word);
            if matches!(word, Word::Packet(_)) && checks.unlucky() {
                return;
            }
            if checks.lag > 0.0 {
                checks.post(line, match word {
                    Word::Ready => return,
                    Word::Packet(bytes) => Parcel::Packet(bytes.to_vec()),
                    Word::Message(kind, bytes) => Parcel::Message(kind, bytes.to_vec()),
                    Word::Copy { epoch, first, last, bytes } => Parcel::Copy(epoch, first, last, bytes.to_vec()),
                    Word::Gone => Parcel::Gone,
                });
                return;
            }
        }
        self.deliver(line, word, net);
    }
}
fn text(code: Code) -> String {
    String::from_utf8_lossy(&code).into_owned()
}

/// How the rooms speak: straight to the network, unless a check listens in.
struct Mouth<'a> {
    net: &'a mut Net,
    checks: Option<&'a mut Checks>,
}
impl Mouth<'_> {
    fn speak(&mut self, line: LineId, parcel: Parcel) {
        match &mut self.checks {
            Some(checks) if checks.lag > 0.0 => checks.post(line, parcel),
            Some(checks) => checks.speak(line, parcel, self.net),
            None => {}
        }
    }
}
impl Out for Mouth<'_> {
    fn say(&mut self, line: LineId, message: Vec<u8>) {
        if self.checks.is_none() {
            return self.net.say(line, message);
        }
        self.speak(line, Parcel::Say(message));
    }
    fn packet(&mut self, line: LineId, bytes: &[u8]) {
        if self.checks.is_none() {
            return self.net.packet(line, bytes);
        }
        if !self.checks.as_mut().is_some_and(|checks| checks.unlucky()) {
            self.speak(line, Parcel::Send(bytes.to_vec()));
        }
    }
    fn close(&mut self, line: LineId) {
        if self.checks.is_none() {
            return self.net.close(line);
        }
        self.speak(line, Parcel::Close);
    }
}

// ---- Checks
enum Parcel {
    // On its way to the room.
    Packet(Vec<u8>),
    Message(u8, Vec<u8>),
    Copy(u8, bool, bool, Vec<u8>),
    Gone,
    // On its way to the browser.
    Say(Vec<u8>),
    Send(Vec<u8>),
    Close,
}
/// How many packets crossed a line, and how many bytes of messages.
#[derive(Default)]
struct Tally {
    sent: (u64, u64),
    heard: (u64, u64),
}
#[derive(Default)]
struct Checks {
    now: f64,
    /// Milliseconds each way.
    lag: f64,
    /// Of this many packets, about one gets lost.
    loss: u32,
    dice: u32,
    parcels: VecDeque<(f64, LineId, Parcel)>,
    tallies: BTreeMap<String, Tally>,
}
impl Checks {
    fn unlucky(&mut self) -> bool {
        self.dice = self.dice.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
        self.loss > 0 && (self.dice >> 8) % self.loss == 0
    }
    fn post(&mut self, line: LineId, parcel: Parcel) {
        self.parcels.push_back((self.now + self.lag, line, parcel));
    }
    fn next_due(&mut self) -> Option<(LineId, Parcel)> {
        // They all take equally long, so the first is always the next.
        if self.parcels.front()?.0 > self.now {
            return None;
        }
        self.parcels.pop_front().map(|(_, line, parcel)| (line, parcel))
    }
    fn speak(&mut self, line: LineId, parcel: Parcel, net: &mut Net) {
        let mut nobody = Tally::default();
        let tally = match net.name(line) {
            Some(name) => self.tallies.entry(name.into()).or_default(),
            None => &mut nobody,
        };
        match parcel {
            Parcel::Say(message) => {
                tally.sent.1 += message.len() as u64;
                net.say(line, message);
            }
            Parcel::Send(bytes) => {
                tally.sent.0 += 1;
                net.packet(line, &bytes);
            }
            Parcel::Close => net.close(line),
            _ => {}
        }
    }
    fn count_heard(&mut self, name: Option<&str>, word: &Word) {
        let Some(name) = name else { return };
        let heard = &mut self.tallies.entry(name.into()).or_default().heard;
        match word {
            Word::Packet(_) => heard.0 += 1,
            Word::Message(_, bytes) => heard.1 += 5 + bytes.len() as u64,
            Word::Copy { first, bytes, .. } => heard.1 += if *first { 6 } else { bytes.len() as u64 },
            _ => {}
        }
    }
    /// Whether everything in "name:packets:bytes,…" has arrived.
    fn caught_up(&self, wanted: &str) -> bool {
        wanted.split(',').all(|want| {
            let mut parts = want.split(':');
            let (Some(name), packets, bytes) = (parts.next(), parts.next(), parts.next()) else { return true };
            let number = |text: Option<&str>| text.and_then(|n| n.parse::<u64>().ok()).unwrap_or(0);
            self.tallies.get(name).is_none_or(|t| t.heard.0 >= number(packets) && t.heard.1 >= number(bytes))
        })
    }
    fn forget(&mut self, net: &Net) {
        let up: Vec<_> = net.lines().filter_map(|line| net.name(line)).collect();
        self.tallies.retain(|name, _| up.contains(&&**name));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_link_leads_to_the_server_and_names_its_certificate() {
        let (_, hash) = certify("0.0.0.0").unwrap();
        let link = url::Url::parse(&invitation(GAME_PAGE, "some-name.example:41234", &hash)).unwrap();
        let said: std::collections::HashMap<_, _> = link.query_pairs().into_owned().collect();
        assert_eq!(said["fixture"], "co-op");
        assert_eq!(said["server"], "some-name.example:41234");
        // Nothing in it changes on its way through a link.
        assert_eq!(said["cert"], hash.unwrap());
        assert_eq!(said["cert"].len(), 43);
        // A real certificate needs no introduction.
        assert!(!invitation(GAME_PAGE, "some-name.example:41234", &None).contains("cert"));
    }
    #[test]
    fn base64_is_the_kind_for_links() {
        for (bytes, text) in [(&b""[..], ""), (b"f", "Zg"), (b"fo", "Zm8"), (b"foo", "Zm9v"), (&[0xfb, 0xff, 0xfe], "-__-")] {
            assert_eq!(base64(bytes), text);
        }
    }
}
