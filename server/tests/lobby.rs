//! Rooms, codes, seats and timers.

mod support;
use rooms::wire::{act, up, Holding, Presence::*, Refusal, Start, Want};
use support::World;

fn holds(progress: u32) -> Option<Holding> {
    Some(Holding { seed: 5, progress, begun: true })
}

#[test]
fn a_friend_joins_by_code_in_any_case_and_takes_the_hosts_game() {
    let mut w = World::new();
    let host = w.hello(Want::Invite, |h| h.seed = 31);
    let code = w.player(host).code;
    assert!(code.iter().all(|c| b"BCDFGHJKLMNPQRSTVWXZ".contains(c)));
    assert_eq!(w.player(host).seats, [Here, Open]);
    assert_eq!((w.player(host).seed, w.ends[host].starts.clone()), (31, vec![Start::Fresh]));
    w.play(5);
    w.tell(host, up::BEGIN, &[]);
    assert!(!w.room().running, "nobody sets out alone");
    let guest = w.hello(Want::Join, |h| h.code = Some(code.map(|c| c.to_ascii_lowercase())));
    assert_eq!((w.player(guest).seat, w.player(guest).seed), (1, 31));
    assert_eq!(w.ends[guest].starts, [Start::Copy]);
    let joined = w.room().tick;
    assert!(!w.player(guest).started, "their own fighter only enters with the next tick");
    w.play(2);
    assert!(w.player(guest).started && w.player(guest).from > joined, "the copy arrived in one piece");
    assert_ne!(w.player(guest).token, w.player(host).token);
    assert_eq!(w.player(host).seats, [Here, Here]);
    w.play(5);
    assert_eq!(w.kinds(host, 1), [act::JOIN, act::BACK], "the rules hear that a second fighter is here");
    let third = w.join(host);
    assert_eq!(w.refusal(third), Some(Refusal::Full));
    let lost = w.hello(Want::Join, |h| h.code = Some(*b"ZZZZZ"));
    assert_eq!(w.refusal(lost), Some(Refusal::Unknown));
    let old = w.hello(Want::Invite, |h| h.protocol += 1);
    assert_eq!(w.refusal(old), Some(Refusal::Version));
}

#[test]
fn two_editions_of_the_rules_dont_mix() {
    let mut w = World::new();
    let host = w.invite();
    let code = w.player(host).code;
    let other = w.hello(Want::Join, |h| (h.code, h.edition) = (Some(code), 2));
    assert_eq!(w.refusal(other), Some(Refusal::Version));
    let stranger = w.hello(Want::Find, |h| h.edition = 2);
    assert_ne!(w.player(stranger).code, code);
    let mut w = World::new();
    let (host, guest) = w.running();
    let (code, token) = (w.player(guest).code, w.player(guest).token);
    w.drop(guest);
    let newer = w.hello(Want::Return, |h| (h.code, h.token, h.edition) = (Some(code), Some(token), 2));
    assert_eq!(w.refusal(newer), Some(Refusal::Version), "not while the partner plays by the old one");
    w.drop(host);
    let (code, token) = (w.player(host).code, w.player(host).token);
    let newer = w.hello(Want::Return, |h| (h.code, h.token, h.edition, h.holds) = (Some(code), Some(token), 2, holds(9)));
    assert_eq!(w.refusal(newer), None, "alone, the newest page decides");
}

#[test]
fn either_player_sets_out_for_both() {
    let mut w = World::new();
    let (host, guest) = w.pair();
    w.play(5);
    w.tell(guest, up::BEGIN, &[]);
    w.tell(host, up::BEGIN, &[]);
    w.play(5);
    assert!(w.player(host).running && w.player(guest).running);
    for line in [host, guest] {
        assert_eq!(w.kinds(line, 0).iter().filter(|&&k| k == act::BEGIN).count(), 1);
    }
    assert_eq!([w.ends[host].starts.len(), w.ends[guest].starts.len()], [1, 1], "nobody needs another copy for that");
}

#[test]
fn find_a_game_pairs_strangers_and_leaves_private_rooms_alone() {
    let mut w = World::new();
    let friend = w.invite();
    let (first, second) = (w.hello(Want::Find, |_| {}), w.hello(Want::Find, |_| {}));
    assert_ne!(w.player(first).code, w.player(friend).code);
    assert_eq!(w.player(second).code, w.player(first).code);
    let third = w.hello(Want::Find, |_| {});
    assert_ne!(w.player(third).code, w.player(first).code);
    // Nobody is sent to wait beside an empty chair.
    w.drop(third);
    let fourth = w.hello(Want::Find, |_| {});
    assert_ne!(w.player(fourth).code, w.player(third).code);
}

#[test]
fn a_dropped_player_is_safe_and_takes_up_the_same_place() {
    let mut w = World::new();
    let (host, guest) = w.running();
    w.drop(guest);
    w.play(5);
    assert_eq!(w.player(host).seats, [Here, Away]);
    assert_eq!(w.acts(host, 1).last().unwrap().1, [act::AWAY, 0]);
    w.play(55 * 60);
    let back = w.come_back(guest, holds(100));
    assert_eq!(w.player(back).seat, 1);
    assert_eq!(w.ends[back].starts, [Start::Copy], "the partner played on, so theirs is the better game");
    w.play(5);
    assert_eq!(w.kinds(host, 1).last(), Some(&act::BACK));
    assert_eq!(w.player(host).seats, [Here, Here]);
    assert_eq!(w.ends[host].starts.len(), 1, "nothing changed for the partner");
}

#[test]
fn a_line_that_has_gone_silent_counts_as_dropped() {
    let mut w = World::new();
    let (host, guest) = w.running();
    w.pass(16, &[host]);
    assert!(w.ends[guest].closed && !w.ends[host].closed);
    assert_eq!(w.player(host).seats, [Here, Away]);
}

#[test]
fn nobody_waits_in_the_clearing_for_someone_who_isnt_coming_back() {
    let mut w = World::new();
    let (host, guest) = w.pair();
    w.play(5);
    w.drop(host);
    w.pass(59, &[guest]);
    assert_eq!(w.player(guest).seat, 1);
    w.pass(2, &[guest]);
    assert_eq!(w.player(guest).seat, 0, "whoever stays becomes the host");
    assert_eq!(w.player(guest).seats, [Here, Open]);
    assert_eq!(w.ends[guest].starts, [Start::Copy, Start::Fresh], "in a clearing of their own");
    let next = w.join(guest);
    assert_eq!(w.player(next).seat, 1);
    let late = w.come_back(host, None);
    assert_eq!(w.refusal(late), Some(Refusal::Unknown));
}

#[test]
fn the_newest_tab_takes_the_seat() {
    let mut w = World::new();
    let (host, guest) = w.running();
    let again = w.come_back(guest, holds(9));
    assert!(w.ends[guest].closed);
    w.drop(guest);
    assert_eq!(w.player(host).seats, [Here, Here]);
    let before = w.ends[guest].packets;
    w.play(5);
    // One tick passes before the copy is there.
    assert_eq!((w.ends[again].packets, w.ends[guest].packets), (4, before));
    let code = w.player(host).code;
    let thief = w.hello(Want::Return, |h| (h.code, h.token) = (Some(code), Some([7; 24])));
    assert_eq!(w.refusal(thief), Some(Refusal::Unknown));
}

#[test]
fn an_empty_room_stands_still_and_is_forgotten_after_ten_minutes() {
    let mut w = World::new();
    let (host, guest) = w.running();
    w.drop(host);
    w.drop(guest);
    let stopped = w.room().tick;
    w.play(30);
    assert_eq!(w.room().tick, stopped);
    w.pass(598, &[]);
    assert_eq!(w.lobby.rooms().count(), 1);
    w.pass(3, &[]);
    assert_eq!(w.lobby.rooms().count(), 0);
    let nothing = w.come_back(host, None);
    assert_eq!(w.refusal(nothing), Some(Refusal::Unknown), "nobody holds that game any more");
    let back = w.come_back(host, holds(500));
    assert_eq!(w.player(back).code, w.player(host).code, "the browser brought the room back");
    assert_eq!(w.ends[back].starts, [Start::Yours]);
    assert_eq!(w.player(back).seats, [Here, Away]);
    assert!(w.player(back).running);
    w.play(5);
    assert_eq!(w.kinds(back, 0), [act::BACK]);
    assert_eq!(w.kinds(back, 1), [act::AWAY]);
    let partner = w.come_back(guest, holds(400));
    assert_eq!(w.ends[partner].starts, [Start::Copy]);
    w.play(5);
    assert_eq!(w.kinds(back, 1), [act::AWAY, act::BACK]);
}

#[test]
fn rooms_survive_a_restart_of_the_server() {
    let mut w = World::new();
    let (host, guest) = w.running();
    w.restart();
    let guest = w.come_back(guest, holds(700));
    assert_eq!((w.player(guest).seat, w.ends[guest].starts.clone()), (1, vec![Start::Yours]));
    w.play(3);
    let back = w.come_back(host, holds(650));
    assert_eq!((w.player(back).seat, w.ends[back].starts.clone()), (0, vec![Start::Copy]));
    w.play(5);
    assert_eq!(w.player(back).seats, [Here, Here]);
    let stranger = w.join(back);
    assert_eq!(w.refusal(stranger), Some(Refusal::Full));
}

#[test]
fn whoever_comes_back_further_along_brings_the_better_game() {
    let mut w = World::new();
    let (host, guest) = w.running();
    w.restart();
    // The guest only had an old checkpoint. The host closed the page later.
    let guest = w.come_back(guest, holds(100));
    w.play(30);
    let back = w.come_back(host, holds(5000));
    assert_eq!(w.ends[back].starts, [Start::Yours]);
    assert_eq!(w.ends[guest].starts, [Start::Yours, Start::Copy]);
    w.play(5);
    assert!(!w.player(guest).waiting);
    assert_eq!(w.room().progress() / 10, 500);
    assert_eq!(w.acts(back, 1).len(), w.acts(guest, 1).len());
    // Another run is not further along, however long it took.
    let mut w = World::new();
    let (_, guest) = w.running();
    let other = w.come_back(guest, Some(Holding { seed: 77, progress: 90_000, begun: true }));
    assert_eq!(w.ends[other].starts, [Start::Copy]);
}

#[test]
fn a_reload_together_goes_on_from_the_better_of_the_two() {
    let mut w = World::new();
    let (host, guest) = w.running();
    w.play(600);
    w.drop(host);
    w.drop(guest);
    let host = w.come_back(host, holds(450));
    let guest = w.come_back(guest, holds(590));
    assert_eq!(w.ends[host].starts, [Start::Yours, Start::Copy]);
    assert_eq!(w.ends[guest].starts, [Start::Yours]);
    w.play(20);
    assert_eq!(w.player(host).seats, [Here, Here]);
    assert_eq!(w.kinds(host, 0).last(), Some(&act::BACK));
}

#[test]
fn whoever_waits_for_a_copy_from_someone_who_leaves_goes_on_alone() {
    let mut w = World::new();
    let (host, guest) = w.running();
    w.drop(guest);
    w.ends[host].lag = 4;
    let back = w.come_back(guest, holds(9));
    assert!(w.player(back).waiting);
    w.drop(host);
    assert!(!w.player(back).waiting);
    assert_eq!(w.ends[back].starts, [Start::Copy, Start::Yours]);
    w.play(5);
    assert_eq!(w.kinds(back, 0), [act::AWAY]);
    assert_eq!(w.kinds(back, 1).last(), Some(&act::BACK));
}

#[test]
fn leaving_gives_up_the_seat_and_the_last_to_leave_ends_the_room() {
    let mut w = World::new();
    let (host, guest) = w.running();
    w.tell(guest, up::LEAVE, &[]);
    assert!(w.ends[guest].closed);
    w.play(5);
    assert_eq!(w.player(host).seats, [Here, Gone]);
    assert_eq!(w.acts(host, 1).last().unwrap().1, [act::AWAY, 1], "their fighter is gone at once");
    let back = w.come_back(guest, holds(9));
    assert_eq!(w.refusal(back), Some(Refusal::Unknown));
    let stranger = w.join(host);
    assert_eq!(w.refusal(stranger), Some(Refusal::Full), "no strangers mid-fight");
    w.tell(host, up::LEAVE, &[]);
    assert_eq!((w.lobby.rooms().count(), w.lobby.players()), (0, 0));
}

#[test]
fn a_full_server_says_so_and_keeps_what_it_has() {
    let mut w = World::new();
    let hosts: Vec<_> = (0..4).map(|_| w.invite()).collect();
    let fifth = w.invite();
    assert_eq!(w.refusal(fifth), Some(Refusal::Busy));
    assert!(hosts.iter().all(|&h| !w.ends[h].closed));
    w.tell(hosts[0], up::LEAVE, &[]);
    let next = w.invite();
    assert_eq!(w.refusal(next), None, "a room that ends makes place for another");
}

#[test]
fn the_rules_decide_when_another_run_may_begin() {
    let mut w = World::new();
    let (host, guest) = w.running();
    w.tell(guest, up::AGAIN, &[]);
    w.play(5);
    let (tick, asked) = w.acts(host, 1).last().unwrap().clone();
    assert_eq!(asked[0], act::AGAIN);
    assert_eq!(w.acts(guest, 1).last(), Some(&(tick, asked)), "both start over from the same seed");
}

#[test]
fn nonsense_is_ignored() {
    let mut w = World::new();
    let (host, guest) = w.running();
    let before = w.acts(guest, 0).len();
    for kind in 0..=255 {
        if ![up::LEAVE, up::LOST, up::AGAIN, up::COPY].contains(&kind) {
            w.tell(host, kind, &[9; 9]);
            w.tell(host, kind, &[]);
        }
    }
    for bytes in [&[][..], &[1, 2, 3], &[255; 40], &[0; 1100]] {
        w.packet(host, bytes);
        w.packet(99, bytes);
    }
    w.play(5);
    assert_eq!(w.acts(guest, 0).len(), before);
    assert_eq!(w.player(guest).seats, [Here, Here]);
}
