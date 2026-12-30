"""Off-line chamber orchestra player for The Ford. Requires the samples from fetch.py."""

import re
from functools import lru_cache
from pathlib import Path

import numpy as np
import soundfile as sf
from scipy import signal
from score import SECTIONS, grid, key, notes, seconds

SR = 44100
# path, stage position, trim (dB)
chairs = {
    "fl": ("Woodwinds/Flute/susvib", -0.20, -2),
    "fl2": ("Woodwinds/Flute/susNV", -0.07, -3),
    "ob": ("Woodwinds/Oboe/Vib", 0.10, -3.0),
    "cl": ("Woodwinds/Clarinet/susLong", -0.05, -1),
    "bn": ("Woodwinds/Bassoon/sus", 0.26, -1.7),
    "hn": ("Brass/F Horn/sus", -0.36, -1.0),
    "hn2": ("Brass/F Horn/sus", -0.23, -1.7),
    "tb": ("Brass/Tenor Trombone/sus", 0.33, -2.2),
    "tr": ("Brass/Trumpet/sus", 0.16, -3.8),
    "tu": ("Brass/Tuba/sus", 0.22, 0.5),
    # An old trombone, falling off its notes.
    "fa": ("Brass/OldTrombone/Fall", 0.3, -1),
    "vn": ("Strings/Violin Section/susVib", -0.49, 0),
    "v2": ("Strings/Violin Section/susVib", -0.19, -0.8),
    "solo": ("Strings/Solo Violin/Arco Vib", -0.30, -3),
    "va": ("Strings/Viola Section/susvib", 0.19, 0),
    "vc": ("Strings/Cello Section/susvib", 0.45, 1.0),
    "cb": ("Strings/Solo Contrabass/SusNV", 0.23, 1.8),
    "hp": ("Strings/Harp", -0.55, -1.4),
    "gl": ("Percussion/Glock", 0.4, -6.5),
    "ti": ("Percussion/Timpani", -0.14, 3.6),
    "bd": ("VSCO 1 Percussion/drums/bass", 0.05, 5.0),
    # The greatest bass drum there is, and a field drum.
    "gd": ("Percussion", 0.02, 6),
    "td": ("VSCO 1 Percussion/drums/tenor/tenor_lower", -0.08, 1.5),
    "cy": ("VSCO 1 Percussion/varMetal/Cymbals/clash", 0.31, -4),
    "roll": ("VSCO 1 Percussion/varMetal/Cymbals/susp", 0.27, -3),
    # Guests, each for a song or two. See dress.py.
    "xy": ("Percussion/Xylo", 0.3, -2),
    "wc": ("VSCO 1 Percussion/varWood", -0.35, -3),
    "rt": ("Percussion", 0.42, -6),
    "rl": ("Percussion", 0.42, -6),
    "sb": ("Percussion", 0.35, -6),
    "tm": ("VSCO 1 Percussion/varWood", -0.4, -4),
    "tg": ("Percussion", 0.45, -9),
    "go": ("VSCO 1 Percussion/varMetal/Gong", 0.05, 3),
    "sn": ("Percussion", -0.25, -3),
    # An upright piano has a chair for each voice, and one for its sour strings.
    "pn": ("Keys/Upright Nr1", -0.12, 0),
    "ps": ("Keys/Upright Nr1", -0.05, -9),
    "pl": ("Keys/Upright Nr1", -0.22, -1),
    "pm": ("Keys/Upright Nr1", -0.16, -2),
    "pm2": ("Keys/Upright Nr1", -0.16, -2),
    "og": ("Keys/Organ/Quiet", -0.1, 0),
    "og2": ("Keys/Organ/Quiet", 0.1, 0),
    "og3": ("Keys/Organ/Quiet", 0, 0),
}
# Which of the recordings in a folder of many things belong to the instrument.
takes = {
    "gd": "BDrumNewhit*.wav", "wc": "wood_click_f*.wav", "rt": "Ratchet1-Crank*.wav", "rl": "Ratchet1-Fast*.wav",
    "sb": "Sleighbells_Hit*.wav", "tm": "tambourine_down*.wav", "tg": "Triangle3-Hit_v2*.wav", "go": "gong_hit_ff.wav",
    "sn": "Snare2-HitSN_v[57]_*.wav",
}
piano = ("pn", "ps", "pl", "pm", "pm2")
struck = {"hp", "gl", "ti", "bd", "cy", "roll", "gd", "td", "fa", "xy", *piano, *takes}


@lru_cache(None)
def files(part, art):
    inst = Path("samples") / chairs[part][0]
    if art in ["spic", "trem", "pizz"]:
        name = art
        if part in ("bn", "hn", "hn2", "tu"):
            name = "stac"
        if part == "vc" and art == "pizz":
            name = "pizzT"
        if part in ("vn", "v2"):
            name = name.title()
        inst = inst.with_name(name)
    result = []
    for path in sorted(inst.glob(takes.get(part, "*.wav"))):
        m = re.search("(?:^|_)([A-G]#?[0-8])_", path.stem + "_")
        root = key(m[1]) + (0 if part in ("hp", "solo") else 12) if m else 0
        if part.startswith("og"):
            root = int(re.search(r"_(\d+)_", path.stem)[1]) - 86
        elif part in takes:
            root = 0
        if part == "gd":
            # As recorded, it is lower than small loudspeakers go.
            root = 36
        if part == "ti":
            root = [41.5, 46.9, 49.5, 52.4, 54.5][int(path.stem[7]) - 1]
        v = re.search("_v([1-4])", path.stem)
        result.append((root, int(v[1]) if v else 1, path))
    assert result, (part, art, inst)
    return result


def fine_pitch(x, rate, n):
    # Estimate player intonation from the first few harmonics, leaving vibrato intact.
    a = x[round(0.18 * rate) : round(1.5 * rate)]
    if len(a) < 0.32 * rate:
        return 0
    amp = abs(np.fft.rfft(a * np.hanning(len(a)), 131072))
    cents = np.arange(-75, 76)
    f = 440 * 2 ** ((n - 69 + cents * 0.01) / 12) * 131072 / rate
    level = sum(np.interp(h * f, np.arange(len(amp)), amp) ** 1.35 / h**0.4 for h in range(1, 7))
    return 0.01 * np.average(cents, weights=level + 0.00000001)


@lru_cache(210)
def material(path, root, short):
    stereo, r = sf.read(str(path), always_2d=True, dtype="float32")
    y = stereo.mean(axis=1)
    win = int(0.012 * r)
    amps = np.sqrt(np.mean(y[: len(y) // win * win].reshape(-1, win) ** 2, axis=1))
    ref = np.percentile(amps[:125], 91) if not short else max(amps) * 0.66
    onset = np.argmax(amps > ref * (0.08 if short else 0.18))
    y = y[max(0, onset - 1) * win :].copy()
    if not short:
        y = signal.sosfilt(
            signal.butter(
                2, max(26, 440 * 2 ** ((root - 69) / 12) * 0.37), fs=r, btype="highpass", output="sos"
            ),
            y,
        ).astype("f")
        root += np.clip(fine_pitch(y, r, root), -0.27, 0.27)
    return y / max(ref, 0.0001), r, root


def sampled_short(n):
    return n.art in ("spic", "portato") or (
        n.art == "stacc" and n.part in ("vn", "v2", "va", "vc", "hn", "hn2", "bn", "tu")
    )


def pick(n, rng):
    # A bounced bow or tongued sample has a real transient. Winds without
    # short samples get a separate tonguing envelope in play().
    bank = files(n.part, "spic" if sampled_short(n) else n.art)
    dist = min(abs(n.pitch - a) for a, _, _ in bank)
    usable = [i for i in bank if abs(n.pitch - i[0]) <= dist + 0.01]
    if n.part == "roll":
        usable = [i for i in bank if ("roll2" in i[2].name) == (n.length >= 4)]
    if n.part == "bd":
        usable = [i for i in bank if ("_mp_" in i[2].name) == (n.power < 0.79)]
    if n.part == "gd":
        usable = [i for i in bank if ("_v5" in i[2].name) == (n.power < 0.3)]
    if len(usable) > 1:
        level = max if n.power > rng.uniform(0.45, 0.64) else min
        level = level(i[1] for i in usable)
        usable = [i for i in usable if i[1] == level]
    return usable[rng.integers(len(usable))]


def bow_onset(samples):
    """Find the first clear bow sound in the opening 150 ms of a stroke."""
    frame = round(SR * 0.004)
    count = min(len(samples) // frame, 38)
    if not count:
        return 0.0
    frames = samples[: count * frame].reshape(count, frame)
    power = np.mean(frames**2, axis=1)
    return np.argmax(power > 0.09 * power.max()) * frame / SR


def play(n, rng, tied, clock=seconds, *, tight_bows=False):
    part = n.part
    root, _, path = pick(n, rng)
    hit = part in struck or sampled_short(n) or n.art == "pizz"
    y, rate, tone = material(path, root, hit)
    secs = clock(n.at + n.played_length) - clock(n.at)
    pan, db = chairs[part][1:]
    if part == "v2" and n.length == 0.5:
        db += 0.3
    if part == "ti":
        db += 1.9
    speed = rate / SR * 2 ** (((n.pitch - tone if root else 0) + rng.normal(0, 0.025)) / 12)
    start = 0
    strings = part in ("vn", "v2", "va", "vc", "cb", "solo")
    if hit:
        lead = 0.009
        release = 0.07
        attack = 0.002
        if n.art == "portato":
            # Keep the bounce, letting the bow ring as it lifts.
            attack = 0.044
            release = min(0.09, secs * 0.64)
            db -= 2.65
        elif sampled_short(n):
            # Let a bow bounce clear of the next stroke, even at full tempo.
            release = min(0.038, secs * 0.43)
            db += 0.25 if part in ("vn", "va", "v2", "vc") else 1.45
        elif n.art == "pizz":
            release = 0.086
        elif part in ("pn", "ps"):
            # The dampers fall soon after the key is let go.
            secs, release = secs + 0.22, 0.16
        elif part == "rl":
            release = 0.05
        else:
            secs = secs + 0.58 if part in ("hp", "gl") else max(secs + 0.21, 1.6)
            release = 0.36
    else:
        # Only continue a bow/breath inside a slur. A lift or a written
        # rest gives the next note a fresh attack, even at the same pitch.
        if n.art in ("stacc", "accent"):
            attack = min(0.024, secs * 0.31)
            lead = attack * 0.65
            start = 0.21 if secs < 0.29 else 0.0
            release = min(0.055, secs * 0.28)
        elif n.art == "trem":
            start = 0.19
            attack, lead, release = 0.08, 0.05, 0.11
            db -= 1.6
        else:
            attack = min(secs * 0.46, 0.079 if strings else 0.041)
            if tied or secs < 0.33:
                start = rng.uniform(0.26, 0.89)
                attack *= 0.75 if tied else 0.55
            lead = attack * 0.76
            release = min(0.092 if strings else 0.058, secs * 0.27)
            if n.art == "lift":
                release = min(0.056, secs * 0.25)
    delay = clock(n.at) - lead + rng.normal(0, 0.010 if n.length >= 1 else 0.005)
    dur = min((len(y) - start * rate) / speed / SR - 0.003, secs + lead + release)
    t = np.arange(int(dur * SR)) / SR
    assert len(t), path
    reach = t * SR * speed
    if n.slide:
        # Climb into the note, shake it, and let it sag at the end.
        rise, sag, shake = n.slide
        u = t / dur
        bend = -rise * np.clip(1 - u / 0.3, 0, 1) ** 1.5 - sag * np.clip((u - 0.62) / 0.38, 0, 1) ** 1.5
        bend += shake * np.sin(2 * np.pi * 6.5 * t) * np.clip((u - 0.25) / 0.1, 0, 1)
        reach = np.cumsum(speed * 2 ** (bend / 12))
    out = np.interp(reach + start * rate, np.arange(len(y)), y)
    if not hit:
        env = np.sin(0.5 * np.pi * np.minimum(1, t / attack)) ** 2
        u = t / dur
        if n.art == "ten":
            # Lean into the appoggiatura, then let the bow spend itself.
            env *= np.interp(u, [0, 0.14, 0.42, 0.72, 1], [0.53, 0.77, 1.18, 0.95, 0.54])
        elif n.art == "lift":
            env *= 1.05 - 0.61 * u**1.6
        elif n.art in ("accent", "stacc"):
            env *= 0.73 + 0.77 * np.exp(-t / 0.105)
        elif n.art == "trem":
            env *= 0.53 + 0.61 * u
        elif not tied:
            env *= 0.82 + 0.18 * np.sin(np.pi * u)
        out *= env
        if n.power < 0.7:
            out = signal.lfilter([0.33, 0.40, 0.27], [1], out)
    else:
        out *= np.minimum(1, t / attack)
        if n.art == "portato":
            out *= 1 - 0.48 * (t / dur) ** 1.7
    out *= np.sin(0.5 * np.pi * np.minimum(1, (dur - t) / release)) ** 2
    if strings and tight_bows:
        # Keep short bows and the longer answering strokes
        # together with the winds. Preserve a little natural anticipation.
        offset = bow_onset(out) - lead
        delay -= offset - np.clip(offset, -0.010, 0.004)
    # Keep the recorded timbre, controlling large loudness changes at sample splits.
    energy = np.sqrt(np.mean(out * out))
    trim = np.clip(0.72 / max(energy, 0.005), 0.57, 1.7) ** 0.64 if not hit else 1.0
    return (
        delay,
        out * (10 ** (db / 20) * n.power * trim * rng.uniform(0.953, 1.048)),
        pan + rng.normal(0, 0.035),
    )


def room(y):
    # Short asymmetric early reflections and a diffuse tail that darkens
    # over time. Cross-feed lets each chair excite both sides of the hall.
    rng = np.random.default_rng(245)
    t = np.arange(round(SR * 3.65)) / SR
    wet = np.zeros_like(y)
    for a in range(2):
        for b in range(2):
            early = np.zeros(len(t))
            for i, d in enumerate([0.016, 0.022, 0.033, 0.042, 0.061, 0.075, 0.09]):
                early[int((d + rng.uniform(-0.004, 0.004) + 0.007 * (a != b)) * SR)] = (
                    0.108 - 0.009 * i
                ) * rng.choice([-1, 1])
            seed = rng.normal(size=len(t))

            def band(hz, seed=seed):
                return signal.sosfilt(signal.butter(2, hz, fs=SR, output="sos"), seed)

            late = (
                0.68 * band(4500) * np.exp(-t * 3.7)
                + 0.56 * band(1700) * np.exp(-t * 2.65)
                + 0.15 * seed * np.exp(-t * 5.3)
            )
            late *= np.clip((t - 0.031) / 0.050, 0, 1)
            ir = early + late * 0.25 / np.sqrt(np.sum(late**2))
            wet[:, a] += signal.oaconvolve(y[:, b], ir.astype("f"))[: len(y)]
    return y + wet * 1.03


def performance():
    rng = np.random.default_rng(109)
    previous = {}
    for n in sorted(notes, key=lambda event: event.at):
        connected = previous.get(n.part, 0) == n.at and n.at > 0 and n.at / 6 not in SECTIONS
        previous[n.part] = n.at + n.length if n.art in ("leg", "ten") else None
        start, out, pan = play(n, rng, connected, tight_bows=36 <= n.at / 6 < 52)
        i = int((start + 0.34) * SR)
        a = np.pi / 4 * (1 + pan)
        yield n.at, i, out * np.cos(a), out * np.sin(a)


def hall(mix):
    return signal.sosfilt(signal.butter(2, 35, fs=SR, btype="highpass", output="sos"), room(mix), axis=0)


def master(mix):
    # Keep the boss entrance hushed; save the largest swell for the
    # exchange just before the major resolution. Let the cello ebb away.
    shaping = [
        (0, -1),
        (4, 0),
        (7, -1),
        (9, -0.6),
        (14, 0),
        (16, 0.7),
        (19, -0.5),
        (24, 0.8),
        (28, 0),
        (32, -0.6),
        (36, -2.6),
        (40, -1.15),
        (47, 0.4),
        (51, 1),
        (52, -1.75),
        (55, -1),
        (57, 0.6),
        (58, -2),
        (59, -1),
        (60, -0.45),
        (63, 0),
        (64, 0.48),
        (67, 0),
        (68, -1.65),
        (72, 0.18),
        (76, -1),
        (79, 0.25),
        (82, 1.3),
        (84, -0.3),
        (88, -0.75),
        (91, -0.7),
        (92, -1.9),
        (96, 0.4),
        (99, 1.25),
        (100, 1.45),
        (101, 0),
        (103, 0.38),
        (107, 0.5),
        (109, -0.3),
        (112, -2.2),
    ]
    return shape_mix(mix, seconds, shaping)


def shape_mix(mix, clock, shaping):
    # Slow broadband gain control, then catch only isolated peaks.
    hop = 441
    blocks = mix[: len(mix) // hop * hop].reshape(-1, hop * 2)
    rms = np.sqrt(np.mean(blocks**2, axis=1))
    from scipy.ndimage import gaussian_filter1d, maximum_filter1d

    follow = gaussian_filter1d(maximum_filter1d(rms, 24), 32)
    gain = 0.098 / np.median(follow[follow > np.max(follow) * 0.024])
    gain *= np.maximum(1, follow * gain / 0.090) ** (-0.31)
    gain *= 10 ** (
        np.interp(
            np.arange(len(gain)) * hop / SR,
            [clock(b * 6) + 0.34 for b, _ in shaping],
            [v for _, v in shaping],
        )
        / 20
    )
    envelope = np.interp(np.arange(len(mix)) / hop, np.arange(len(gain)), gain)
    mix *= envelope[:, None]
    peaks = np.max(abs(mix[: len(mix) // hop * hop].reshape(-1, hop * 2)), axis=1)
    safety = np.maximum(1, gaussian_filter1d(maximum_filter1d(peaks, 16), 3) / 0.84)
    correction = np.interp(np.arange(len(mix)) / hop, np.arange(len(safety)), safety)
    mix /= correction[:, None]
    mix = np.tanh(mix * 1.23)
    trim = 0.858 / np.max(abs(mix))
    return mix * trim, envelope / correction * 1.23, trim


def render():
    mix = np.zeros((int((grid[-1] + 3.2) * SR), 2), dtype="f")
    for _, i, left, right in performance():
        mix[i : i + len(left), 0] += left
        mix[i : i + len(right), 1] += right
    print(len(notes), "notes rendered", flush=True)
    mix, _, _ = master(hall(mix))
    sf.write("The Ford.wav", mix, SR, subtype="PCM_24")
    print("Peak, RMS", abs(mix).max(), np.mean(mix**2) ** 0.5, flush=True)


if __name__ == "__main__":
    render()
