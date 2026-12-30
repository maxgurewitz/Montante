# The Ford

[Play the orchestral study](https://maxgurewitz.github.io/Montante/music/the-ford/) or open the [listening page](../../public/music/the-ford/index.html) locally in a browser.

This is an original score for an imagined run of Montante. It takes inspiration from the way Smetana develops a recurring melody through different scenes in *Vltava*. The player’s tune first emerges in the flutes, opens out in the strings and turns to D major after the Chimera falls. The next wave interrupts the resolution. As the body is dragged away, the cellos return to the tune and the flutes take us back to the title screen.

The listening page follows a fixed timeline. Select a chapter to hear a transition. Switch between **Revised** and **First take** at any point to compare the same bar in the two arrangements. The player preserves your position as a fraction of that bar. The downloads follow the selected take.

The revised performance gives the cellos a countermelody, turns the hunt into a scherzo and passes the falling violin motif from bassoon to horn to violins when the Chimera attacks. A single oboe introduces the D major return. The [first take](../../public/music/the-ford/first/) is archived with its original tempo map. Its rendering scripts are in [commit 9643d43](https://github.com/maxgurewitz/Montante/tree/9643d43/tools/score).

## Playing the score

[Montante](https://maxgurewitz.github.io/Montante/) plays the score by default. Use **Settings** to activate audio on the title screen and adjust the mix.

The New Game screen plays an extended version of *Before the Crossing*. Its 89.86-second loop moves from the flutes through the cellos, strings and horns to the oboe. [overture.py](overture.py) contains the notes and timing for this performance. Each pair in `beats` gives the duration of two beats in hundredths of a second. The `weights` distribute that time among the notes, and `offsets` let individual players lead or linger. The five recordings share the same performance and mix. The game loads the next one in advance and can leave any of them for the keeper’s dance. The listening page retains the shorter concert introduction.

The four combat acts repeat each boss cycle. Between ordinary waves the orchestra completes its gesture and the fairy gets about 5.6 seconds of music. With music on, combat resumes after six to nine seconds. The first pack can walk in during the last 1.4 seconds.

Before a boss the score goes straight from combat into low strings while the fairy heals the player. The creature walks in after the opening bar and plants its feet in time for the horn and drum pickup. The victory music resolves into the keeper’s dance if you linger. The fatal blow cuts the orchestra short. The cello joins the drag and the opening flute returns over the replay screen.

[cadences.py](cadences.py) assigns alternate endings to specific bars of the score. [game_cues.py](game_cues.py) renders each ending with the previous notes still ringing in the hall. It writes one MP3 of endings per outgoing scene and a table in `links.json`. Each row gives the splice time in the original cue, the offset in that MP3 and the interval to the next pickup, all in seconds. Regenerate these files together when editing the tempo or the notes.

[ford.ts](../../src/ford.ts) loads the recordings as scenes approach and schedules the next available ending on the audio clock. Full phrases continue according to `periods.json`. If an ending is unavailable, the score can still change on a bar line. Pausing preserves the positions of the original phrase, its ending and any scheduled pickup.

## Four Acts

[acts.py](acts.py) gives each fight in a boss cycle its own theme and tempo. Each act repeats for as long as its fight lasts. Clearing the wave selects an ending at the next available bar. The interlude plays through to its last beat before the next act enters. This can take up to nine seconds including the end of the previous phrase.

| Wave | Movement | Musical gesture | Time before repeating |
| --- | --- | --- | --- |
| 1 | First Light | Violins and cellos trade the falling F–E–D figure | 36.49 s |
| 2 | The Pursuit | Bassoon and clarinet chase one another over plucked strings | 35.27 s |
| 3 | The Hollow Waltz | Solo violin in three, with the E lowered to E flat | 39.27 s |
| 4 | The Storm | Low strings start a chain of imitations that builds into brass and timpani | 37.64 s |

The three interludes last about 5.6 seconds each. The fourth act goes directly into the boss entrance. [phrasing.py](phrasing.py) handles the timing and articulation shared by the acts and the overture. Run the same recording commands below to regenerate both arrangements.

## The Year

Three more seasons have four waves each, beside the acts above, which belong to summer. All of them turn the falling F–E–D figure into another scene, and each fourth wave brings the first one back as a storm. The world’s season picks the set. The boss, the keeper, the title and the farewell sound the same all year.

| Wave | Spring, [spring.py](spring.py) | Autumn, [autumn.py](autumn.py) | Winter, [winter.py](winter.py) |
| --- | --- | --- | --- |
| 1 | *The Thaw*: two flutes trickle over plucked strings until the violins sing | *Dumka*: a cello lament breaks into a dance | *Under Ice*: a solo violin, nearly still, over the harp |
| 2 | *Leaping Dance*: a quick skočná in two | *The Hunt*: horn calls, a chase and a quarry in the reeds | *The Lone Sleigh*: one bell at a tired trot, and a traveller’s lament |
| 3 | *Village Wedding*: a slow sousedská over a bagpipe drone | *Furiant*: three against two, with a verse for the oboe | *Ghost Mazurka*: a raised fourth, and a painful memory in G minor |
| 4 | *The Flood*: the tune of The Thaw in the brass, over a river of strings | *Leaf Fall*: the lament in a gale, under falling runs | *The Blizzard*: the frozen tune in the horns, in chromatic snow |

[piece.py](piece.py) holds what they share. `breathe` sets a tempo that gives way a little at the end of each phrase. `two` writes a bar as four eighths. `chords` and `run` lay out accompaniments, and `seat` changes the balance of the desks between two bars, in decibels. Fetch the samples as described below, then run `env/bin/python "$score/year.py"` in the same directory, with the names of single pieces if you like. It writes the recordings, their endings, `periods.json` and `links.json` into `ford/year`. The `exits` of a piece name its endings in [cadences.py](cadences.py), in turn, one for each bar after the first. Three interludes per season join the waves: *Eaves*, *Blossom* and *Freshet*; *Dusk*, *Clearing* and *Embers*; *Rime*, *Lantern* and *Whiteout*. Render a wave again after changing an ending that it uses. The [Music of the seasons](https://maxgurewitz.github.io/Montante/qa/?fixture=season-music) fixture plays every theme by itself.

## Editing

- [score.py](score.py) contains the music in concert pitch. Bars start at zero, with six eighth notes to a bar. Each pair in `pulses` sets the tempo of the two dotted-quarter beats in that bar. The `inflections` table lengthens or shortens individual spans for the entire ensemble. A factor of 1.2 gives a note a fifth more time.
- In a melody, separate bars with `|` and use `-` for a rest. The duration after a pitch is measured in eighths. The suffixes `!`, `=`, `_`, `,` and `^` mean staccato, portato, tenuto, a lift and an accent. In the Hunt, portato gives the short string notes a softer attack and a tapered release. Use `+` and `~` for louder and softer notes. For example, `F5:2.5_+ E5:.5 D5:1.5, -:.5 A4` holds the high F, slips through E, lifts off D and leaves a little space before the pickup.
- [player.py](player.py) selects recordings, shapes note attacks and releases, and mixes the instruments into a stereo hall. It writes a 24-bit WAV.
- [export.py](export.py) writes a [MIDI performance](../../public/music/the-ford/the-ford.mid) with tempo changes and markers and an [editable MusicXML score](../../public/music/the-ford/the-ford.mxl) in concert pitch. Playback in a notation program or DAW depends on its instruments. Timing nuances, room sound and mix automation are specific to the recording.
- [package_score.py](package_score.py) writes the chaptered MP3 and the listening page’s waveform, chapter times and bar positions. If you change the chapter order, also update the listening notes in [listen.js](../../public/music/the-ford/listen.js).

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
env/bin/python "$score/game_cues.py"
cp ford/* "$score/../../src/ford/"
cp the-ford.mp3 the-ford.mid the-ford.mxl recording.js "$dest/"
```

The instruments use [Versilian Studios Chamber Orchestra 2 Community Edition](https://versilian-studios.com/vsco-community/) samples released under CC0. The fetch script downloads about 600 MB from a [pinned revision](https://github.com/sgossner/VSCO-2-CE/tree/440300901dfe9275fd84e0b7763af1f8443ae62e). Individual samples stay in the work directory.

## The Bosses

[bosses.py](bosses.py) has three dances from the Poland of Chopin, Moniuszko and Wieniawski. They are on trial in the [Music of the bosses](https://maxgurewitz.github.io/Montante/qa/?fixture=boss-music) fixture, beside the Chimera’s battle from the main score. Bosses sound the same in every season.

| Boss | Theme | Dance |
| --- | --- | --- |
| Centipede | *A Hundred Feet* | An oberek, the fastest of the Polish turning dances. It splits into a round whose voices keep multiplying, as the Centipede does. Two passages of kujawiak, the oberek’s slow sister, let it lie still. |
| Cyclops | *One-Eyed Polonaise* | A polonaise for an elephant, after Chopin’s in A flat and the double bass of Saint-Saëns’s *L’Éléphant*. The tuba has the tune and the greatest drum has his feet. He trips where a trombone falls off its note, tries a nocturne on tiptoe, and trumpets. |
| Bear | *After You* | A dance from the Tatra mountains, with the raised fourth and lowered seventh of its fiddlers. A bassoon asks politely, and a krakowiak rhythm takes over when hunger does. Notes go wrong on purpose: a fiddle out of tune, stamps that land a half step off, and flutes that run away in another key. `sour` and `sharpen` place them. |

A `Note` can have a `slide`: how far it climbs into its pitch, sags at the end and shakes, in semitones. The elephant’s calls use it. Fetch the samples again if your cache is from before the tuba.

Run `python bosses.py`, with names to render only some of them. It writes into `ford/bosses`. They have no endings of their own yet.

`Piece.insert` opens a finished piece before a bar and lays new bars in the gap.

## Guests

[dress.py](dress.py) adds new instruments to copies of eight finished pieces, on trial in both music fixtures. The bars keep their length, so the two versions can be exchanged at any moment. Run `python dress.py`, with names to render only some of them. It writes into `ford/trial`.

| Song | Guests |
| --- | --- |
| *A Hundred Feet* | Xylophone, wood clicks and a ratchet |
| *The Lone Sleigh* | Real sleigh bells |
| *Ghost Mazurka* | An upright piano, a little out of tune |
| *After You* | Tambourine and ratchet |
| *One-Eyed Polonaise* | One stroke of a gong |
| *Village Wedding* | Tambourine and triangle |
| *The Hunt* | Snare drum |
| *The Blizzard* | Organ |

## Voices

[sung.py](sung.py) gives eight songs voices, on trial with either set of instruments where there are two. Run `python sung.py`, with names to render only some of them. It prints the words and writes into `ford/sung`.

| Song | Who sings | Dialect |
| --- | --- | --- |
| *The Blizzard* | Everyone, as in a wooden church | `storm`: broad and solemn |
| *One-Eyed Polonaise* | The Cyclops’s guard of honor, all men, cut off whenever he trips | `guard`: blunt, with rolled *r* |
| *Ghost Mazurka* | The dancers. Women first, and men only while they are alive | `hall`: *oo*, *l* and *sh* |
| *After You* | Mountain men. Some miss the note, and in the stampede half of them sing another song | `mountain`: shouted, with *h* and *y* |
| *Village Wedding* | The women of the village, and men who agree | `village`: bright and open |
| *The Flood* | Everyone, from the lowest voice up | `water`: nothing that stops the breath |
| *Dumka* | A few old men, silent during the dance | `steppe`: dark and soft |
| *A Hundred Feet* | Nobody. Mouths whisper without pitch, one more for each time it divides | *ts*, *k*, *t*, *ch* and *sh* |

[choir.py](choir.py) does the singing, in no language. As with the fairy’s speech, words are invented and keep their pronunciation. A tune needs only notes:

```py
choir = piece.choir = Choir(storm)
choir.sing(16, "hymn", .72, S="F5:3 F5:2 E5", A="A4:3 A4:2 A4", T="D4:3 D4:2 D4", B="D3:3 D3:2 D3")
```

- All the parts of a verse need the same rhythm, because they sing the same words.
- The name of the verse chooses its words. Use a name again and its words return. `unsung` leaves off the last syllables.
- A `Dialect` lists the consonants, vowels and endings that words are made of. Change it for another people.
- Consonants come before the beat, so that vowels land on it.
- Sopranos sing C4–G5, altos A3–F5, tenors B2–G4 and basses A2–F4.

The vowels are real singers. The consonants are made from them, by closing the sound as lips and tongue would, and from filtered noise.

Choir samples derived from VocalSet (Wilkins, Seetharaman, Wahl, Pardo 2018), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), https://doi.org/10.5281/zenodo.1442513, by way of [epic-choir](https://github.com/thepok/epic-choir) by thepok. They were cut, repitched, filtered and mixed with other instruments. The fetch script downloads about 700 MB of them.
