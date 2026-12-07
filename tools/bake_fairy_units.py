"""Regenerate the fairy's source syllables with Flite 2.2 and its bundled SLT voice.

Usage: python3 tools/bake_fairy_units.py [path-to-flite]
Building the game only needs the checked-in results.
"""
import json
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import wave

OUT = Path(__file__).resolve().parent / "fairy_units"
ONSETS = ["", "l", "n", "sh", "k", "m", "v"]
VOWELS = ["aa", "eh", "iy", "ow", "uw"]
RATE, PITCH = 16000, 200


def main():
    executable = sys.argv[1] if len(sys.argv) > 1 else "flite"
    bank, cues = bytearray(), []
    with tempfile.TemporaryDirectory() as directory:
        lexicon, sound = (Path(directory) / name for name in ["units.lex", "unit.wav"])
        for onset in ONSETS:
            for vowel in VOWELS:
                phones = " ".join(filter(None, [onset, vowel + "1"]))
                lexicon.write_text(f"fae : {phones}\n")
                timing = subprocess.check_output([
                    executable, "-voice", "slt", "--setf", f"int_f0_target_mean={PITCH}",
                    "--setf", "int_f0_target_stddev=0", "-add_lex", str(lexicon),
                    "-psdur", "-t", "Fae.", "-o", str(sound),
                ], text=True)
                segments = re.findall(r"(\w+):([\d.]+)", timing)
                if [phone for phone, _ in segments] != ["pau", *filter(None, [onset, vowel]), "pau"]:
                    raise ValueError(f"Unexpected pronunciation of {phones}: {timing}")
                bounds = [round(float(end) * RATE) for _, end in segments]
                with wave.open(str(sound)) as source:
                    assert (source.getnchannels(), source.getsampwidth(), source.getframerate()) == (1, 2, RATE)
                    source.setpos(bounds[0])
                    pcm = source.readframes(bounds[-2] - bounds[0] + round(.008 * RATE))
                start = len(bank) // 2
                # Keep the consonant and transition into the vowel as one gesture.
                voiced = start + bounds[-3] - bounds[0] + round(.008 * RATE)
                bank.extend(pcm)
                cues.append([start, voiced, len(bank) // 2])
    OUT.mkdir(exist_ok=True)
    (OUT / "slt.pcm").write_bytes(bank)
    metadata = dict(rate=RATE, pitch=PITCH, onsets=ONSETS, vowels=VOWELS, cues=cues)
    (OUT / "slt.json").write_text(json.dumps(metadata, separators=(",", ":")) + "\n")


if __name__ == "__main__":
    main()
