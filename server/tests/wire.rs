//! The same bytes on both sides. `tests/wire.test.mjs` checks the browser's
//! half against the same examples.

use rooms::pretend::{read_down, read_said, write_hello};
use rooms::wire::{Hello, Holding, Presence, Reader, Refusal, Report, Say, Start, Up, Want};
use serde_json::Value;

fn examples() -> Value {
    serde_json::from_str(include_str!("../../tests/wire-examples.json")).unwrap()
}
fn bytes(example: &Value) -> Vec<u8> {
    let hex = example["bytes"].as_str().unwrap();
    (0..hex.len()).step_by(2).map(|i| u8::from_str_radix(&hex[i..i + 2], 16).unwrap()).collect()
}
fn number(value: &Value) -> u32 {
    value.as_i64().unwrap() as u32
}

#[test]
fn packets_from_a_browser() {
    for example in examples()["up"].as_array().unwrap() {
        let (bytes, said) = (bytes(example), &example["says"]);
        let up = Up::read(&bytes).expect("a sound packet");
        assert_eq!((up.epoch as u32, up.confirmed, up.heard), (number(&said["epoch"]), number(&said["confirmed"]), number(&said["heard"])));
        let inputs: Vec<_> = up.inputs.iter().flatten().collect();
        let sent = said["inputs"].as_array().unwrap();
        assert_eq!(inputs.len(), sent.len());
        for ((tick, input), sent) in inputs.iter().zip(sent) {
            assert_eq!(*tick, number(&sent["tick"]));
            assert_eq!(input.acts().count(), sent["input"]["acts"].as_array().unwrap().len());
        }
        // One byte short, and something is missing.
        assert!(Up::read(&bytes[..bytes.len() - 1]).is_none_or(|up| up.odd));
        assert!(!up.odd);
    }
    for example in examples()["unsound"].as_array().unwrap() {
        assert!(Up::read(&bytes(example)).is_none_or(|up| up.odd && up.inputs[0].is_none()), "{}", example["why"]);
    }
}

#[test]
fn packets_to_a_browser() {
    for example in examples()["down"].as_array().unwrap() {
        let (bytes, said) = (bytes(example), &example["says"]);
        let down = read_down(&bytes).expect("a sound packet");
        assert_eq!((down.newest, down.early as i64), (number(&said["newest"]), said["early"].as_i64().unwrap()));
        for ((tick, seats), says) in down.ticks.iter().zip(said["ticks"].as_array().unwrap()) {
            assert_eq!(*tick, number(&says["tick"]));
            for (seat, says) in seats.iter().zip(says["seats"].as_array().unwrap()) {
                assert_eq!(["sent", "again", "stopped", "input"][seat.how as usize], says["how"].as_str().unwrap());
                assert_eq!(seat.more.len(), says["more"].as_array().map_or(0, |m| m.len()));
            }
        }
    }
}

#[test]
fn messages_from_a_browser() {
    let wants = |want: &str| match want {
        "invite" => Want::Invite,
        "find" => Want::Find,
        "join" => Want::Join,
        _ => Want::Return,
    };
    let kinds = ["hello", "begin", "again", "leave", "lost", "copy", "report"];
    for example in examples()["toRoom"].as_array().unwrap() {
        let (bytes, says) = (bytes(example), &example["says"]);
        let (length, kind, body) = (u32::from_be_bytes(bytes[..4].try_into().unwrap()), bytes[4], &bytes[5..]);
        assert_eq!((length as usize, kinds[kind as usize]), (body.len(), says["k"].as_str().unwrap()));
        match kinds[kind as usize] {
            "hello" => {
                let token = says["token"].as_str().map(|hex| {
                    let bytes: Vec<_> = (0..48).step_by(2).map(|i| u8::from_str_radix(&hex[i..i + 2], 16).unwrap()).collect();
                    bytes.try_into().unwrap()
                });
                let hello = Hello {
                    protocol: number(&says["protocol"]) as u8, edition: number(&says["edition"]), want: wants(says["want"].as_str().unwrap()),
                    seed: number(&says["seed"]), code: says["code"].as_str().map(|c| c.as_bytes().try_into().unwrap()), token,
                    holds: says["holds"].as_object().map(|h| Holding { seed: number(&h["seed"]), progress: number(&h["progress"]), begun: h["begun"].as_bool().unwrap() }),
                };
                assert_eq!(Hello::read(body), Some(hello));
                assert_eq!(write_hello(&hello), body);
            }
            "report" => {
                let said = Report { tick: number(&says["tick"]), hash: number(&says["hash"]), seed: number(&says["seed"]), progress: number(&says["progress"]) };
                assert_eq!(Report::read(body), Some(said));
            }
            "copy" => assert_eq!(body[0] as u32, number(&says["epoch"])),
            _ => assert!(body.is_empty()),
        }
    }
}

#[test]
fn messages_to_a_browser() {
    let examples = examples();
    let expected: Vec<_> = examples["fromRoom"].as_array().unwrap().iter().map(bytes).collect();
    let token = std::array::from_fn(|i| i as u8 * 10);
    let says = [
        Say::Seat { code: *b"BCDFG", token, seat: 1 },
        Say::Room { running: true, seats: [Presence::Here, Presence::Gone] },
        Say::Room { running: false, seats: [Presence::Away, Presence::Open] },
        Say::Refused(Refusal::Full),
        Say::Refused(Refusal::Version),
        Say::Start { how: Start::Copy, epoch: 3, tick: 70_000, seed: 0x8000_0001 },
        Say::Give { epoch: 255, tick: 70_001 },
        Say::Part { first: true, last: false, bytes: &[1, 2, 3] },
        Say::Part { first: false, last: true, bytes: &[] },
    ];
    assert_eq!(expected.len(), says.len());
    for (bytes, say) in expected.iter().zip(says) {
        assert_eq!(&say.write(), bytes, "{say:?}");
        assert!(read_said(bytes[4], &bytes[5..]).is_some());
    }
    let mut from = Reader::new(&[1]);
    assert_eq!((from.u8(), from.u8()), (Some(1), None));
}
