//! Lines to browsers: WebTransport over QUIC, on one UDP socket.
//!
//! A line has one reliable channel, for whatever must arrive, and packets, for
//! whatever is old news by the time it could be sent again. All lines lie in
//! one array and one loop looks after them. There are no threads and no tasks
//! per line, as those would cost more memory than a game does.

use crate::room::{LineId, Out};
use crate::tls::{self, provider};
use crate::wire::up;
use bytes::{Buf, Bytes, BytesMut};
use quinn_proto::crypto::rustls::QuicClientConfig;
use quinn_proto::{
    AcceptError, ClientConfig, Connection, ConnectionHandle, DatagramEvent, Dir, Endpoint, EndpointConfig, Event, ServerConfig, StreamEvent,
    StreamId, TransportConfig, VarInt,
};
use rustls::pki_types::{CertificateDer, PrivateKeyDer};
use std::net::{SocketAddr, UdpSocket};
use std::sync::Arc;
use std::time::{Duration, Instant};
use web_transport_proto::{ConnectError, ConnectRequest, ConnectResponse, Frame, Settings};

/// What a line brings.
pub enum Word<'a> {
    /// The line is up. Only a caller hears this.
    Ready,
    Packet(&'a [u8]),
    Message(u8, &'a [u8]),
    /// A piece of a whole game, on its way to somebody else.
    Copy { epoch: u8, first: bool, last: bool, bytes: &'a [u8] },
    Gone,
}
pub trait Ear {
    fn hear(&mut self, line: LineId, word: Word, net: &mut Net);
}

/// No message is longer than this, apart from a whole game.
const LONGEST_MESSAGE: usize = 128;
const LONGEST_PART: usize = 16 * 1024;
const LONGEST_COPY: u32 = 256 * 1024;
/// A line that can't take what the room says is of no use to its player.
const MOST_WAITING: usize = 512 * 1024;
/// QUIC gives up on a silent line after this many milliseconds.
const SILENT_MS: u32 = 10_000;
/// A line needs far more while it is being set up. Once lines have come or
/// gone, what they no longer need goes back to the system this often.
const TIDY: Duration = Duration::from_secs(30);

struct Line {
    connection: Connection,
    since: Instant,
    /// The request that opened the line, and the reliable channel within it.
    session: Option<StreamId>,
    talk: Option<StreamId>,
    /// The page behind it asked to be called this. For checks.
    name: Option<Box<str>>,
    /// The start of a message whose end hasn't come yet.
    partial: Vec<u8>,
    /// The rest of a game on its way through: its epoch and how much is left.
    copying: Option<(u8, u32)>,
    /// What the network wouldn't take yet.
    waiting: Vec<u8>,
    /// Something was said that shouldn't wait for the next tick.
    urgent: bool,
    over: bool,
}

pub struct Net {
    socket: UdpSocket,
    endpoint: Endpoint,
    /// By the number that QUIC gave the connection.
    lines: Vec<Option<Box<Line>>>,
    buffer: Vec<u8>,
    most: usize,
    calls: bool,
    /// Lines have come or gone since the memory was last tidied up.
    untidy: bool,
    tidied: Instant,
}

fn transport() -> Arc<TransportConfig> {
    let mut t = TransportConfig::default();
    t.max_concurrent_bidi_streams(2u32.into())
        .max_concurrent_uni_streams(4u32.into())
        .max_idle_timeout(Some(VarInt::from_u32(SILENT_MS).into()))
        .stream_receive_window(65_536u32.into())
        .receive_window(65_536u32.into())
        .send_window(65_536)
        .datagram_receive_buffer_size(Some(16_384))
        .datagram_send_buffer_size(4096)
        .enable_segmentation_offload(false)
        .mtu_discovery_config(None);
    Arc::new(t)
}

/// What the server shows to prove who it is.
pub fn server_config(chain: Vec<CertificateDer<'static>>, key: PrivateKeyDer<'static>) -> Result<ServerConfig, Box<dyn std::error::Error>> {
    let tls = rustls::ServerConfig::builder_with_provider(provider())
        .with_protocol_versions(&[&rustls::version::TLS13])?
        .with_no_client_auth()
        .with_single_cert(chain, key)?;
    let mut config = ServerConfig::with_crypto(Arc::new(tls::Server::new(tls)?));
    config.transport_config(transport());
    Ok(config)
}

impl Net {
    fn new(socket: UdpSocket, server: Option<ServerConfig>, most: usize) -> std::io::Result<Self> {
        socket.set_nonblocking(true)?;
        enlarge_buffers(&socket);
        let calls = server.is_none();
        let mut common = EndpointConfig::default();
        common.supported_versions(vec![tls::QUIC]);
        let endpoint = Endpoint::new(Arc::new(common), server.map(Arc::new), false, None);
        Ok(Self { socket, endpoint, lines: Vec::new(), buffer: Vec::with_capacity(2048), most, calls, untidy: false, tidied: Instant::now() })
    }
    pub fn serve(socket: UdpSocket, config: ServerConfig, most: usize) -> std::io::Result<Self> {
        Self::new(socket, Some(config), most)
    }
    /// For pretend players.
    pub fn caller(socket: UdpSocket) -> std::io::Result<Self> {
        Self::new(socket, None, usize::MAX)
    }
    pub fn renew(&mut self, config: ServerConfig) {
        self.endpoint.set_server_config(Some(Arc::new(config)));
    }
    pub fn socket(&self) -> &UdpSocket {
        &self.socket
    }
    pub fn open(&self) -> usize {
        self.lines.iter().flatten().count()
    }
    pub fn name(&self, line: LineId) -> Option<&str> {
        self.line(line)?.name.as_deref()
    }
    /// How long a line has been up.
    pub fn age(&self, line: LineId) -> Duration {
        self.line(line).map_or(Duration::ZERO, |l| l.since.elapsed())
    }
    pub fn lines(&self) -> impl Iterator<Item = LineId> + '_ {
        self.lines.iter().enumerate().filter(|(_, l)| l.as_ref().is_some_and(|l| !l.over)).map(|(i, _)| i as LineId)
    }
    fn line(&self, line: LineId) -> Option<&Line> {
        self.lines.get(line as usize)?.as_deref()
    }
    fn line_mut(&mut self, line: LineId) -> Option<&mut Line> {
        self.lines.get_mut(line as usize)?.as_deref_mut()
    }
    fn add(&mut self, handle: ConnectionHandle, connection: Connection) {
        if self.lines.len() <= handle.0 {
            self.lines.resize_with(handle.0 + 1, || None);
        }
        self.untidy = true;
        self.lines[handle.0] = Some(Box::new(Line {
            connection, since: Instant::now(), session: None, talk: None, name: None,
            partial: Vec::new(), copying: None, waiting: Vec::new(), urgent: true, over: false,
        }));
    }

    // ---- Whatever has come in
    /// Takes everything that has arrived and passes it on.
    pub fn receive(&mut self, ear: &mut dyn Ear) {
        let mut packet = [0; 2048];
        let mut touched = Vec::new();
        // Leave the loop now and then, or a flood would keep it from its rooms.
        for _ in 0..4096 {
            let Ok((size, from)) = self.socket.recv_from(&mut packet) else { break };
            let now = Instant::now();
            self.buffer.clear();
            match self.endpoint.handle(now, from, None, None, BytesMut::from(&packet[..size]), &mut self.buffer) {
                Some(DatagramEvent::ConnectionEvent(handle, event)) => {
                    let line = handle.0 as LineId;
                    if let Some(l) = self.line_mut(line) {
                        l.connection.handle_event(event);
                        self.attend(line, ear);
                        touched.push(line);
                    }
                }
                Some(DatagramEvent::NewConnection(incoming)) => {
                    if self.open() >= self.most {
                        let refusal = self.endpoint.refuse(incoming, &mut self.buffer);
                        let _ = self.socket.send_to(&self.buffer[..refusal.size], refusal.destination);
                        continue;
                    }
                    match self.endpoint.accept(incoming, now, &mut self.buffer, None) {
                        Ok((handle, connection)) => {
                            self.add(handle, connection);
                            self.attend(handle.0 as LineId, ear);
                            touched.push(handle.0 as LineId);
                        }
                        Err(AcceptError { response: Some(response), .. }) => {
                            let _ = self.socket.send_to(&self.buffer[..response.size], response.destination);
                        }
                        Err(_) => {}
                    }
                }
                Some(DatagramEvent::Response(response)) => {
                    let _ = self.socket.send_to(&self.buffer[..response.size], response.destination);
                }
                None => {}
            }
        }
        // Answer whatever can't wait. Everything else goes with the next tick.
        for line in touched {
            if self.line(line).is_some_and(|l| l.urgent) {
                self.flush(line);
            }
        }
    }
    /// Everything that QUIC has to say about one line.
    fn attend(&mut self, line: LineId, ear: &mut dyn Ear) {
        while let Some(event) = self.line_mut(line).and_then(|l| l.connection.poll()) {
            match event {
                Event::Connected => self.greet(line),
                Event::DatagramReceived => {
                    while let Some(mut bytes) = self.line_mut(line).and_then(|l| l.connection.datagrams().recv()) {
                        // Each packet names its session. A line has only one.
                        let known = web_transport_proto::VarInt::decode(&mut bytes).is_ok();
                        if known && self.line(line).is_some_and(|l| l.talk.is_some() && !l.over) {
                            ear.hear(line, Word::Packet(&bytes), self);
                        }
                    }
                }
                Event::Stream(StreamEvent::Opened { dir }) => {
                    while let Some(id) = self.line_mut(line).and_then(|l| l.connection.streams().accept(dir)) {
                        self.read(line, id, ear);
                    }
                }
                Event::Stream(StreamEvent::Readable { id }) => self.read(line, id, ear),
                Event::Stream(StreamEvent::Writable { .. }) => self.write(line, &[]),
                Event::ConnectionLost { .. } => self.lose(line, ear),
                _ => {}
            }
        }
    }
    fn lose(&mut self, line: LineId, ear: &mut dyn Ear) {
        let Some(l) = self.line_mut(line) else { return };
        if !std::mem::replace(&mut l.over, true) {
            ear.hear(line, Word::Gone, self);
        }
    }

    // ---- From a QUIC connection to a WebTransport session
    fn greet(&mut self, line: LineId) {
        let calls = self.calls;
        let Some(l) = self.line_mut(line) else { return };
        l.urgent = true;
        let mut settings = Settings::default();
        settings.enable_webtransport(1);
        let mut bytes = Vec::new();
        settings.encode(&mut bytes);
        if let Some(id) = l.connection.streams().open(Dir::Uni) {
            let _ = l.connection.send_stream(id).write(&bytes);
        }
        if calls {
            bytes.clear();
            let url: url::Url = "https://localhost/play".parse().unwrap();
            if let (Ok(()), Some(id)) = (ConnectRequest::new(url).encode(&mut bytes), l.connection.streams().open(Dir::Bi)) {
                let _ = l.connection.send_stream(id).write(&bytes);
                l.session = Some(id);
            }
        }
    }
    fn read(&mut self, line: LineId, id: StreamId, ear: &mut dyn Ear) {
        loop {
            let Some(l) = self.line_mut(line) else { return };
            if l.over {
                return;
            }
            let mut stream = l.connection.recv_stream(id);
            let Ok(mut chunks) = stream.read(true) else { return };
            let next = chunks.next(LONGEST_PART);
            let more = chunks.finalize();
            l.urgent |= more.should_transmit();
            match next {
                // The other side's settings, which hold no surprises.
                Ok(Some(_)) if id.dir() == Dir::Uni => {}
                Ok(Some(chunk)) => self.take(line, id, chunk.bytes, ear),
                Err(quinn_proto::ReadError::Blocked) => return,
                // Finished or torn down. Without its request or its channel the
                // line is of no use.
                Ok(None) | Err(_) => {
                    if l.session == Some(id) || l.talk == Some(id) {
                        self.lose(line, ear);
                        self.close(line);
                    }
                    return;
                }
            }
        }
    }
    fn take(&mut self, line: LineId, id: StreamId, bytes: Bytes, ear: &mut dyn Ear) {
        let calls = self.calls;
        let Some(l) = self.line_mut(line) else { return };
        if l.talk == Some(id) {
            return self.messages(line, bytes, ear);
        }
        if l.session == Some(id) && (!calls || l.talk.is_some()) {
            // It only ever says that it is over, and then it is finished as well.
            return;
        }
        l.partial.extend_from_slice(&bytes);
        let whole = std::mem::take(&mut l.partial);
        let mut rest = &whole[..];
        let too_long = whole.len() > 8192;
        if calls {
            match ConnectResponse::decode(&mut rest) {
                Ok(yes) if yes.status.is_success() => {
                    let Some(talk) = l.connection.streams().open(Dir::Bi) else { return };
                    l.talk = Some(talk);
                    let mut start = Vec::new();
                    Frame::WEBTRANSPORT.encode(&mut start);
                    web_transport_proto::VarInt::from_u32(0).encode(&mut start);
                    self.write(line, &start);
                    ear.hear(line, Word::Ready, self);
                }
                Err(ConnectError::UnexpectedEnd) if !too_long => l.partial = whole,
                _ => self.close(line),
            }
        } else if l.session.is_none() {
            let answer = match ConnectRequest::decode(&mut rest) {
                Ok(asked) if asked.url.path() == "/play" => {
                    l.name = asked.url.query_pairs().find(|(key, _)| key == "qa").map(|(_, name)| name.into());
                    l.session = Some(id);
                    http::StatusCode::OK
                }
                Err(ConnectError::UnexpectedEnd) if !too_long => {
                    l.partial = whole;
                    return;
                }
                _ => http::StatusCode::NOT_FOUND,
            };
            let mut bytes = Vec::new();
            let _ = ConnectResponse::new(answer).encode(&mut bytes);
            let mut stream = l.connection.send_stream(id);
            let _ = stream.write(&bytes);
            if l.session.is_none() {
                let _ = stream.finish();
            }
            l.urgent = true;
        } else {
            // A channel starts by saying which session it belongs to.
            let start = Frame::decode(&mut rest).and_then(|kind| web_transport_proto::VarInt::decode(&mut rest).map(|_| kind));
            match start {
                Ok(Frame::WEBTRANSPORT) => {
                    l.talk = Some(id);
                    let rest = Bytes::copy_from_slice(rest);
                    self.messages(line, rest, ear);
                }
                Err(_) => l.partial = whole,
                Ok(_) => self.close(line),
            }
        }
    }

    // ---- Messages on the reliable channel
    fn messages(&mut self, line: LineId, bytes: Bytes, ear: &mut dyn Ear) {
        let calls = self.calls;
        let Some(l) = self.line_mut(line) else { return };
        let held = std::mem::take(&mut l.partial);
        let mut all = if held.is_empty() { bytes } else { Bytes::from([&held[..], &bytes].concat()) };
        while !all.is_empty() {
            let Some(l) = self.line_mut(line).filter(|l| !l.over) else { return };
            // A whole game goes straight on, as it comes.
            if let Some((epoch, left)) = l.copying {
                let part = all.split_to(all.len().min(left as usize));
                let left = left - part.len() as u32;
                l.copying = (left > 0).then_some((epoch, left));
                ear.hear(line, Word::Copy { epoch, first: false, last: left == 0, bytes: &part }, self);
                continue;
            }
            if all.len() < 5 {
                break;
            }
            let (length, kind) = (u32::from_be_bytes(all[..4].try_into().unwrap()), all[4]);
            if !calls && kind == up::COPY {
                if length < 2 || length > LONGEST_COPY {
                    return self.close(line);
                }
                if all.len() < 6 {
                    break;
                }
                let epoch = all[5];
                all.advance(6);
                l.copying = Some((epoch, length - 1));
                ear.hear(line, Word::Copy { epoch, first: true, last: false, bytes: &[] }, self);
                continue;
            }
            if length as usize > if calls { LONGEST_PART * 2 } else { LONGEST_MESSAGE } {
                return self.close(line);
            }
            if all.len() < 5 + length as usize {
                break;
            }
            let message = all.split_to(5 + length as usize);
            ear.hear(line, Word::Message(kind, &message[5..]), self);
        }
        if let Some(l) = self.line_mut(line) {
            l.partial = all.to_vec();
        }
    }
    /// Says as much as the network takes, and keeps the rest for later.
    fn write(&mut self, line: LineId, bytes: &[u8]) {
        let Some(l) = self.line_mut(line) else { return };
        let Some(talk) = l.talk else { return };
        l.urgent = true;
        let mut stream = l.connection.send_stream(talk);
        let mut put = |mut bytes: &[u8]| {
            while !bytes.is_empty() {
                match stream.write(bytes) {
                    Ok(n) => bytes = &bytes[n..],
                    Err(_) => break,
                }
            }
            bytes.len()
        };
        if !l.waiting.is_empty() {
            let left = put(&l.waiting);
            l.waiting.drain(..l.waiting.len() - left);
        }
        if l.waiting.is_empty() {
            let left = put(bytes);
            l.waiting = bytes[bytes.len() - left..].to_vec();
        } else {
            l.waiting.extend_from_slice(bytes);
        }
        if l.waiting.len() > MOST_WAITING {
            self.close(line);
        }
    }

    // ---- Out again
    /// Once a tick: whatever QUIC has to do by now, and everything there is to send.
    pub fn tick(&mut self, ear: &mut dyn Ear) {
        for line in 0..self.lines.len() as LineId {
            let now = Instant::now();
            let Some(l) = self.line_mut(line) else { continue };
            if l.connection.poll_timeout().is_some_and(|at| at <= now) {
                l.connection.handle_timeout(now);
                self.attend(line, ear);
            }
            self.flush(line);
        }
        if self.untidy && self.tidied.elapsed() > TIDY {
            self.untidy = false;
            self.tidied = Instant::now();
            #[cfg(target_env = "gnu")]
            unsafe {
                libc::malloc_trim(0);
            }
        }
    }
    fn flush(&mut self, line: LineId) {
        let now = Instant::now();
        let Self { lines, endpoint, socket, buffer, untidy, .. } = self;
        let Some(place) = lines.get_mut(line as usize) else { return };
        let Some(l) = place else { return };
        l.urgent = false;
        let mut drained = false;
        loop {
            while let Some(event) = l.connection.poll_endpoint_events() {
                drained |= event.is_drained();
                if let Some(event) = endpoint.handle_event(ConnectionHandle(line as usize), event) {
                    l.connection.handle_event(event);
                }
            }
            buffer.clear();
            let Some(packet) = l.connection.poll_transmit(now, 1, buffer) else { break };
            // A full socket loses it, as any network might.
            let _ = socket.send_to(&buffer[..packet.size], packet.destination);
        }
        if drained {
            *place = None;
            *untidy = true;
        }
    }

    // ---- For pretend players
    pub fn call(&mut self, to: SocketAddr, config: ClientConfig) -> LineId {
        let (handle, connection) = self.endpoint.connect(Instant::now(), config, to, "localhost").expect("a sound address");
        self.add(handle, connection);
        self.flush(handle.0 as LineId);
        handle.0 as LineId
    }
}

impl Out for Net {
    fn say(&mut self, line: LineId, message: Vec<u8>) {
        self.write(line, &message);
    }
    fn packet(&mut self, line: LineId, bytes: &[u8]) {
        let Some(l) = self.line_mut(line) else { return };
        let mut whole = BytesMut::with_capacity(bytes.len() + 1);
        // The session it belongs to, which is always the first.
        whole.extend_from_slice(&[0]);
        whole.extend_from_slice(bytes);
        let _ = l.connection.datagrams().send(whole.freeze(), true);
    }
    fn close(&mut self, line: LineId) {
        let Some(l) = self.line_mut(line) else { return };
        l.over = true;
        l.urgent = true;
        l.connection.close(Instant::now(), 0u32.into(), Bytes::new());
    }
}

/// How a pretend player calls. It trusts whoever answers, as it only ever
/// calls this same computer.
pub fn caller_config() -> ClientConfig {
    #[derive(Debug)]
    struct Anyone(Arc<rustls::crypto::CryptoProvider>);
    use rustls::client::danger::{HandshakeSignatureValid, ServerCertVerified, ServerCertVerifier};
    impl ServerCertVerifier for Anyone {
        fn verify_server_cert(
            &self, _: &CertificateDer<'_>, _: &[CertificateDer<'_>], _: &rustls::pki_types::ServerName<'_>, _: &[u8], _: rustls::pki_types::UnixTime,
        ) -> Result<ServerCertVerified, rustls::Error> {
            Ok(ServerCertVerified::assertion())
        }
        fn verify_tls12_signature(&self, _: &[u8], _: &CertificateDer<'_>, _: &rustls::DigitallySignedStruct) -> Result<HandshakeSignatureValid, rustls::Error> {
            Ok(HandshakeSignatureValid::assertion())
        }
        fn verify_tls13_signature(&self, _: &[u8], _: &CertificateDer<'_>, _: &rustls::DigitallySignedStruct) -> Result<HandshakeSignatureValid, rustls::Error> {
            Ok(HandshakeSignatureValid::assertion())
        }
        fn supported_verify_schemes(&self) -> Vec<rustls::SignatureScheme> {
            self.0.signature_verification_algorithms.supported_schemes()
        }
    }
    let mut tls = rustls::ClientConfig::builder_with_provider(provider())
        .with_protocol_versions(&[&rustls::version::TLS13])
        .unwrap()
        .dangerous()
        .with_custom_certificate_verifier(Arc::new(Anyone(provider())))
        .with_no_client_auth();
    tls.alpn_protocols = vec![b"h3".to_vec()];
    tls.resumption = rustls::client::Resumption::disabled();
    let mut config = ClientConfig::new(Arc::new(QuicClientConfig::try_from(tls).unwrap()));
    config.transport_config(transport());
    config
}

fn enlarge_buffers(socket: &UdpSocket) {
    use std::os::fd::AsRawFd;
    let size: libc::c_int = 4 * 1024 * 1024;
    for option in [libc::SO_RCVBUF, libc::SO_SNDBUF] {
        // The system may grant less. It works with whatever it gets.
        unsafe {
            libc::setsockopt(socket.as_raw_fd(), libc::SOL_SOCKET, option, &size as *const _ as *const _, size_of::<libc::c_int>() as u32);
        }
    }
}
/// Sleeps until something arrives, or this much time has passed.
pub fn wait(socket: &UdpSocket, most: Duration) {
    use std::os::fd::AsRawFd;
    let mut one = libc::pollfd { fd: socket.as_raw_fd(), events: libc::POLLIN, revents: 0 };
    // Round up, or the last part of a millisecond is spent spinning.
    let ms = most.as_micros().div_ceil(1000).min(1000) as libc::c_int;
    unsafe {
        libc::poll(&mut one, 1, ms);
    }
}
