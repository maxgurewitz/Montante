//! Pretend players, to see what a room costs. Start the server, then
//!
//!   montante-load <the server's process id> <rooms> [seconds] [port]
//!
//! Each pair walks, strikes, looks around and sends a copy of a game the size
//! of a real one, sixty times a second, as two browsers would.

use rooms::net::{caller_config, wait, Ear, Net, Word};
use rooms::pretend::{framed, read_said, write_hello, write_report, Hands, Player, Said, VIEW};
use rooms::room::{LineId, Out};
use rooms::wire::{act, up, Hello, Want, PROTOCOL};
use std::collections::HashMap;
use std::net::UdpSocket;
use std::time::{Duration, Instant};

struct Pretend {
    player: Player,
    /// Which pair it belongs to. The first of the two invites the other.
    pair: usize,
    guest: bool,
    line: LineId,
    ready: bool,
}
#[derive(Default)]
struct Crowd {
    all: Vec<Pretend>,
    by_line: HashMap<LineId, usize>,
    up: u64,
    down: u64,
    late: u64,
    decided: u64,
    lost: u64,
}
fn hello(want: Want, code: Option<[u8; 5]>) -> Vec<u8> {
    framed(up::HELLO, &write_hello(&Hello { protocol: PROTOCOL, edition: 1, want, seed: 7, code, token: None, holds: None }))
}
impl Ear for Crowd {
    fn hear(&mut self, line: LineId, word: Word, net: &mut Net) {
        let Some(&at) = self.by_line.get(&line) else { return };
        match word {
            Word::Ready => {
                self.all[at].ready = true;
                let host = &self.all[at - at % 2].player;
                if !self.all[at].guest {
                    net.say(line, hello(Want::Invite, None));
                } else if host.code != [0; 5] {
                    net.say(line, hello(Want::Join, Some(host.code)));
                }
            }
            Word::Packet(bytes) => {
                self.down += bytes.len() as u64;
                let p = &mut self.all[at].player;
                let before = p.confirmed;
                for (_, seats) in rooms::pretend::read_down(bytes).iter().flat_map(|d| &d.ticks).filter(|d| d.0 >= before) {
                    self.decided += 1;
                    self.late += (seats[p.seat].how == rooms::wire::AGAIN) as u64;
                }
                p.packet(bytes);
                if let Some(copy) = p.owed() {
                    net.say(line, copy);
                }
                if !p.waiting && p.confirmed / 60 != before / 60 {
                    let tick = p.confirmed / 60 * 60;
                    net.say(line, framed(up::REPORT, &write_report(tick - 1, tick, p.seed, tick)));
                }
            }
            Word::Message(kind, bytes) => {
                self.down += bytes.len() as u64;
                let said = read_said(kind, bytes).expect("a known message");
                let seated = matches!(said, Said::Seat { seat: 0, .. });
                assert!(!matches!(said, Said::Refused(_)), "the room refused: {said:?}");
                self.all[at].player.hear(said);
                if seated && self.all[at + 1].ready {
                    let (code, guest) = (self.all[at].player.code, at + 1);
                    net.say(self.all[guest].line, hello(Want::Join, Some(code)));
                }
                let p = &self.all[at];
                if !p.guest && !p.player.running && p.player.seats == [rooms::wire::Presence::Here; 2] {
                    net.say(line, framed(up::BEGIN, &[]));
                }
            }
            Word::Copy { .. } => {}
            Word::Gone => {
                self.lost += 1;
                self.all[at].player.waiting = true;
            }
        }
    }
}
impl Crowd {
    fn play(&mut self, tick: u32, net: &mut Net) {
        for p in &mut self.all {
            let phase = tick + p.pair as u32 * 7 + p.guest as u32 * 31;
            // About what two busy thumbs send.
            let turn = (phase / 3) as f32 * 0.13;
            let mut hands = Hands::walk(turn.cos() * 0.9, turn.sin() * 0.9);
            if phase % 40 == 0 {
                hands.acts = vec![[&[act::STRIKE][..], &turn.to_be_bytes()].concat()];
            }
            if phase % 6 == 0 {
                hands.view = Some(VIEW);
            }
            if let Some(packet) = p.player.play(hands) {
                self.up += packet.len() as u64;
                net.packet(p.line, &packet);
            }
        }
    }
}

/// The server's memory in kB, and the processor time it has used in seconds.
fn costs(pid: &str) -> (u64, f64) {
    let status = std::fs::read_to_string(format!("/proc/{pid}/status")).expect("the server's process id");
    let resident = status.lines().find_map(|l| l.strip_prefix("VmRSS:")).unwrap();
    let stat = std::fs::read_to_string(format!("/proc/{pid}/stat")).unwrap();
    let fields: Vec<_> = stat.rsplit(')').next().unwrap().split_whitespace().collect();
    let ticks: f64 = fields[11].parse::<f64>().unwrap() + fields[12].parse::<f64>().unwrap();
    (resident.trim().trim_end_matches(" kB").parse().unwrap(), ticks / 100.0)
}

fn main() {
    let args: Vec<String> = std::env::args().collect();
    let number = |i: usize, usual: usize| args.get(i).and_then(|n| n.parse().ok()).unwrap_or(usual);
    let (pid, rooms, seconds, port) = (args[1].clone(), number(2, 100), number(3, 20) as u64, number(4, 8787) as u16);
    let mut net = Net::caller(UdpSocket::bind("127.0.0.1:0").unwrap()).unwrap();
    let mut crowd = Crowd::default();
    let idle = costs(&pid);
    println!("empty server: {} kB", idle.0);
    let (config, began) = (caller_config(), Instant::now());
    let (mut due, mut tick, mut measured) = (began, 0u32, None);
    let step = Duration::from_nanos(1_000_000_000 / 60);
    loop {
        wait(net.socket(), due.saturating_duration_since(Instant::now()));
        net.receive(&mut crowd);
        let now = Instant::now();
        if now < due {
            continue;
        }
        due = if now - due > Duration::from_millis(100) { now } else { due + step };
        tick += 1;
        // A few new pairs at a time. The guest calls first, so that its line is
        // up by the time there is a code to join with.
        for _ in 0..4 {
            let pair = crowd.all.len() / 2;
            if pair < rooms && crowd.all.last().is_none_or(|p| p.ready || pair % 4 != 0) {
                for guest in [false, true] {
                    crowd.all.push(Pretend { player: Player::default(), pair, guest, line: 0, ready: false });
                }
                for at in [pair * 2 + 1, pair * 2] {
                    let line = net.call(([127, 0, 0, 1], port).into(), config.clone());
                    crowd.all[at].line = line;
                    crowd.by_line.insert(line, at);
                }
            }
        }
        crowd.play(tick, &mut net);
        net.tick(&mut crowd);
        let playing = crowd.all.iter().filter(|p| !p.player.waiting && p.player.running).count();
        if measured.is_none() && playing == rooms * 2 {
            (crowd.up, crowd.down, crowd.late, crowd.decided) = (0, 0, 0, 0);
            println!("{rooms} games after {:.1} s: {} kB", began.elapsed().as_secs_f64(), costs(&pid).0);
            measured = Some((now, costs(&pid)));
        }
        if let Some((from, before)) = measured {
            let took = from.elapsed().as_secs_f64();
            if took < seconds as f64 {
                continue;
            }
            let after = costs(&pid);
            let games = rooms as f64;
            println!("after {took:.0} s of play: {} kB, {:.1} kB for each game", after.0, (after.0 - idle.0) as f64 / games);
            println!("processor: {:.1}% of one core, {:.3}% for each game", (after.1 - before.1) / took * 100.0, (after.1 - before.1) / took * 100.0 / games);
            println!("for each player: {:.1} kB/s up, {:.1} kB/s down, before QUIC adds its own", crowd.up as f64 / took / games / 2000.0, crowd.down as f64 / took / games / 2000.0);
            println!("{:.2}% of inputs came too late, {} lines lost, {playing} of {} playing", crowd.late as f64 / crowd.decided.max(1) as f64 * 100.0, crowd.lost, rooms * 2);
            break;
        }
        if began.elapsed() > Duration::from_secs(90) {
            println!("only {playing} of {} are playing", rooms * 2);
            break;
        }
    }
}
