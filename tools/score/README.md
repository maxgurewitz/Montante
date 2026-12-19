# The Ford

[Play the orchestral study](https://maxgurewitz.github.io/Montante/music/the-ford/) or open the [listening page](../../public/music/the-ford/index.html) locally in a browser.

This is an original score for an imagined run of Montante. It takes inspiration from the way Smetana develops a recurring melody through different scenes in *Vltava*. The player’s tune first emerges in the flutes, opens out in the strings and turns to D major after the Chimera falls. The next wave interrupts the resolution. As the body is dragged away, the cellos return to the tune and the flutes take us back to the title screen.

The recording follows a fixed timeline. The game does not load it. Select a chapter on the listening page to hear a transition.

## Editing

- [score.py](score.py) contains the music in concert pitch. Bars start at zero, with six eighth notes to a bar. The tempo list gives dotted quarter notes per minute. All parts use the same tempo curve.
- [player.py](player.py) selects recordings, shapes note attacks and releases, and mixes the instruments into a stereo hall. It writes a 24-bit WAV.
- [export.py](export.py) writes a [MIDI performance](../../public/music/the-ford/the-ford.mid) with tempo changes and markers and an [editable MusicXML score](../../public/music/the-ford/the-ford.mxl) in concert pitch. Playback in a notation program or DAW depends on its instruments. Timing nuances, room sound and mix automation are specific to the recording.
- [package_score.py](package_score.py) writes the chaptered MP3 and the listening page’s waveform and timing data. If you change the chapter order, also update the listening notes in [listen.js](../../public/music/the-ford/listen.js).

## Reproducing the recording

Run these commands from the repository root with Python 3.14, curl and FFmpeg installed. Keep the temporary directory to reuse the sample cache for later renders. For MIDI and MusicXML alone, run the environment setup and export step without fetching the samples.

```sh
score="$PWD/tools/score"
dest="$PWD/public/music/the-ford"
work=$(mktemp -d)
cd "$work" || exit 1
python3 -m venv env
env/bin/python -m pip install -r "$score/requirements.txt"
env/bin/python "$score/fetch.py"
env/bin/python "$score/player.py"
env/bin/python "$score/export.py"
env/bin/python "$score/package_score.py"
cp the-ford.mp3 the-ford.mid the-ford.mxl recording.js "$dest/"
```

The instruments use [Versilian Studios Chamber Orchestra 2 Community Edition](https://versilian-studios.com/vsco-community/) samples released under CC0. The fetch script downloads about 600 MB from a [pinned revision](https://github.com/sgossner/VSCO-2-CE/tree/440300901dfe9275fd84e0b7763af1f8443ae62e). Individual samples stay in the work directory.
