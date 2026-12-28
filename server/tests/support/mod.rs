//! A lobby with pretend browsers around it: no sockets, a pretend clock, and
//! lines that can be slow or lossy.

#![allow(dead_code)]

use rooms::lobby::{Limits, Lobby};
use rooms::pretend::{framed, read_said, write_hello, write_report, Hands, Player};
use rooms::room::{LineId, Out, Room};
use rooms::wire::{up, Hello, Holding, Refusal, Want, PROTOCOL};
use std::collections::VecDeque;

pub const KEY: &[u8] = b"a key for tests";
pub const LIMITS: Limits = Limits { rooms: 4, grace: 60_000, empty: 600_000, silent: 15_000 };

enum Parcel {
    Message(Vec<u8>),
    Packet(Vec<u8>),
}
#[derive(Default)]
struct Post(Vec<(LineId, Option<Parcel>)>);
impl Out for Post {
    fn say(&mut self, line: LineId, message: Vec<u8>) {
        self.0.push((line, Some(Parcel::Message(message))));
    }
    fn packet(&mut self, line: LineId, bytes: &[u8]) {
        self.0.push((line, Some(Parcel::Packet(bytes.to_vec()))));
    }
    fn close(&mut self, line: LineId) {
        self.0.push((line, None));
    }
}

/// One browser's end of a line. Its place in the list is the line's number.
#[derive(Default)]
pub struct End {
    pub player: Player,
    pub closed: bool,
    pub packets: usize,
    /// How often it was told to start.
    pub starts: Vec<rooms::wire::Start>,
    /// In ticks, each way.
    pub lag: usize,
    /// Of this many packets, one gets lost.
    pub loss: u32,
    down: VecDeque<(usize, Parcel)>,
    up: VecDeque<(usize, Parcel)>,
}
pub struct World {
    pub lobby: Lobby,
    pub now: u64,
    pub ends: Vec<End>,
    ticks: usize,
    dice: u32,
}
impl World {
    pub fn new() -> Self {
        Self::with(LIMITS)
    }
    pub fn with(limits: Limits) -> Self {
        Self { lobby: Lobby::new(limits, KEY), now: 0, ends: Vec::new(), ticks: 0, dice: 1 }
    }
    /// The server starts anew. Every line is gone.
    pub fn restart(&mut self) {
        self.lobby = Lobby::new(LIMITS, KEY);
        for end in &mut self.ends {
            end.closed = true;
        }
    }
    pub fn room(&self) -> &Room {
        self.lobby.rooms().next().expect("a room")
    }
    pub fn player(&self, line: usize) -> &Player {
        &self.ends[line].player
    }

    // ---- What the browsers say
    pub fn hello(&mut self, want: Want, change: impl FnOnce(&mut Hello)) -> usize {
        let mut hello = Hello { protocol: PROTOCOL, edition: 1, want, seed: 5, code: None, token: None, holds: None };
        change(&mut hello);
        let line = self.ends.len();
        self.ends.push(End { player: Player { remembers: true, copy_bytes: 40_000, ..Player::default() }, ..End::default() });
        self.say(line, framed(up::HELLO, &write_hello(&hello)));
        line
    }
    pub fn invite(&mut self) -> usize {
        self.hello(Want::Invite, |_| {})
    }
    pub fn join(&mut self, host: usize) -> usize {
        let code = self.player(host).code;
        self.hello(Want::Join, |h| h.code = Some(code))
    }
    pub fn come_back(&mut self, line: usize, holds: Option<Holding>) -> usize {
        let (code, token) = (self.player(line).code, self.player(line).token);
        self.hello(Want::Return, |h| (h.code, h.token, h.holds) = (Some(code), Some(token), holds))
    }
    pub fn refusal(&self, line: usize) -> Option<Refusal> {
        self.player(line).refused
    }
    pub fn pair(&mut self) -> (usize, usize) {
        let host = self.invite();
        (host, self.join(host))
    }
    /// Two players in the middle of a run.
    pub fn running(&mut self) -> (usize, usize) {
        let (host, guest) = self.pair();
        self.play(5);
        self.tell(host, up::BEGIN, &[]);
        self.play(5);
        assert!(self.room().running);
        (host, guest)
    }
    pub fn tell(&mut self, line: usize, kind: u8, bytes: &[u8]) {
        self.say(line, framed(kind, bytes));
    }
    pub fn report(&mut self, line: usize, tick: u32, hash: u32, progress: u32) {
        let seed = self.player(line).seed;
        self.tell(line, up::REPORT, &write_report(tick, hash, seed, progress));
    }
    pub fn drop(&mut self, line: usize) {
        let mut post = Post::default();
        self.lobby.drop(line as LineId, self.now, &mut post);
        self.ends[line].closed = true;
        self.deliver(post);
    }
    fn say(&mut self, line: usize, message: Vec<u8>) {
        let mut post = Post::default();
        let (kind, bytes) = (message[4], &message[5..]);
        if kind == up::COPY {
            // It passes through in pieces, just as it comes off the network.
            let (epoch, pieces) = (bytes[0], bytes[1..].chunks(1500));
            let count = pieces.len();
            for (i, piece) in pieces.enumerate() {
                self.lobby.copy(line as LineId, epoch, i == 0, i + 1 == count, piece, &mut post);
            }
        } else {
            self.lobby.message(line as LineId, kind, bytes, self.now, &mut post);
        }
        self.deliver(post);
    }
    pub fn packet(&mut self, line: usize, bytes: &[u8]) {
        self.lobby.packet(line as LineId, bytes, self.now);
    }

    // ---- Back to the browsers
    fn deliver(&mut self, post: Post) {
        for (line, parcel) in post.0 {
            let at = line as usize;
            let Some(parcel) = parcel else {
                self.ends[at].closed = true;
                continue;
            };
            if self.ends[at].closed {
                continue;
            }
            let lag = self.ends[at].lag;
            if lag > 0 {
                let due = self.ticks + lag;
                if matches!(parcel, Parcel::Message(_)) || !self.unlucky(at) {
                    self.ends[at].down.push_back((due, parcel));
                }
            } else {
                self.hear(at, parcel);
            }
        }
    }
    fn unlucky(&mut self, line: usize) -> bool {
        self.dice = self.dice.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
        self.ends[line].loss > 0 && (self.dice >> 8) % self.ends[line].loss == 0
    }
    fn hear(&mut self, line: usize, parcel: Parcel) {
        let end = &mut self.ends[line];
        match parcel {
            Parcel::Packet(bytes) => {
                end.packets += 1;
                end.player.packet(&bytes);
                if let Some(copy) = end.player.owed() {
                    if end.lag > 0 {
                        let due = self.ticks + end.lag;
                        end.up.push_back((due, Parcel::Message(copy)));
                    } else {
                        self.say(line, copy);
                    }
                }
            }
            Parcel::Message(message) => {
                assert_eq!(u32::from_be_bytes(message[..4].try_into().unwrap()) as usize, message.len() - 5);
                let said = read_said(message[4], &message[5..]).expect("a known message");
                if let rooms::pretend::Said::Start { how, .. } = said {
                    end.starts.push(how);
                }
                end.player.hear(said);
            }
        }
    }

    // ---- Time
    pub fn play(&mut self, ticks: usize) {
        self.play_with(ticks, |_, _| Hands::default());
    }
    /// One tick after another, with `hands` for each line at its own tick.
    pub fn play_with(&mut self, ticks: usize, mut hands: impl FnMut(usize, u32) -> Hands) {
        for _ in 0..ticks {
            self.ticks += 1;
            for line in 0..self.ends.len() {
                if self.ends[line].closed {
                    continue;
                }
                let at = self.ends[line].player.tick;
                if let Some(packet) = self.ends[line].player.play(hands(line, at)) {
                    if self.ends[line].lag == 0 {
                        self.packet(line, &packet);
                    } else if !self.unlucky(line) {
                        let due = self.ticks + self.ends[line].lag;
                        self.ends[line].up.push_back((due, Parcel::Packet(packet)));
                    }
                }
                while self.ends[line].up.front().is_some_and(|p| p.0 <= self.ticks) {
                    match self.ends[line].up.pop_front().unwrap().1 {
                        Parcel::Packet(bytes) => self.packet(line, &bytes),
                        Parcel::Message(message) => self.say(line, message),
                    }
                }
            }
            let mut post = Post::default();
            self.lobby.step(&mut post);
            self.deliver(post);
            for line in 0..self.ends.len() {
                while self.ends[line].down.front().is_some_and(|p| p.0 <= self.ticks) {
                    let (_, parcel) = self.ends[line].down.pop_front().unwrap();
                    self.hear(line, parcel);
                }
            }
            self.now += if self.ticks % 3 == 0 { 16 } else { 17 };
            if self.ticks % 15 == 0 {
                self.look_after();
            }
        }
    }
    pub fn look_after(&mut self) {
        let mut post = Post::default();
        self.lobby.look_after(self.now, &mut post);
        self.deliver(post);
    }
    /// Seconds go by without a tick. Whoever is listed keeps talking.
    pub fn pass(&mut self, seconds: u64, lines: &[usize]) {
        for _ in 0..seconds {
            self.now += 1000;
            for &line in lines {
                self.packet(line, &[]);
            }
            self.look_after();
        }
    }
    /// Every press that counted for a seat, as this browser heard it, and when.
    pub fn acts(&self, line: usize, seat: usize) -> Vec<(u32, Vec<u8>)> {
        self.player(line).played(seat).into_iter().flat_map(|(tick, hands)| hands.acts.into_iter().map(move |act| (tick, act))).collect()
    }
    pub fn kinds(&self, line: usize, seat: usize) -> Vec<u8> {
        self.acts(line, seat).into_iter().map(|(_, act)| act[0]).collect()
    }
}
