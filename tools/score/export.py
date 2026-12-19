"""Produce a tempo-mapped MIDI performance and a concert-pitch study score."""

import itertools
import math
import zipfile
from xml.etree import ElementTree as xml

import mido
import music21 as m

from score import SECTIONS, grid, notes, tempo

# Track, display name, MIDI channel, program (zero-based), MusicXML family.
parts = [
    ("fl", "Flute I", 0, 73, "Flute"),
    ("fl2", "Flute II", 0, 73, "Flute"),
    ("ob", "Oboe", 1, 68, "Oboe"),
    ("cl", "Clarinet", 2, 71, "Clarinet"),
    ("bn", "Bassoon", 3, 70, "Bassoon"),
    ("hn", "Horn I", 4, 60, "Horn"),
    ("hn2", "Horn II", 4, 60, "Horn"),
    ("tr", "Trumpet", 5, 56, "Trumpet"),
    ("tb", "Trombone", 6, 57, "Trombone"),
    ("ti", "Timpani", 8, 47, "Timpani"),
    ("bd", "Bass drum", 9, 0, "BassDrum"),
    ("cy", "Cymbals", 9, 0, "CrashCymbals"),
    ("roll", "Suspended cymbal", 9, 0, "SuspendedCymbal"),
    ("gl", "Glockenspiel", 7, 9, "Glockenspiel"),
    ("hp", "Harp", 10, 46, "Harp"),
    ("solo", "Solo violin", 11, 48, "Violin"),
    ("vn", "Violins I", 11, 48, "Violin"),
    ("v2", "Violins II", 12, 48, "Violin"),
    ("va", "Violas", 13, 48, "Viola"),
    ("vc", "Cellos", 14, 48, "Violoncello"),
    ("cb", "Double basses", 15, 43, "Contrabass"),
]

# Keep divisi lines on independent MIDI ports when all 16 channels are occupied.
second_port = {"fl2", "hn2", "solo"}


def events(part):
    seq = sorted((n for n in notes if n.part == part), key=lambda n: n.at)
    for i, n in enumerate(seq):
        next_at = seq[i + 1].at if i + 1 < len(seq) else len(tempo) * 6
        assert n.at < next_at
        yield n, next_at


def write_midi():
    midi = mido.MidiFile(type=1, ticks_per_beat=960)
    conductor = midi.add_track("The Ford | Montante")
    conductor.append(mido.MetaMessage("time_signature", numerator=6, denominator=8, clocks_per_click=36))
    for i, (a, b) in enumerate(itertools.pairwise(grid)):
        if i % 12 == 0 and i // 12 in SECTIONS:
            conductor.append(mido.MetaMessage("marker", text=SECTIONS[i // 12], time=240 if i else 0))
            if i // 12 in (0, 84, 92):
                conductor.append(mido.MetaMessage("key_signature", key="D" if i // 12 == 84 else "Dm"))
            delta = 0
        else:
            delta = 240
        conductor.append(mido.MetaMessage("set_tempo", tempo=round(4e6 * (b - a)), time=delta))
    conductor.append(mido.MetaMessage("end_of_track", time=240))
    for part, name, ch, program, _ in parts:
        tr = midi.add_track(name)
        tr.append(mido.MetaMessage("midi_port", port=int(part in second_port)))
        if ch != 9:
            tr.append(mido.Message("program_change", channel=ch, program=program))
        queue = []
        for n, until in events(part):
            pos = round(n.at * 480)
            length = min(n.played_length, until - n.at) if part != "hp" else n.played_length
            vol = max(18, min(124, round(115 * math.sqrt(n.power))))
            for kind, at in [("note_on", pos), ("note_off", pos + round(480 * length))]:
                queue.append((at, kind, n.pitch, vol))
        last = 0
        for at, kind, pitch, vol in sorted(queue):
            tr.append(mido.Message(kind, channel=ch, note=pitch, velocity=vol, time=at - last))
            last = at
    midi.save("the-ford.mid")


def write_score():
    score = m.stream.Score()
    score.metadata = m.metadata.Metadata(
        title="The Ford", movementName="Montante • The Ford", composer="Montante score study"
    )
    for part, name, ch, _, family in parts:
        staff = m.stream.Part(id=part)
        instrument = getattr(m.instrument, family)()
        instrument.transposition = None
        instrument.midiChannel = len(score.parts)
        instrument.partId = "P" + part
        instrument.instrumentId = "I" + part
        staff.partName = name
        staff.partAbbreviation = name
        staff.insert(0, instrument)
        staff.insert(0, m.meter.TimeSignature("6/8"))
        for bar, sharps in [(0, -1), (84, 2), (92, -1)]:
            staff.insert(bar * 3, m.key.KeySignature(sharps))
        clef = m.clef.TrebleClef
        if part in ("vc", "cb", "ti", "bn", "tb"):
            clef = m.clef.BassClef
        if part == "va":
            clef = m.clef.AltoClef
        if ch == 9:
            clef = m.clef.PercussionClef
        staff.insert(0, clef())
        if part == "fl":
            for bar, label in SECTIONS.items():
                staff.insert(bar * 3, m.expressions.RehearsalMark(label))
                staff.insert(
                    bar * 3, m.tempo.MetronomeMark(number=tempo[bar], referent=m.duration.Duration(1.5))
                )
        last_technique = "arco"
        for n, until in events(part):
            # Notation ends at the next onset. The recording lets the harp
            # and percussion ring. Short bow strokes use articulations.
            length = min(until - n.at, max(0.5, round(n.length * 2) / 2))
            offset = n.at / 2
            if ch == 9:
                obj = m.note.Unpitched()
            else:
                obj = m.note.Note(n.pitch)
                if obj.pitch.pitchClass == 8 and 52 <= n.at / 6 < 68:
                    obj.pitch.name = "A-"
            obj.quarterLength = length / 2
            obj.volume.velocity = max(15, min(125, round(115 * math.sqrt(n.power))))
            if part in ("vn", "v2", "vc", "va"):
                tech = "pizz." if n.art == "pizz" else "arco"
                if tech != last_technique:
                    staff.insert(offset, m.expressions.TextExpression(tech))
                    last_technique = tech
            if n.art in ("spic", "stacc"):
                obj.articulations.append(m.articulations.Staccato())
            if n.art == "ten":
                obj.articulations.append(m.articulations.Tenuto())
            if n.art in ("lift", "portato"):
                obj.articulations.append(m.articulations.DetachedLegato())
            if n.art == "accent":
                obj.articulations.append(m.articulations.Accent())
            if n.art == "trem":
                obj.expressions.append(m.expressions.Tremolo())
            staff.insert(offset, obj)
        staff.makeRests(refStreamOrTimeRange=[0, len(tempo) * 3], fillGaps=True, inPlace=True)
        staff.makeNotation(inPlace=True)
        score.insert(0, staff)
    # music21 assigns one consecutive channel per staff. Remap them to the
    # same shared percussion channel and ports as the MIDI performance.
    root = xml.fromstring(m.musicxml.m21ToXml.GeneralObjectExporter(score).parse())
    for info, (part, _, channel, _, _) in zip(root.findall("part-list/score-part"), parts, strict=True):
        midi = info.find("midi-instrument")
        midi.find("midi-channel").text = str(channel + 1)
        info.insert(
            list(info).index(midi), xml.Element("midi-device", port="2" if part in second_port else "1")
        )
    for staff in root.findall("part"):
        assert len(staff.findall("measure")) == len(tempo)
        divisions = None
        for bar in staff.findall("measure"):
            divisions = bar.findtext("attributes/divisions") or divisions
            assert sum(int(n.findtext("duration")) for n in bar.findall("note")) == 3 * int(divisions)
    with zipfile.ZipFile("the-ford.mxl", "w", compression=zipfile.ZIP_DEFLATED) as z:
        z.writestr("mimetype", "application/vnd.recordare.musicxml", compress_type=zipfile.ZIP_STORED)
        z.writestr(
            "META-INF/container.xml",
            """<?xml version="1.0" encoding="UTF-8"?>
<container><rootfiles><rootfile full-path="the-ford.musicxml" media-type="application/vnd.recordare.musicxml+xml"/></rootfiles></container>""",
        )
        z.writestr("the-ford.musicxml", xml.tostring(root, encoding="utf-8", xml_declaration=True))


if __name__ == "__main__":
    write_midi()
    write_score()
