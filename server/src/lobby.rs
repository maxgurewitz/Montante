//! Who is in which room. Nothing here touches sockets or the real clock, so
//! tests can drive it.

use crate::room::{LineId, Out, Room, Seat};
use crate::wire::{up, Code, Hello, Presence, Refusal, Report, Say, Start, Token, Want, PROTOCOL};
use ring::{hmac, rand};

/// Everything in milliseconds.
#[derive(Clone, Copy)]
pub struct Limits {
    pub rooms: usize,
    /// How long a place in the waiting room is held for someone whose line dropped.
    pub grace: u64,
    /// How long an empty room is remembered.
    pub empty: u64,
    /// A line that says nothing for this long is dead.
    pub silent: u64,
}
pub const LIMITS: Limits = Limits { rooms: 2000, grace: 60_000, empty: 600_000, silent: 15_000 };

/// No vowels, so a code never spells anything, and none that sound or look alike.
const LETTERS: &[u8; 20] = b"BCDFGHJKLMNPQRSTVWXZ";

#[derive(Clone, Copy)]
struct Place {
    room: u32,
    seat: u8,
}

pub struct Lobby {
    limits: Limits,
    /// Every room lies in one array. A free one has no name.
    rooms: Vec<Room>,
    free: Vec<u32>,
    lines: Vec<Option<Place>>,
    key: hmac::Key,
    dice: rand::SystemRandom,
}

const NOWHERE: Code = [0; 5];

impl Lobby {
    /// The key signs the seat tokens. With the same key a restarted server
    /// still knows its players.
    pub fn new(limits: Limits, key: &[u8]) -> Self {
        Self {
            limits, rooms: Vec::new(), free: Vec::new(), lines: Vec::new(),
            key: hmac::Key::new(hmac::HMAC_SHA256, key), dice: rand::SystemRandom::new(),
        }
    }
    pub fn rooms(&self) -> impl Iterator<Item = &Room> {
        self.rooms.iter().filter(|r| r.code != NOWHERE)
    }
    pub fn players(&self) -> usize {
        self.lines.iter().flatten().count()
    }
    pub fn seated(&self, line: LineId) -> bool {
        self.place(line).is_some()
    }
    fn place(&self, line: LineId) -> Option<Place> {
        *self.lines.get(line as usize)?
    }
    fn random<const N: usize>(&self) -> [u8; N] {
        rand::generate(&self.dice).expect("the system has random numbers").expose()
    }
    fn find(&self, code: Code) -> Option<u32> {
        self.rooms.iter().position(|r| r.code == code && code != NOWHERE).map(|i| i as u32)
    }
    fn new_code(&self) -> Code {
        loop {
            // The bias toward the first letters doesn't matter here.
            let code = self.random::<5>().map(|n| LETTERS[n as usize % LETTERS.len()]);
            if self.find(code).is_none() {
                return code;
            }
        }
    }

    // ---- Tokens
    /// A token says which seat of which room is whose, and only this server can
    /// have written it. The server itself doesn't have to remember.
    fn sign(&self, code: Code, seat: u8, nonce: [u8; 8]) -> Token {
        let mut about = [0; 14];
        about[..5].copy_from_slice(&code);
        about[5] = seat;
        about[6..].copy_from_slice(&nonce);
        let mut token = [0; 24];
        token[..8].copy_from_slice(&nonce);
        token[8..].copy_from_slice(&hmac::sign(&self.key, &about).as_ref()[..16]);
        token
    }
    /// Whose token this is.
    fn known(&self, code: Code, token: Token) -> Option<(usize, [u8; 8])> {
        let nonce = token[..8].try_into().unwrap();
        (0..2).find(|&seat| {
            let ours = self.sign(code, seat as u8, nonce);
            ours.iter().zip(&token).fold(0, |all, (a, b)| all | (a ^ b)) == 0
        }).map(|seat| (seat, nonce))
    }

    // ---- What a browser says
    pub fn packet(&mut self, line: LineId, bytes: &[u8], now: u64) {
        let Some(Place { room, seat }) = self.place(line) else { return };
        let room = &mut self.rooms[room as usize];
        room.seats[seat as usize].heard = now;
        room.hear(seat as usize, bytes);
    }
    pub fn message(&mut self, line: LineId, kind: u8, bytes: &[u8], now: u64, out: &mut dyn Out) {
        let Some(Place { room: at, seat }) = self.place(line) else {
            if let (up::HELLO, Some(hello)) = (kind, Hello::read(bytes)) {
                if let Err(why) = self.hello(line, hello, now, out) {
                    out.say(line, Say::Refused(why).write());
                }
            }
            return;
        };
        let (room, seat) = (&mut self.rooms[at as usize], seat as usize);
        room.seats[seat].heard = now;
        match kind {
            up::BEGIN => {
                if !room.running && room.seats.iter().all(|s| s.presence == Presence::Here) {
                    room.running = true;
                    room.begin();
                    room.announce(out);
                }
            }
            up::AGAIN => {
                if room.running {
                    let seed = u32::from_be_bytes(self.random()) >> 1;
                    self.rooms[at as usize].again(seat, seed);
                }
            }
            up::LOST => room.lost(seat, out),
            up::REPORT => {
                if let Some(said) = Report::read(bytes) {
                    room.report(seat, said, out);
                }
            }
            up::LEAVE => {
                self.lines[line as usize] = None;
                out.close(line);
                room.unplug(seat, out);
                self.vacate(at, seat, now, out);
            }
            _ => {}
        }
    }
    /// A piece of one browser's game, on its way to the other. It is passed on
    /// as it comes, and never kept.
    pub fn copy(&self, line: LineId, epoch: u8, first: bool, last: bool, bytes: &[u8], out: &mut dyn Out) {
        let Some(Place { room, seat }) = self.place(line) else { return };
        if let Some(to) = self.rooms[room as usize].copy_goes_to(seat as usize, epoch) {
            out.say(to, Say::Part { first, last, bytes }.write());
        }
    }

    fn hello(&mut self, line: LineId, hello: Hello, now: u64, out: &mut dyn Out) -> Result<(), Refusal> {
        if hello.protocol != PROTOCOL {
            return Err(Refusal::Version);
        }
        match hello.want {
            Want::Return => {
                let (Some(code), Some(token)) = (hello.code, hello.token) else { return Err(Refusal::Unknown) };
                return self.come_back(line, code, token, hello, now, out);
            }
            Want::Join => {
                let at = hello.code.and_then(|code| self.find(code)).ok_or(Refusal::Unknown)?;
                let room = &self.rooms[at as usize];
                if room.running || room.seats[1].taken() {
                    return Err(Refusal::Full);
                }
                if room.edition != hello.edition {
                    return Err(Refusal::Version);
                }
                self.join(line, at, now, out);
            }
            Want::Find => {
                let waits = |r: &Room| r.open && !r.running && r.edition == hello.edition && !r.seats[1].taken() && r.seats[0].presence == Presence::Here;
                match self.rooms.iter().position(|r| r.code != NOWHERE && waits(r)) {
                    Some(at) => self.join(line, at as u32, now, out),
                    None => self.host(line, hello, now, out)?,
                }
            }
            Want::Invite => self.host(line, hello, now, out)?,
        }
        Ok(())
    }
    fn open(&mut self, code: Code, hello: &Hello) -> Result<u32, Refusal> {
        let room = Room::new(code, hello.seed, hello.edition, hello.want == Want::Find);
        if let Some(at) = self.free.pop() {
            self.rooms[at as usize] = room;
            return Ok(at);
        }
        if self.rooms.len() >= self.limits.rooms {
            return Err(Refusal::Busy);
        }
        self.rooms.push(room);
        Ok(self.rooms.len() as u32 - 1)
    }
    fn host(&mut self, line: LineId, hello: Hello, now: u64, out: &mut dyn Out) -> Result<(), Refusal> {
        let at = self.open(self.new_code(), &hello)?;
        self.sit(line, at, 0, self.random(), now, out);
        let room = &mut self.rooms[at as usize];
        room.lead(0, Start::Fresh, out);
        room.announce(out);
        Ok(())
    }
    fn join(&mut self, line: LineId, at: u32, now: u64, out: &mut dyn Out) {
        self.sit(line, at, 1, self.random(), now, out);
        let room = &mut self.rooms[at as usize];
        room.join();
        if room.has_game(0) {
            room.start(1, Start::Copy, out);
        } else {
            // The host's line is down just now. Their fighter stands there all the same.
            room.away(0, false);
            room.lead(1, Start::Fresh, out);
        }
        room.announce(out);
    }
    /// Puts a browser in a seat, and tells it which.
    fn sit(&mut self, line: LineId, at: u32, seat: usize, nonce: [u8; 8], now: u64, out: &mut dyn Out) {
        let code = self.rooms[at as usize].code;
        let token = self.sign(code, seat as u8, nonce);
        let room = &mut self.rooms[at as usize];
        room.empty_at = None;
        let place = &mut room.seats[seat];
        place.presence = Presence::Here;
        place.line = Some(line);
        place.nonce = Some(nonce);
        place.since = now;
        place.heard = now;
        if self.lines.len() <= line as usize {
            self.lines.resize(line as usize + 1, None);
        }
        self.lines[line as usize] = Some(Place { room: at, seat: seat as u8 });
        out.say(line, Say::Seat { code, token, seat: seat as u8 }.write());
    }
    fn come_back(&mut self, line: LineId, code: Code, token: Token, hello: Hello, now: u64, out: &mut dyn Out) -> Result<(), Refusal> {
        let (seat, nonce) = self.known(code, token).ok_or(Refusal::Unknown)?;
        let at = match self.find(code) {
            Some(at) => at,
            None if hello.holds.is_none() => return Err(Refusal::Unknown),
            None => {
                // The room was forgotten, or this server has only just started.
                // Hold the other place for whoever has the token for it.
                let at = self.open(code, &hello)?;
                for s in &mut self.rooms[at as usize].seats {
                    s.presence = Presence::Away;
                    s.since = now;
                }
                at
            }
        };
        let room = &mut self.rooms[at as usize];
        let (place, other) = (&room.seats[seat], room.has_game(1 - seat));
        if !place.taken() || place.nonce.is_some_and(|known| known != nonce) {
            return Err(Refusal::Unknown);
        }
        if other && room.edition != hello.edition {
            return Err(Refusal::Version);
        }
        if !other && room.running && hello.holds.is_none() {
            return Err(Refusal::Unknown);
        }
        // The same place opened twice, or a line that has not noticed it is
        // dead. The newest one wins.
        if let Some(old) = place.line {
            self.lines[old as usize] = None;
            out.close(old);
            self.rooms[at as usize].unplug(seat, out);
        }
        self.sit(line, at, seat, nonce, now, out);
        let room = &mut self.rooms[at as usize];
        let further = hello.holds.filter(|h| h.begun && (!room.running || h.seed == room.seed && h.progress > room.progress()));
        if other && further.is_none() {
            room.start(seat, Start::Copy, out);
        } else {
            room.edition = hello.edition;
            if let Some(holds) = &hello.holds {
                room.go_on_from(holds);
            }
            room.lead(seat, Start::Yours, out);
            self.look_around(at, seat);
        }
        self.rooms[at as usize].announce(out);
        Ok(())
    }
    /// The room goes on from one browser's own game, which may be from before
    /// the other player came, or went.
    fn look_around(&mut self, at: u32, seat: usize) {
        let room = &mut self.rooms[at as usize];
        if !room.running && room.seats[1].taken() {
            room.join();
        }
        let other = &room.seats[1 - seat];
        if other.line.is_none() && other.presence != Presence::Open {
            room.away(1 - seat, other.presence == Presence::Gone);
        }
    }

    // ---- Leaving
    /// The line dropped. Hold their place.
    pub fn drop(&mut self, line: LineId, now: u64, out: &mut dyn Out) {
        let Some(Place { room: at, seat }) = self.place(line) else { return };
        self.lines[line as usize] = None;
        let (room, seat) = (&mut self.rooms[at as usize], seat as usize);
        let place = &mut room.seats[seat];
        place.presence = Presence::Away;
        place.since = now;
        let takes_over = room.seats[1 - seat].line.is_some() && !room.has_game(1 - seat);
        room.unplug(seat, out);
        if takes_over {
            self.look_around(at, 1 - seat);
        } else {
            room.away(seat, false);
        }
        self.watch_empty(at, now);
        self.rooms[at as usize].announce(out);
    }
    /// The player chose to go. Their place is not held.
    fn vacate(&mut self, at: u32, seat: usize, now: u64, out: &mut dyn Out) {
        let room = &mut self.rooms[at as usize];
        room.seats[seat].presence = Presence::Gone;
        let rest = &room.seats[1 - seat];
        if !rest.taken() {
            return self.end(at);
        }
        if room.running {
            room.away(seat, true);
        } else {
            // Whoever stays in the clearing becomes the host, in a game of their own.
            let (line, nonce) = (rest.line, rest.nonce);
            let Some(line) = line else { return self.end(at) };
            room.seats = Default::default();
            self.sit(line, at, 0, nonce.unwrap_or_else(|| self.random()), now, out);
            self.rooms[at as usize].lead(0, Start::Fresh, out);
        }
        self.watch_empty(at, now);
        self.rooms[at as usize].announce(out);
    }
    fn watch_empty(&mut self, at: u32, now: u64) {
        let room = &mut self.rooms[at as usize];
        if room.seats.iter().all(|s| s.line.is_none()) {
            room.empty_at = Some(now);
        }
    }
    fn end(&mut self, at: u32) {
        self.rooms[at as usize] = Room::new(NOWHERE, 0, 0, false);
        self.free.push(at);
    }

    // ---- Time
    /// One tick of every room that somebody is in.
    pub fn step(&mut self, out: &mut dyn Out) {
        for room in &mut self.rooms {
            room.step(out);
        }
    }
    /// Call a few times a second.
    pub fn look_after(&mut self, now: u64, out: &mut dyn Out) {
        for at in 0..self.rooms.len() as u32 {
            for seat in 0..2 {
                let room = &self.rooms[at as usize];
                let Seat { line, presence, heard, since, .. } = room.seats[seat];
                match line {
                    Some(line) if now.saturating_sub(heard) > self.limits.silent => {
                        out.close(line);
                        self.drop(line, now, out);
                    }
                    // Nobody waits in the clearing for someone who isn't coming back.
                    None if presence == Presence::Away && !room.running && room.code != NOWHERE && now.saturating_sub(since) > self.limits.grace =>
                        self.vacate(at, seat, now, out),
                    _ => {}
                }
            }
            let room = &self.rooms[at as usize];
            room.reassure(out);
            if room.empty_at.is_some_and(|empty| now.saturating_sub(empty) >= self.limits.empty) {
                self.end(at);
            }
        }
    }
}
