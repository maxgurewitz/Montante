//! What counts in each tick, over good lines and bad ones.

mod support;
use rooms::pretend::{write_up, Hands, VIEW};
use rooms::wire::{act, up, Start, PACKET_BYTES};
use support::World;

fn strike(heading: f32) -> Hands {
    Hands::press(&[&[act::STRIKE][..], &heading.to_be_bytes()].concat())
}
/// A thumb that never rests, and a camera that is sent now and then.
fn busy(line: usize, tick: u32) -> Hands {
    let turn = (tick / 4) as f32 * 0.3 + line as f32;
    let mut hands = Hands::walk(turn.cos() * 0.9, turn.sin() * 0.9);
    if (tick + line as u32 * 3) % 11 == 0 {
        hands.acts.push([&[act::STRIKE][..], &(tick as f32).to_be_bytes()].concat());
    }
    if tick % 6 == 0 {
        hands.view = Some(VIEW);
    }
    hands
}

#[test]
fn both_browsers_hear_the_same_game_whatever_the_lines_lose() {
    for (lag, loss) in [(0, 0), (3, 0), (4, 5), (9, 8), (2, 3)] {
        let mut w = World::new();
        let (host, guest) = w.running();
        w.ends[host].lag = lag;
        w.ends[guest].lag = lag / 2;
        (w.ends[host].loss, w.ends[guest].loss) = (loss, loss);
        w.play_with(1200, busy);
        let (a, b) = (w.player(host), w.player(guest));
        assert!(a.confirmed.min(b.confirmed) > 1100, "lag {lag}, loss {loss}: {} and {}", a.confirmed, b.confirmed);
        assert_eq!([w.ends[host].starts.len(), w.ends[guest].starts.len()], [1, 1], "nobody lost their way");
        for seat in 0..2 {
            let from = a.from.max(b.from);
            let until = a.confirmed.min(b.confirmed);
            let part = |p: &rooms::pretend::Player| p.played(seat).into_iter().filter(|t| t.0 >= from && t.0 < until).collect::<Vec<_>>();
            assert_eq!(part(a), part(b), "lag {lag}, loss {loss}, seat {seat}");
        }
        // Every strike has its own heading, so none can count twice.
        for (line, seat) in [(host, 0), (guest, 1)] {
            let mut struck: Vec<_> = w.acts(host, seat).into_iter().map(|(_, act)| act).filter(|a| a[0] == act::STRIKE).collect();
            let count = struck.len();
            struck.sort();
            struck.dedup();
            assert_eq!(struck.len(), count, "a strike counted twice");
            let pressed = w.player(line).sent.iter().filter(|s| !s.1.acts.is_empty() && s.0 < 1100).count();
            assert!(count * 100 >= pressed * if loss == 0 { 100 } else { 90 }, "lag {lag}, loss {loss}: {count} of {pressed}");
        }
    }
}

#[test]
fn a_copy_over_a_slow_line_is_enough_to_catch_up_with() {
    // Up to a third of a second each way, and on lines that lose some.
    for (lag, loss) in [(3, 0), (6, 0), (12, 0), (18, 0), (6, 10), (12, 10)] {
        let mut w = World::new();
        let (host, guest) = w.running();
        w.ends[host].lag = lag;
        w.play_with(60, busy);
        w.drop(guest);
        w.play_with(120, busy);
        let back = w.come_back(guest, None);
        (w.ends[back].lag, w.ends[back].loss) = (lag, loss);
        while w.player(back).waiting || !w.player(back).started {
            w.play_with(1, busy);
        }
        // Its first packet goes up, and what it missed on four trips comes down,
        // ten ticks at a time.
        let trips = 2 * lag + 6 + 4 * lag / 10 + if loss > 0 { 6 * lag } else { 0 };
        w.play_with(trips, busy);
        let behind = w.room().tick - w.player(back).confirmed;
        assert!(behind as usize <= lag + 3 + if loss > 0 { 3 * lag } else { 0 }, "lag {lag}, loss {loss}: {behind} ticks behind");
        w.play_with(600, busy);
        assert_eq!(w.ends[back].starts.len(), 1, "lag {lag}, loss {loss}: one copy is enough");
    }
}

#[test]
fn a_silent_player_walks_on_for_half_a_second_and_is_safe_after_three() {
    let mut w = World::new();
    let (host, guest) = w.running();
    w.play_with(20, |_, _| Hands::walk(0.5, 0.0));
    let silent = w.room().tick;
    w.ends[guest].closed = true;
    w.play(240);
    let seen = w.player(host).played(1);
    let after = |ticks: u32| &seen.iter().find(|t| t.0 == silent + ticks).unwrap().1;
    // A few ticks were on their way already.
    assert_eq!((after(20).x, after(28).x, after(30).x), (0.5, 0.5, 0.0));
    let gone: Vec<_> = w.acts(host, 1).into_iter().filter(|a| a.0 >= silent).collect();
    assert_eq!(gone.len(), 1);
    assert_eq!(gone[0].1, [act::AWAY, 0]);
    assert_eq!(gone[0].0 - silent, 179, "three seconds after the last packet");
    assert!(w.player(host).played(0).iter().all(|t| t.1.x.abs() <= 0.5));
}

#[test]
fn a_late_swing_still_counts_and_a_late_step_does_not() {
    let mut w = World::new();
    let (host, guest) = w.running();
    let epoch = w.player(host).epoch;
    // The host's own clock stands still. Its packets are made by hand.
    w.ends[host].closed = true;
    w.play(28);
    let now = w.room().tick;
    let mut late = strike(1.0);
    late.x = 1.0;
    let take = Hands::press(&[act::TAKE, 3]);
    let send = |w: &mut World, inputs: &[(u32, Hands)]| {
        let confirmed = w.room().seats[0].confirmed;
        let packet = write_up(epoch, confirmed, confirmed, inputs);
        w.packet(host, &packet);
        w.packet(host, &packet);
    };
    send(&mut w, &[(now - 10, late.clone()), (now - 17, strike(2.0)), (now - 18, take.clone())]);
    w.play(3);
    send(&mut w, &[(now - 10, late)]);
    w.play(3);
    let counted: Vec<_> = w.acts(guest, 0).into_iter().filter(|a| a.0 >= now - 20).collect();
    assert_eq!(counted, [(now, strike(1.0).acts[0].clone()), (now, take.acts[0].clone())], "once, on the next tick, and the older swing not at all");
    assert!(w.player(guest).played(0).iter().all(|t| t.1.x == 0.0));
}

#[test]
fn whoever_is_ahead_plays_their_own_inputs_and_nobody_can_run_away() {
    let mut w = World::new();
    let (host, guest) = w.running();
    let (epoch, tick) = (w.player(host).epoch, w.room().tick);
    w.ends[host].closed = true;
    w.packet(host, &write_up(epoch, tick, tick, &[(tick + 119, strike(1.0)), (tick + 200, strike(2.0))]));
    for _ in 0..21 {
        w.play(10);
        let now = w.room().tick;
        w.packet(host, &write_up(epoch, now, now, &[]));
    }
    let counted: Vec<_> = w.acts(guest, 0).into_iter().filter(|a| a.1[0] == act::STRIKE).collect();
    assert_eq!(counted, [(tick + 119, strike(1.0).acts[0].clone())]);
}

#[test]
fn only_the_room_says_who_is_on_the_line_and_nonsense_is_ignored() {
    let mut w = World::new();
    let (host, guest) = w.running();
    let epoch = w.player(host).epoch;
    w.ends[host].closed = true;
    let far = Hands::walk(40.0, 0.0);
    let nowhere = Hands::walk(0.0, f32::NAN);
    let blind = Hands { view: Some([0.0; 9]), ..Hands::default() };
    let mut bad = vec![far, nowhere, blind, strike(1e9), Hands { acts: vec![vec![act::LEAP]; 13], ..Hands::default() }];
    for kind in [act::BEGIN, act::BACK, act::JOIN, 14, 255] {
        bad.push(Hands::press(&[kind]));
    }
    bad.push(Hands::press(&[act::AWAY, 0]));
    bad.push(Hands::press(&[act::AGAIN, 0, 0, 0, 1]));
    for hands in bad {
        let (tick, confirmed) = (w.room().tick, w.room().seats[0].confirmed);
        let packet = write_up(epoch, confirmed, confirmed, &[(tick + 1, hands.clone()), (tick, strike(0.5))]);
        w.packet(host, &packet);
        let before = w.acts(guest, 0).len();
        w.play(3);
        assert_eq!(w.acts(guest, 0).len(), before, "{hands:?} spoils its packet");
    }
    let (tick, confirmed) = (w.room().tick, w.room().seats[0].confirmed);
    let packet = write_up(epoch, confirmed, confirmed, &[(tick, strike(0.5))]);
    w.packet(host, &packet[..packet.len() - 1]);
    w.packet(host, &write_up(epoch.wrapping_add(1), confirmed, confirmed, &[(tick, strike(0.6))]));
    w.packet(host, &packet);
    w.play(2);
    assert_eq!(w.acts(guest, 0).last().unwrap().1, strike(0.5).acts[0]);
}

#[test]
fn a_browser_that_misses_too_much_takes_its_partners_game() {
    let mut w = World::new();
    let (host, guest) = w.running();
    // For a second and a half nothing reaches the guest.
    w.ends[guest].lag = 90;
    w.play_with(100, busy);
    w.ends[guest].lag = 0;
    w.play_with(120, busy);
    assert_eq!(w.ends[guest].starts, [Start::Copy, Start::Copy]);
    assert_eq!(w.ends[host].starts, [Start::Fresh]);
    let (a, b) = (w.player(host), w.player(guest));
    assert!(b.early >= 0 && !b.waiting, "{} and {}, early by {} and {}", a.tick, b.tick, a.early, b.early);
    for seat in 0..2 {
        let recent = |p: &rooms::pretend::Player| p.played(seat).into_iter().filter(|t| t.0 >= b.from && t.0 < a.confirmed.min(b.confirmed)).collect::<Vec<_>>();
        assert!(recent(a).len() > 50);
        assert_eq!(recent(a), recent(b));
    }
}

#[test]
fn two_browsers_that_disagree_go_on_from_the_hosts_game() {
    let mut w = World::new();
    let (host, guest) = w.running();
    w.play(120);
    w.report(host, 60, 0xabcd, 50);
    w.report(guest, 60, 0xabcd, 50);
    w.play(60);
    assert_eq!((w.room().strays, w.ends[guest].starts.len()), (0, 1));
    w.report(guest, 120, 0x1234, 110);
    w.report(host, 120, 0xabcd, 110);
    w.play(5);
    assert_eq!(w.room().strays, 1);
    assert_eq!((w.ends[host].starts.len(), w.ends[guest].starts.clone()), (1, vec![Start::Copy, Start::Copy]));
    assert!(!w.player(guest).waiting);
    // What it said before it took the copy is no news.
    w.report(guest, 180, 0x9999, 170);
    w.report(host, 180, 0xabcd, 170);
    assert_eq!(w.room().strays, 1);
}

#[test]
fn a_browser_may_ask_for_a_copy_itself() {
    let mut w = World::new();
    let (host, guest) = w.running();
    w.tell(host, up::LOST, &[]);
    w.play(5);
    assert_eq!(w.ends[host].starts, [Start::Fresh, Start::Copy], "from the guest, if the guest is fine");
    assert!(!w.player(host).waiting);
    w.drop(guest);
    w.tell(host, up::LOST, &[]);
    assert_eq!(w.ends[host].starts.last(), Some(&Start::Yours));
}

#[test]
fn a_packet_always_fits_and_a_room_stays_small() {
    let mut w = World::new();
    let (host, guest) = w.running();
    w.ends[host].lag = 25;
    w.ends[host].loss = 4;
    let every_press = |_: usize, tick: u32| {
        let hold = [&[act::HOLD][..], &[0; 12]].concat();
        Hands { x: 0.1, z: (tick % 7) as f32 / 10.0, acts: vec![hold; 12], view: Some(VIEW) }
    };
    let mut most = 0;
    for _ in 0..20 {
        w.play_with(15, every_press);
        most = most.max(w.room().held_bytes());
    }
    // The browsers' own reader would have refused anything longer or cut off.
    assert!(w.player(guest).confirmed + 40 > w.room().tick);
    assert!(PACKET_BYTES <= 1100 && most < 60_000, "{most} bytes with everything pressed at once");
    let mut w = World::new();
    w.running();
    w.play_with(600, busy);
    assert!(w.room().held_bytes() < 4000, "{} bytes in an ordinary fight", w.room().held_bytes());
}
