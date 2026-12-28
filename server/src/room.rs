//! One room: two seats, and what counted in the last few ticks.
//!
//! The room never sees the game. It takes both players' inputs, decides once
//! and for all what counts in each tick, and tells both. From that they work
//! out the same game. All it knows of the run is which one it is and how long
//! it has been played.

use crate::wire::{act, Code, Holding, Presence, Reader, Report, Say, Start, Up};
use crate::wire::{AGAIN, INPUT, MORE, MOST_ACTS, PACKET_BYTES, PACKET_TICKS, SENT, STOPPED};

pub type LineId = u32;
/// Where a room's words go. A line is one browser's connection.
pub trait Out {
    /// Over the reliable channel, in one framed message.
    fn say(&mut self, line: LineId, message: Vec<u8>);
    /// As a packet, which may be lost.
    fn packet(&mut self, line: LineId, bytes: &[u8]);
    fn close(&mut self, line: LineId);
}

/// After this many ticks without a word a fighter stops, and after more of
/// them nothing can hurt them.
const STOP_AFTER: u32 = 30;
const AWAY_AFTER: u32 = 180;
/// A press that came too late still happens a moment later, up to this many ticks.
const PATIENCE: u32 = 15;
/// How far ahead of the room a browser may send its inputs.
const HORIZON: u32 = 120;
/// How far a browser may fall behind before it takes its partner's game, and
/// before it goes on without what it missed.
const LOST_AFTER: u32 = 64;
const GONE_AFTER: u32 = 600;
/// Of what goes into one packet, the most that may be said again.
const RESENT_BYTES: usize = 600;
/// What a queue of ticks holds on a good line.
const USUAL_BYTES: usize = 512;

/// A bad moment on the line makes a queue grow. It shouldn't stay that large
/// for the rest of the game.
fn settle(queue: &mut Vec<u8>) {
    if queue.capacity() > 4 * USUAL_BYTES && queue.len() < USUAL_BYTES {
        queue.shrink_to(USUAL_BYTES);
    }
}

/// A few presses, back to back.
#[derive(Default)]
struct Acts {
    count: u8,
    bytes: Vec<u8>,
}
impl Acts {
    fn push(&mut self, act: &[u8]) {
        if (self.count as usize) < MOST_ACTS {
            self.count += 1;
            self.bytes.extend(act);
        }
    }
    fn clear(&mut self) {
        self.count = 0;
        self.bytes.clear();
    }
}

pub struct Seat {
    pub presence: Presence,
    pub line: Option<LineId>,
    /// What makes this player's token theirs. Unknown after the server
    /// restarted, until they come back.
    pub nonce: Option<[u8; 8]>,
    /// When the line came or went, and when it was last heard, in milliseconds.
    pub since: u64,
    pub heard: u64,
    /// Counts how often this browser was told to start.
    epoch: u8,
    /// It has started, and says what its player does.
    playing: bool,
    /// It is waiting for its partner's game.
    awaiting: bool,
    /// The rules have been told that this player is off the line.
    marked: bool,
    /// Everything from here on is in ticks. The room's own when it was told to
    /// start and when it was last heard, and the first one that it played.
    started: u32,
    heard_at: u32,
    from: u32,
    /// The room's tick when it had its game and began to play.
    began: u32,
    /// Its latest input, and the first decided tick that it still needs.
    newest: u32,
    pub confirmed: u32,
    /// How long it takes to hear that a tick has arrived, in eighths.
    round_trip: u32,
    /// What got lost is said again one tick after another, and only once per
    /// round trip: the next tick to say, and when this pass over them began.
    again: u32,
    pass: u32,
    /// Which of the last 128 ticks had their input counted, newest first.
    counted: u128,
    /// Inputs that came ahead of their tick: tick, length, bytes.
    early: Vec<u8>,
    /// Presses that missed their tick, and what the room itself has to say.
    late: Acts,
    word: Acts,
    /// The state after some of the latest ticks, as this browser has it.
    reports: [(u32, u32); 4],
}
impl Default for Seat {
    fn default() -> Self {
        Self {
            presence: Presence::Open, line: None, nonce: None, since: 0, heard: 0,
            epoch: 0, playing: false, awaiting: false, marked: false,
            started: 0, heard_at: 0, from: 0, began: 0, newest: 0, confirmed: 0, round_trip: 0, again: 0, pass: 0, counted: 0,
            early: Vec::new(), late: Acts::default(), word: Acts::default(), reports: [(u32::MAX, 0); 4],
        }
    }
}
impl Seat {
    pub fn taken(&self) -> bool {
        matches!(self.presence, Presence::Here | Presence::Away)
    }
    /// Takes the input for this tick, and forgets any before it.
    fn take_early(&mut self, tick: u32, into: &mut Vec<u8>) -> bool {
        let (mut at, mut found) = (0, false);
        while at < self.early.len() {
            let entry = &self.early[at..];
            let (its, length) = (u32::from_be_bytes(entry[..4].try_into().unwrap()), entry[4] as usize);
            if its > tick {
                at += 5 + length;
                continue;
            }
            if its == tick {
                into.push(length as u8);
                into.extend(&entry[5..5 + length]);
                found = true;
            }
            self.early.drain(at..at + 5 + length);
        }
        settle(&mut self.early);
        found
    }
    fn holds_early(&self, tick: u32) -> bool {
        let mut at = 0;
        while at < self.early.len() {
            if self.early[at..at + 4] == tick.to_be_bytes() {
                return true;
            }
            at += 5 + self.early[at + 4] as usize;
        }
        false
    }
}

/// What was decided, until both browsers have it. Each tick is two bytes of
/// length and then, for each seat, how, the input if there was one, and more
/// acts if there were any, both with their length in front.
#[derive(Default)]
struct Decided {
    first: u32,
    bytes: Vec<u8>,
}
impl Decided {
    fn drop_before(&mut self, tick: u32) {
        let mut at = 0;
        while self.first < tick && at < self.bytes.len() {
            at += 2 + u16::from_be_bytes([self.bytes[at], self.bytes[at + 1]]) as usize;
            self.first += 1;
        }
        self.bytes.drain(..at);
        settle(&mut self.bytes);
        self.first = self.first.max(tick);
    }
    fn restart(&mut self, tick: u32) {
        self.bytes.clear();
        self.first = tick;
    }
}

pub struct Room {
    pub code: Code,
    pub running: bool,
    /// Anyone may be sent here by "Find a game".
    pub open: bool,
    /// The edition of the rules that both pages play by.
    pub edition: u32,
    pub seed: u32,
    /// The next tick to be decided. It only counts decisions. The game's own
    /// clock starts over with each run.
    pub tick: u32,
    /// How long the run had been played, and at which tick somebody said so.
    progress: (u32, u32),
    /// When the last player's line went, in milliseconds.
    pub empty_at: Option<u64>,
    pub seats: [Seat; 2],
    decided: Decided,
    /// How often the two browsers disagreed. It should never happen.
    pub strays: u32,
    /// How many inputs made no sense. A browser of ours never sends one.
    pub odd: u32,
}

impl Room {
    pub fn new(code: Code, seed: u32, edition: u32, open: bool) -> Self {
        Self {
            code, running: false, open, edition, seed, tick: 0, progress: (0, 0), empty_at: None,
            seats: Default::default(), decided: Decided::default(), strays: 0, odd: 0,
        }
    }
    /// How far along the run can be by now. It may be a little less.
    pub fn progress(&self) -> u32 {
        self.progress.0 + (self.tick - self.progress.1)
    }
    pub fn go_on_from(&mut self, holds: &Holding) {
        self.seed = holds.seed;
        self.progress = (holds.progress, self.tick);
        self.running |= holds.begun;
    }
    pub fn announce(&self, out: &mut dyn Out) {
        let seats = [self.seats[0].presence, self.seats[1].presence];
        for line in self.seats.iter().filter_map(|s| s.line) {
            out.say(line, Say::Room { running: self.running, seats }.write());
        }
    }

    // ---- What the room says in the game
    fn word(&mut self, seat: usize, act: &[u8]) {
        self.seats[seat].word.push(act);
    }
    pub fn join(&mut self) {
        self.word(1, &[act::JOIN]);
    }
    pub fn begin(&mut self) {
        self.word(0, &[act::BEGIN]);
    }
    /// The rules start another run if this one is lost, and ignore this if not.
    pub fn again(&mut self, seat: usize, seed: u32) {
        let mut act = vec![act::AGAIN];
        act.extend(seed.to_be_bytes());
        self.word(seat, &act);
    }
    /// The fighter stays in the fight, safe, until their player is back.
    pub fn away(&mut self, seat: usize, leaving: bool) {
        self.seats[seat].marked = true;
        self.word(seat, &[act::AWAY, leaving as u8]);
    }

    // ---- Starting a browser
    /// Tells a browser where to get the game, and which tick comes next.
    pub fn start(&mut self, seat: usize, how: Start, out: &mut dyn Out) {
        let (tick, seed) = (self.tick, self.seed);
        // Its partner will answer with a game that is at least this far.
        let confirmed = if how == Start::Copy { self.seats[1 - seat].confirmed } else { tick };
        let s = &mut self.seats[seat];
        s.epoch = s.epoch.wrapping_add(1);
        // Whoever has only fallen behind has been silent for as long as before.
        if !s.playing {
            s.heard_at = tick;
        }
        s.playing = false;
        s.awaiting = how == Start::Copy;
        s.started = tick;
        s.newest = tick;
        s.confirmed = confirmed;
        s.round_trip = 30 * 8;
        s.counted = 0;
        s.early.clear();
        s.late.clear();
        s.reports = Default::default();
        s.reports.fill((u32::MAX, 0));
        let epoch = s.epoch;
        if let Some(line) = s.line {
            out.say(line, Say::Start { how, epoch, tick, seed }.write());
        }
        if how == Start::Copy {
            if let Some(line) = self.seats[1 - seat].line {
                // Whoever has just come in only enters the game with the next tick.
                out.say(line, Say::Give { epoch, tick: tick + 1 }.write());
            }
        }
    }
    /// This browser's own game is the best there is. Anybody else takes it.
    pub fn lead(&mut self, seat: usize, how: Start, out: &mut dyn Out) {
        self.decided.restart(self.tick);
        self.start(seat, how, out);
        if self.seats[1 - seat].line.is_some() {
            self.start(1 - seat, Start::Copy, out);
        }
    }
    /// The line is gone. Whoever was waiting for this browser's game goes on
    /// from their own.
    pub fn unplug(&mut self, seat: usize, out: &mut dyn Out) {
        let s = &mut self.seats[seat];
        s.line = None;
        s.playing = false;
        s.awaiting = false;
        let other = &self.seats[1 - seat];
        if other.line.is_some() && other.awaiting {
            self.lead(1 - seat, Start::Yours, out);
        }
    }
    /// Is this browser's game the room's game right now?
    pub fn has_game(&self, seat: usize) -> bool {
        self.seats[seat].line.is_some() && !self.seats[seat].awaiting
    }
    /// Where a copy that `seat` sent should go, if it is still wanted.
    pub fn copy_goes_to(&self, seat: usize, epoch: u8) -> Option<LineId> {
        let other = &self.seats[1 - seat];
        other.line.filter(|_| other.awaiting && other.epoch == epoch)
    }
    /// The browser says that it can't go on.
    pub fn lost(&mut self, seat: usize, out: &mut dyn Out) {
        if self.has_game(1 - seat) {
            self.start(seat, Start::Copy, out);
        } else {
            self.lead(seat, Start::Yours, out);
        }
    }
    /// Something for a browser to hear while it hasn't started yet.
    pub fn reassure(&self, out: &mut dyn Out) {
        for s in self.seats.iter().filter(|s| !s.playing) {
            if let Some(line) = s.line {
                let mut quiet = self.tick.saturating_sub(1).to_be_bytes().to_vec();
                quiet.extend([128, 0]);
                out.packet(line, &quiet);
            }
        }
    }

    // ---- What a browser sends
    pub fn hear(&mut self, seat: usize, packet: &[u8]) {
        let Some(up) = Up::read(packet) else { return };
        let tick = self.tick;
        let s = &mut self.seats[seat];
        if up.epoch != s.epoch || s.line.is_none() || up.heard > tick || up.confirmed < s.confirmed && !s.playing {
            return;
        }
        if !s.playing {
            s.playing = true;
            s.awaiting = false;
            s.from = up.confirmed;
            s.began = tick;
            (s.again, s.pass) = (up.confirmed, tick);
            s.marked = true;
        }
        if s.marked {
            s.marked = false;
            s.word.push(&[act::BACK]);
        }
        self.odd += up.odd as u32;
        s.heard_at = tick;
        s.confirmed = s.confirmed.max(up.confirmed);
        s.round_trip = (s.round_trip * 7 + (tick - up.heard) * 8) / 8;
        for (at, input) in up.inputs.iter().flatten() {
            let at = *at;
            if at > tick + HORIZON {
                continue;
            }
            s.newest = s.newest.max(at);
            if at >= tick {
                if s.early.len() < 4096 && !s.holds_early(at) {
                    s.early.extend(at.to_be_bytes());
                    s.early.push(input.bytes.len() as u8);
                    s.early.extend(input.bytes);
                }
                continue;
            }
            // Too late to count as it was, and it comes more than once. A gift
            // is still taken, and a swing starts a moment later, but an old
            // press is forgotten.
            let ago = tick - 1 - at;
            if ago < 128 {
                if s.counted >> ago & 1 == 1 {
                    continue;
                }
                s.counted |= 1 << ago;
            }
            for act in input.acts().filter(|act| act[0] == act::TAKE || tick - at < PATIENCE) {
                s.late.push(act);
            }
        }
    }

    /// Both browsers say what they hold after the same ticks.
    pub fn report(&mut self, seat: usize, said: Report, out: &mut dyn Out) {
        let s = &mut self.seats[seat];
        if !s.playing || said.tick < s.from || said.tick >= self.tick {
            return;
        }
        s.reports.rotate_right(1);
        s.reports[0] = (said.tick, said.hash);
        if said.tick >= self.progress.1 {
            self.seed = said.seed;
            self.progress = (said.progress, said.tick);
        }
        let theirs = self.seats[1 - seat].reports.iter().find(|r| r.0 == said.tick);
        if theirs.is_some_and(|r| r.1 != said.hash) {
            // There is no telling which of them is right. Take the host's.
            self.strays += 1;
            self.start(1, Start::Copy, out);
        }
    }

    // ---- One tick
    /// Whether anybody is there to play it.
    pub fn alive(&self) -> bool {
        self.seats.iter().any(|s| s.line.is_some() && s.playing)
    }
    pub fn step(&mut self, out: &mut dyn Out) {
        if !self.alive() {
            return;
        }
        let tick = self.tick;
        self.decide(tick);
        self.tick += 1;
        self.look_after(out);
        for seat in 0..2 {
            if let (Some(line), true) = (self.seats[seat].line, self.seats[seat].playing) {
                let mut bytes = [0; PACKET_BYTES];
                let length = self.write_packet(seat, &mut bytes);
                out.packet(line, &bytes[..length]);
            }
        }
    }
    fn decide(&mut self, tick: u32) {
        let Self { decided: Decided { bytes, .. }, seats, .. } = self;
        let start = bytes.len();
        bytes.extend([0, 0]);
        for s in seats {
            let silent = tick - s.heard_at;
            if s.line.is_some() && !s.marked && silent >= AWAY_AFTER {
                s.marked = true;
                s.word.push(&[act::AWAY, 0]);
            }
            let tag = bytes.len();
            bytes.push(INPUT);
            let found = s.take_early(tick, bytes);
            s.counted = s.counted << 1 | found as u128;
            if !found {
                bytes[tag] = if s.playing && silent < STOP_AFTER { AGAIN } else { STOPPED };
            }
            let count = s.word.count + s.late.count;
            if count > 0 {
                bytes[tag] |= MORE;
                bytes.extend(((1 + s.word.bytes.len() + s.late.bytes.len()) as u16).to_be_bytes());
                bytes.push(count);
                bytes.extend(&s.word.bytes);
                bytes.extend(&s.late.bytes);
                s.word.clear();
                s.late.clear();
            }
        }
        let length = (bytes.len() - start - 2) as u16;
        bytes[start..start + 2].copy_from_slice(&length.to_be_bytes());
    }
    /// Forgets what both have, and starts anybody afresh who fell too far behind.
    fn look_after(&mut self, out: &mut dyn Out) {
        for seat in 0..2 {
            let (s, mate) = (&self.seats[seat], &self.seats[1 - seat]);
            if s.line.is_none() {
                continue;
            }
            // A copy may take a while to arrive. Whoever has just begun with
            // one gets time to catch up.
            let behind = self.tick - s.confirmed.max(s.began);
            let help = self.has_game(1 - seat) && mate.playing && mate.confirmed > s.confirmed;
            // There is no use in sending one while nobody answers.
            let answers = s.playing && self.tick - s.heard_at < STOP_AFTER;
            let lost = answers && help && behind > LOST_AFTER;
            if lost || s.confirmed < self.decided.first || self.tick - s.confirmed > GONE_AFTER {
                self.lost(seat, out);
            }
        }
        let needed = self.seats.iter().filter(|s| s.line.is_some()).map(|s| s.confirmed).min();
        self.decided.drop_before(needed.unwrap_or(self.tick).min(self.tick));
    }
    /// The newest two ticks, and before them whatever has been on its way for
    /// longer than it should take, or was decided before this browser began.
    fn write_packet(&mut self, seat: usize, packet: &mut [u8; PACKET_BYTES]) -> usize {
        let Self { decided, seats, tick, .. } = self;
        let (s, tick) = (&mut seats[seat], *tick);
        let early = (s.newest as i64 - (tick - 1) as i64).clamp(-128, 127) + 128;
        packet[..4].copy_from_slice(&(tick - 1).to_be_bytes());
        packet[4] = early as u8;
        let (mut count, mut length, mut full) = (0, 6, false);
        let overdue = s.round_trip / 8 + 2;
        if tick - s.pass > overdue {
            (s.again, s.pass) = (s.confirmed, tick);
        }
        let mut from = Reader::new(&decided.bytes);
        for at in decided.first..tick {
            let size = u16::from_be_bytes(from.take(2).unwrap().try_into().unwrap());
            let mut entry = Reader::new(from.take(size as usize).unwrap());
            let new = at + 2 >= tick;
            let due = at >= s.again && (at < s.began || tick - at > overdue);
            full |= count + 2 >= PACKET_TICKS || length > RESENT_BYTES;
            if at < s.confirmed || !new && (!due || full) {
                continue;
            }
            let before = length;
            let mut fits = true;
            let mut put = |bytes: &[u8]| {
                fits &= length + bytes.len() <= PACKET_BYTES;
                if fits {
                    packet[length..length + bytes.len()].copy_from_slice(bytes);
                    length += bytes.len();
                }
            };
            put(&((tick - 1 - at) as u16).to_be_bytes());
            for whose in 0..2 {
                let tag = entry.u8().unwrap();
                let input = if tag & 3 == INPUT {
                    let size = entry.u8().unwrap();
                    entry.take(size as usize).unwrap()
                } else {
                    &[]
                };
                // Your own input needn't come back to you, unless you have
                // started afresh since you sent it.
                if tag & 3 == INPUT && whose == seat && at >= s.started {
                    put(&[tag & MORE | SENT]);
                } else {
                    put(&[tag]);
                    put(input);
                }
                if tag & MORE != 0 {
                    let size = u16::from_be_bytes(entry.take(2).unwrap().try_into().unwrap());
                    put(entry.take(size as usize).unwrap());
                }
            }
            if fits {
                count += 1;
                if !new {
                    s.again = at + 1;
                }
            } else {
                length = before;
                full = true;
            }
        }
        packet[5] = count as u8;
        length
    }

    // ---- For the numbers
    /// What this room keeps outside its own record.
    pub fn held_bytes(&self) -> usize {
        self.decided.bytes.capacity()
            + self.seats.iter().map(|s| s.early.capacity() + s.late.bytes.capacity() + s.word.bytes.capacity()).sum::<usize>()
    }
}
