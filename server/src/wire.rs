//! What a browser and its room say to each other, byte by byte.
//!
//! `src/wire.ts` is the browser's half and describes every field. Both are
//! tested against `tests/wire-examples.json`. This half looks inside an input
//! no further than it has to: to measure it, to refuse nonsense, and to find
//! what was pressed.

pub const PROTOCOL: u8 = 3;
/// A packet has to fit through any network in one piece.
pub const PACKET_BYTES: usize = 1100;
pub const PACKET_TICKS: usize = 12;

pub struct Reader<'a> {
    rest: &'a [u8],
}
impl<'a> Reader<'a> {
    pub fn new(rest: &'a [u8]) -> Self {
        Self { rest }
    }
    pub fn take(&mut self, n: usize) -> Option<&'a [u8]> {
        if n > self.rest.len() {
            return None;
        }
        let (taken, rest) = self.rest.split_at(n);
        self.rest = rest;
        Some(taken)
    }
    fn array<const N: usize>(&mut self) -> Option<[u8; N]> {
        self.take(N)?.try_into().ok()
    }
    pub fn u8(&mut self) -> Option<u8> {
        self.take(1).map(|b| b[0])
    }
    pub fn u32(&mut self) -> Option<u32> {
        self.array().map(u32::from_be_bytes)
    }
    fn f32(&mut self) -> Option<f32> {
        self.array().map(f32::from_be_bytes)
    }
    pub fn rest(&self) -> &'a [u8] {
        self.rest
    }
}

// ---- What was pressed
pub mod act {
    pub const STRIKE: u8 = 0;
    pub const AIM: u8 = 1;
    pub const LEAP: u8 = 2;
    pub const WHIRL: u8 = 3;
    pub const SUSTAIN: u8 = 4;
    pub const PRESS: u8 = 5;
    pub const HOLD: u8 = 6;
    pub const LIFT: u8 = 7;
    pub const TAKE: u8 = 8;
    // Only the room says these.
    pub const BEGIN: u8 = 9;
    pub const AWAY: u8 = 10;
    pub const BACK: u8 = 11;
    pub const JOIN: u8 = 12;
    pub const AGAIN: u8 = 13;
}
pub const MOST_ACTS: usize = 12;

/// One press, with its kind in the first byte.
fn act<'a>(from: &mut Reader<'a>) -> Option<&'a [u8]> {
    let whole = from.rest();
    // A press without a direction has none, written as "not a number".
    let bearing = |n: f32| n.is_nan() || n.abs() <= 1e4;
    let sane = match from.u8()? {
        act::STRIKE => bearing(from.f32()?),
        act::AIM => from.f32()?.abs() <= 1e4,
        act::WHIRL => from.f32()?.abs() <= 1.0,
        // A thumb may slide well past the edge of the stick.
        act::HOLD => from.f32()?.abs() <= 1e4 && from.f32()?.abs() <= 1e4 && bearing(from.f32()?),
        act::LIFT | act::TAKE => from.u8().is_some(),
        act::LEAP | act::SUSTAIN | act::PRESS => true,
        _ => false,
    };
    sane.then(|| &whole[..whole.len() - from.rest().len()])
}

/// One tick of one player's hands, as it was sent.
#[derive(Clone, Copy)]
pub struct Input<'a> {
    pub bytes: &'a [u8],
    acts: &'a [u8],
}
impl<'a> Input<'a> {
    /// Nothing if it makes no sense. A stranger's browser may send anything.
    pub fn read(from: &mut Reader<'a>) -> Option<Self> {
        let whole = from.rest();
        let within = |limit: f32, n: f32| n.abs() <= limit;
        let flags = from.u8()?;
        let mut sane = flags < 16 && within(1.001, from.f32()?) && within(1.001, from.f32()?);
        if flags & 2 != 0 {
            sane &= within(100.0, from.f32()?);
        }
        if flags & 4 != 0 {
            let mut n = [0.0; 9];
            for value in &mut n {
                *value = from.f32()?;
            }
            let [ex, ey, ez, lx, ly, lz, fov, aspect, yaw] = n;
            sane &= n.iter().all(|&n| within(1e6, n)) && within(100.0, yaw);
            sane &= fov > 5.0 && fov < 150.0 && aspect > 0.1 && aspect < 10.0;
            sane &= (ex - lx).abs() + (ey - ly).abs() + (ez - lz).abs() > 0.02;
        }
        let mut acts: &[u8] = &[];
        if flags & 8 != 0 {
            let count = from.u8()? as usize;
            sane &= count > 0 && count <= MOST_ACTS;
            let from_here = from.rest();
            for _ in 0..count.min(MOST_ACTS) {
                act(from)?;
            }
            acts = &from_here[..from_here.len() - from.rest().len()];
        }
        sane.then(|| Self { bytes: &whole[..whole.len() - from.rest().len()], acts })
    }
    pub fn acts(&self) -> impl Iterator<Item = &'a [u8]> {
        let mut from = Reader::new(self.acts);
        std::iter::from_fn(move || act(&mut from))
    }
}

// ---- What a browser sends sixty times a second
pub struct Up<'a> {
    pub epoch: u8,
    pub confirmed: u32,
    pub heard: u32,
    pub newest: u32,
    pub inputs: [Option<(u32, Input<'a>)>; PACKET_TICKS],
    /// One of the inputs made no sense. Those before it count.
    pub odd: bool,
}
impl<'a> Up<'a> {
    pub fn read(bytes: &'a [u8]) -> Option<Self> {
        let mut from = Reader::new(bytes);
        let (epoch, confirmed) = (from.u8()?, from.u32()?);
        let heard = confirmed.checked_add(from.u8()? as u32)?;
        let (newest, count) = (from.u32()?, from.u8()? as usize);
        let (mut inputs, mut odd) = ([None; PACKET_TICKS], false);
        for slot in inputs.get_mut(..count)? {
            let tick = newest.checked_sub(from.u8()? as u32)?;
            *slot = Input::read(&mut from).map(|input| (tick, input));
            odd = slot.is_none();
            if odd {
                break;
            }
        }
        Some(Self { epoch, confirmed, heard, newest, inputs, odd })
    }
}

/// How one seat's input was decided. With `MORE`, the room's own acts and
/// those that came late follow.
pub const SENT: u8 = 0;
pub const AGAIN: u8 = 1;
pub const STOPPED: u8 = 2;
pub const INPUT: u8 = 3;
pub const MORE: u8 = 4;

// ---- The reliable channel
pub type Code = [u8; 5];
pub const TOKEN_BYTES: usize = 24;
pub type Token = [u8; TOKEN_BYTES];

pub mod up {
    pub const HELLO: u8 = 0;
    pub const BEGIN: u8 = 1;
    pub const AGAIN: u8 = 2;
    pub const LEAVE: u8 = 3;
    pub const LOST: u8 = 4;
    pub const COPY: u8 = 5;
    pub const REPORT: u8 = 6;
}
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Want {
    Invite,
    Find,
    Join,
    Return,
}
/// The best game that a returning browser can go on from without help.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub struct Holding {
    pub seed: u32,
    pub progress: u32,
    pub begun: bool,
}
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub struct Hello {
    pub protocol: u8,
    pub edition: u32,
    pub want: Want,
    pub seed: u32,
    pub code: Option<Code>,
    pub token: Option<Token>,
    pub holds: Option<Holding>,
}
impl Hello {
    pub fn read(bytes: &[u8]) -> Option<Self> {
        let mut from = Reader::new(bytes);
        let (protocol, edition) = (from.u8()?, from.u32()?);
        let want = match from.u8()? {
            0 => Want::Invite,
            1 => Want::Find,
            2 => Want::Join,
            3 => Want::Return,
            _ => return None,
        };
        let (seed, has) = (from.u32()?, from.u8()?);
        let code = if has & 1 != 0 { Some(from.array::<5>()?.map(|c| c.to_ascii_uppercase())) } else { None };
        let token = if has & 2 != 0 { Some(from.array()?) } else { None };
        let holds = if has & 4 != 0 { Some(Holding { seed: from.u32()?, progress: from.u32()?, begun: from.u8()? == 1 }) } else { None };
        Some(Self { protocol, edition, want, seed, code, token, holds })
    }
}
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub struct Report {
    pub tick: u32,
    pub hash: u32,
    pub seed: u32,
    pub progress: u32,
}
impl Report {
    pub fn read(bytes: &[u8]) -> Option<Self> {
        let mut from = Reader::new(bytes);
        Some(Self { tick: from.u32()?, hash: from.u32()?, seed: from.u32()?, progress: from.u32()? })
    }
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Presence {
    Open,
    Here,
    Away,
    Gone,
}
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Refusal {
    Full,
    Unknown,
    Busy,
    Version,
}
/// Where a browser gets the game it starts from.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Start {
    Fresh,
    Yours,
    Copy,
}
/// What the room says over the reliable channel.
#[derive(Clone, Copy, Debug)]
pub enum Say<'a> {
    Seat { code: Code, token: Token, seat: u8 },
    Room { running: bool, seats: [Presence; 2] },
    Refused(Refusal),
    Start { how: Start, epoch: u8, tick: u32, seed: u32 },
    /// The game, once this tick can be played next.
    Give { epoch: u8, tick: u32 },
    Part { first: bool, last: bool, bytes: &'a [u8] },
}
impl Say<'_> {
    /// Framed by its length and its kind.
    pub fn write(&self) -> Vec<u8> {
        let mut pen = vec![0; 5];
        match *self {
            Say::Seat { code, token, seat } => {
                pen.extend(code);
                pen.extend(token);
                pen.push(seat);
            }
            Say::Room { running, seats } => {
                pen[4] = 1;
                pen.extend([running as u8, seats[0] as u8, seats[1] as u8]);
            }
            Say::Refused(why) => {
                pen[4] = 2;
                pen.push(why as u8);
            }
            Say::Start { how, epoch, tick, seed } => {
                pen[4] = 3;
                pen.extend([how as u8, epoch]);
                pen.extend(tick.to_be_bytes());
                pen.extend(seed.to_be_bytes());
            }
            Say::Give { epoch, tick } => {
                pen[4] = 4;
                pen.push(epoch);
                pen.extend(tick.to_be_bytes());
            }
            Say::Part { first, last, bytes } => {
                pen[4] = 5;
                pen.push(first as u8 | (last as u8) << 1);
                pen.extend(bytes);
            }
        }
        let length = (pen.len() - 5) as u32;
        pen[..4].copy_from_slice(&length.to_be_bytes());
        pen
    }
}
