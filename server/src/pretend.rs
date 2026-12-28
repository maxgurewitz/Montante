//! The browser's half of the wire, for tests and for pretend players. The real
//! one is `src/wire.ts`.

use crate::wire::{up, Code, Hello, Holding, Presence, Reader, Refusal, Start, Token, Want, AGAIN, INPUT, MORE, SENT, STOPPED};

/// One tick of hands: where to walk, and what was pressed, each press as its
/// own bytes.
#[derive(Clone, Default, PartialEq, Debug)]
pub struct Hands {
    pub x: f32,
    pub z: f32,
    pub acts: Vec<Vec<u8>>,
    /// Where the camera is, now and then.
    pub view: Option<[f32; 9]>,
}
pub const VIEW: [f32; 9] = [0.0, 12.5, 8.4, 0.0, 0.5, -1.1, 46.0, 1.6, 0.0];
impl Hands {
    pub fn walk(x: f32, z: f32) -> Self {
        Self { x, z, ..Self::default() }
    }
    pub fn press(act: &[u8]) -> Self {
        Self { acts: vec![act.to_vec()], ..Self::default() }
    }
    pub fn write(&self) -> Vec<u8> {
        let mut pen = vec![(self.view.is_some() as u8) << 2 | (!self.acts.is_empty() as u8) << 3];
        for n in [self.x, self.z].iter().chain(self.view.iter().flatten()) {
            pen.extend(n.to_be_bytes());
        }
        if !self.acts.is_empty() {
            pen.push(self.acts.len() as u8);
            pen.extend(self.acts.concat());
        }
        pen
    }
}

pub fn write_up(epoch: u8, confirmed: u32, heard: u32, inputs: &[(u32, Hands)]) -> Vec<u8> {
    let newest = inputs.iter().map(|i| i.0).max().unwrap_or(confirmed);
    let mut pen = vec![epoch];
    pen.extend(confirmed.to_be_bytes());
    pen.push((heard - confirmed).min(255) as u8);
    pen.extend(newest.to_be_bytes());
    pen.push(inputs.len() as u8);
    for (tick, hands) in inputs {
        pen.push((newest - tick) as u8);
        pen.extend(hands.write());
    }
    pen
}
pub fn framed(kind: u8, bytes: &[u8]) -> Vec<u8> {
    let mut pen = (bytes.len() as u32).to_be_bytes().to_vec();
    pen.push(kind);
    pen.extend(bytes);
    pen
}
pub fn write_hello(hello: &Hello) -> Vec<u8> {
    let mut pen = vec![hello.protocol];
    pen.extend(hello.edition.to_be_bytes());
    pen.push(match hello.want {
        Want::Invite => 0,
        Want::Find => 1,
        Want::Join => 2,
        Want::Return => 3,
    });
    pen.extend(hello.seed.to_be_bytes());
    pen.push(hello.code.is_some() as u8 | (hello.token.is_some() as u8) << 1 | (hello.holds.is_some() as u8) << 2);
    pen.extend(hello.code.iter().flatten());
    pen.extend(hello.token.iter().flatten());
    if let Some(Holding { seed, progress, begun }) = hello.holds {
        pen.extend(seed.to_be_bytes());
        pen.extend(progress.to_be_bytes());
        pen.push(begun as u8);
    }
    pen
}
pub fn write_report(tick: u32, hash: u32, seed: u32, progress: u32) -> Vec<u8> {
    [tick, hash, seed, progress].iter().flat_map(|n| n.to_be_bytes()).collect()
}
/// `length` bytes of game, which only have to arrive.
pub fn write_copy(epoch: u8, bytes: &[u8]) -> Vec<u8> {
    framed(up::COPY, &[&[epoch], bytes].concat())
}

/// How one seat's input was decided.
#[derive(Clone, PartialEq, Debug)]
pub struct Decided {
    pub how: u8,
    pub hands: Hands,
    pub more: Vec<Vec<u8>>,
}
pub struct Down {
    pub newest: u32,
    pub early: i32,
    pub ticks: Vec<(u32, [Decided; 2])>,
}
fn float(from: &mut Reader) -> Option<f32> {
    from.u32().map(f32::from_bits)
}
fn read_acts(from: &mut Reader) -> Option<Vec<Vec<u8>>> {
    let count = from.u8()?;
    (0..count).map(|_| {
        let kind = from.u8()?;
        let size = [4, 4, 0, 4, 0, 0, 12, 1, 1, 0, 1, 0, 0, 4][kind as usize];
        Some([&[kind], from.take(size)?].concat())
    }).collect()
}
fn read_hands(from: &mut Reader) -> Option<Hands> {
    let flags = from.u8()?;
    let mut hands = Hands::walk(float(from)?, float(from)?);
    if flags & 2 != 0 {
        float(from)?;
    }
    if flags & 4 != 0 {
        let mut view = [0.0; 9];
        for n in &mut view {
            *n = float(from)?;
        }
        hands.view = Some(view);
    }
    if flags & 8 != 0 {
        hands.acts = read_acts(from)?;
    }
    Some(hands)
}
pub fn read_down(bytes: &[u8]) -> Option<Down> {
    let mut from = Reader::new(bytes);
    let (newest, early, count) = (from.u32()?, from.u8()? as i32 - 128, from.u8()?);
    let decided = |from: &mut Reader| {
        let tag = from.u8()?;
        let hands = if tag & 3 == INPUT { read_hands(from)? } else { Hands::default() };
        let more = if tag & MORE != 0 { read_acts(from)? } else { Vec::new() };
        Some(Decided { how: tag & 3, hands, more })
    };
    let ticks = (0..count).map(|_| {
        let back = u16::from_be_bytes(from.take(2)?.try_into().ok()?);
        Some((newest - back as u32, [decided(&mut from)?, decided(&mut from)?]))
    }).collect::<Option<Vec<_>>>()?;
    from.rest().is_empty().then_some(Down { newest, early, ticks })
}

/// What the room said over the reliable channel.
#[derive(Clone, PartialEq, Debug)]
pub enum Said {
    Seat { code: Code, token: Token, seat: u8 },
    Room { running: bool, seats: [Presence; 2] },
    Refused(Refusal),
    Start { how: Start, epoch: u8, tick: u32, seed: u32 },
    Give { epoch: u8, tick: u32 },
    Part { first: bool, last: bool, bytes: Vec<u8> },
}
pub fn read_said(kind: u8, bytes: &[u8]) -> Option<Said> {
    let mut from = Reader::new(bytes);
    let presence = |n: u8| [Presence::Open, Presence::Here, Presence::Away, Presence::Gone].get(n as usize).copied();
    Some(match kind {
        0 => Said::Seat { code: from.take(5)?.try_into().ok()?, token: from.take(24)?.try_into().ok()?, seat: from.u8()? },
        1 => Said::Room { running: from.u8()? == 1, seats: [presence(from.u8()?)?, presence(from.u8()?)?] },
        2 => Said::Refused([Refusal::Full, Refusal::Unknown, Refusal::Busy, Refusal::Version].get(from.u8()? as usize).copied()?),
        3 => Said::Start { how: [Start::Fresh, Start::Yours, Start::Copy].get(from.u8()? as usize).copied()?, epoch: from.u8()?, tick: from.u32()?, seed: from.u32()? },
        4 => Said::Give { epoch: from.u8()?, tick: from.u32()? },
        5 => {
            let flags = from.u8()?;
            Said::Part { first: flags & 1 != 0, last: flags & 2 != 0, bytes: from.rest().to_vec() }
        }
        _ => return None,
    })
}

/// A browser without a game. It answers the room as the real one would, keeps
/// up with what was decided, and does whatever its hands say.
pub struct Player {
    pub seat: usize,
    pub code: Code,
    pub token: Token,
    pub epoch: u8,
    /// Its own clock: the next tick that it plays.
    pub tick: u32,
    /// Every tick below this has been decided and has arrived.
    pub confirmed: u32,
    pub heard: u32,
    /// Waiting for its partner's game.
    pub waiting: bool,
    pub started: bool,
    pub seats: [Presence; 2],
    pub running: bool,
    pub refused: Option<Refusal>,
    pub seed: u32,
    /// What it sent and what came back, from the first tick that it started with.
    pub from: u32,
    pub sent: Vec<(u32, Hands)>,
    pub decided: Vec<(u32, [Decided; 2])>,
    pub early: i32,
    /// Ticks until it may put its clock right again.
    pub settling: u32,
    /// How large its copy of the game is.
    pub copy_bytes: usize,
    pub copy: Vec<u8>,
    pub owes: Option<(u8, u32)>,
    /// Keep all that was decided, not only what is still wanted.
    pub remembers: bool,
}
impl Default for Player {
    fn default() -> Self {
        Self {
            seat: 0, code: [0; 5], token: [0; 24], epoch: 0, tick: 0, confirmed: 0, heard: 0, waiting: true, started: false,
            seats: [Presence::Open; 2], running: false, refused: None, seed: 0, from: 0, sent: Vec::new(), decided: Vec::new(), early: 0, settling: 0,
            copy_bytes: 12_000, copy: Vec::new(), owes: None, remembers: false,
        }
    }
}
impl Player {
    fn begin(&mut self, tick: u32) {
        self.tick = tick + 6;
        self.confirmed = tick;
        self.heard = tick;
        self.from = tick;
        self.sent = (tick..tick + 6).map(|tick| (tick, Hands::default())).collect();
        self.decided.clear();
        self.waiting = false;
        self.started = true;
        self.owes = None;
    }
    /// The copy that somebody waits for, once it is due.
    pub fn owed(&mut self) -> Option<Vec<u8>> {
        let (epoch, tick) = self.owes?;
        if self.waiting || self.confirmed < tick {
            return None;
        }
        self.owes = None;
        let mut bytes = self.confirmed.to_be_bytes().to_vec();
        bytes.resize(self.copy_bytes.max(4), 7);
        Some(write_copy(epoch, &bytes))
    }
    pub fn hear(&mut self, said: Said) {
        match said {
            Said::Seat { code, token, seat } => {
                (self.code, self.token, self.seat) = (code, token, seat as usize);
            }
            Said::Room { running, seats } => (self.running, self.seats) = (running, seats),
            Said::Refused(why) => self.refused = Some(why),
            Said::Start { how, epoch, tick, seed } => {
                (self.epoch, self.seed) = (epoch, seed);
                self.waiting = true;
                self.copy.clear();
                if how != Start::Copy {
                    self.begin(tick);
                }
            }
            // A copy names the tick that comes next. The rest is only bulk.
            Said::Give { epoch, tick } => self.owes = Some((epoch, tick)),
            Said::Part { first, last, bytes } => {
                if first {
                    self.copy.clear();
                }
                self.copy.extend(bytes);
                if last && self.waiting {
                    let copy = std::mem::take(&mut self.copy);
                    assert_eq!(copy.len(), self.copy_bytes.max(4), "all of the copy arrives");
                    self.begin(u32::from_be_bytes(copy[..4].try_into().unwrap()));
                }
            }
        }
    }
    pub fn packet(&mut self, bytes: &[u8]) {
        let down = read_down(bytes).expect("the room writes what a browser can read");
        if self.waiting {
            return;
        }
        self.early = down.early;
        for (tick, seats) in down.ticks {
            if tick < self.confirmed || self.decided.iter().any(|d| d.0 == tick) {
                continue;
            }
            if seats[self.seat].how == SENT && !self.sent.iter().any(|s| s.0 == tick) {
                continue;
            }
            self.heard = self.heard.max(tick + 1);
            self.decided.push((tick, seats));
        }
        while self.decided.iter().any(|d| d.0 == self.confirmed) {
            self.confirmed += 1;
        }
        let confirmed = self.confirmed;
        if !self.remembers {
            self.decided.retain(|d| d.0 >= confirmed);
            self.sent.retain(|s| s.0 >= confirmed);
        }
    }
    /// One tick of its own clock: the packet that it sends.
    pub fn play(&mut self, hands: Hands) -> Option<Vec<u8>> {
        if self.waiting {
            return None;
        }
        // Far behind the room. Catch up in one go.
        let mut ticks = 1;
        self.settling = self.settling.saturating_sub(1);
        if self.early < 0 && self.settling == 0 {
            ticks += 2 - self.early;
            self.settling = 60;
        }
        for i in 0..ticks {
            if self.tick < self.confirmed + 40 {
                self.sent.push((self.tick, if i == 0 { hands.clone() } else { Hands::walk(hands.x, hands.z) }));
                self.tick += 1;
            }
        }
        let (tick, confirmed) = (self.tick, self.confirmed);
        let urgent = |s: &&(u32, Hands)| s.0 >= confirmed && (s.0 + 3 >= tick || !s.1.acts.is_empty());
        let inputs: Vec<_> = self.sent.iter().rev().filter(urgent).take(12).cloned().collect();
        Some(write_up(self.epoch, self.confirmed, self.heard, &inputs))
    }
    /// What counted for a seat in each tick, as the game would have played it.
    pub fn played(&self, seat: usize) -> Vec<(u32, Hands)> {
        let mut last = Hands::default();
        let mut all: Vec<_> = self.decided.iter().filter(|d| d.0 < self.confirmed).collect();
        all.sort_by_key(|d| d.0);
        all.iter().map(|(tick, seats)| {
            let decided = &seats[seat];
            let mut hands = match decided.how {
                SENT => self.sent.iter().find(|s| s.0 == *tick).unwrap().1.clone(),
                AGAIN => Hands::walk(last.x, last.z),
                STOPPED => Hands::default(),
                _ => decided.hands.clone(),
            };
            hands.acts = [&decided.more[..], &hands.acts].concat();
            last = hands.clone();
            (*tick, hands)
        }).collect()
    }
}
