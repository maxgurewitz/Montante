"""Rebuild the mono combat sound bank with Python, NumPy and ffmpeg.

Usage: python3 tools/bake_sound.py [source-cache-directory]
Only the compressed bank and its cue sheet are shipped to browsers.
"""
import io
import json
from pathlib import Path
import subprocess
import sys
import zipfile

import numpy as np

CACHE = Path(sys.argv[1]) if len(sys.argv) > 1 else Path.home() / ".cache" / "ashen-vigil-foley"
ASSETS = Path(__file__).resolve().parents[1] / "src"
RATE = 32000
SOURCES = {
    "grass": "521/521587_9395330", "boot": "521/521588_9395330", "run": "264/264469_1042839",
    "swish": "802/802462_5287430", "body": "503/503277_2247456",
    "branch": "354/354103_6544544", "lion": "488/488348_10507382",
    "reptile": "527/527844_11431915", "dog": "270/270590_3094998",
    "throat": "483/483816_9961300", "bull": "827/827111_15895934",
    "hyena": "680/680846_9938123", "ram": "784/784193_2479206", "snake": "706/706977_14781925",
}


def download(name, url):
    path = CACHE / name
    if not path.exists():
        data = subprocess.check_output(["curl", "-fsSL", "--retry", "2", url])
        path.write_bytes(data)
    return path.read_bytes()


def pcm(data, filters="highpass=f=45"):
    result = subprocess.run(["ffmpeg", "-v", "error", "-i", "pipe:0", "-af", filters,
                             "-ac", "1", "-ar", str(RATE), "-f", "f32le", "pipe:1"],
                            input=data, stdout=subprocess.PIPE, check=True)
    return np.frombuffer(result.stdout, "<f4")


def take(name, start, length, pitch=1, attack=.004, release=.035):
    part = waves[name][round(start*RATE):round((start+length)*RATE)]
    sample = np.interp(np.arange(0, len(part), pitch), np.arange(len(part)), part)
    peak = np.max(np.abs(sample))
    assert peak > .001, (name, start)
    t = np.arange(len(sample)) / RATE
    envelope = np.minimum(1, t/attack) * np.minimum(1, (len(sample)/RATE-t)/release)
    return sample * envelope / peak


def layer(*parts):
    """Each part specifies onset in seconds, level, and the recorded take."""
    out = np.zeros(max(round(start*RATE) + len(wave) for start, _, wave in parts))
    for start, level, wave in parts:
        i = round(start*RATE)
        out[i:i+len(wave)] += level*wave
    return out


def weight(length, high, low):
    # Damped boot / chest resonance. Retain the original recorded transient.
    t = np.arange(round(length*RATE)) / RATE
    omega = 2*np.pi*(low*t + (high-low)*.024*(1-np.exp(-t/.024)))
    return np.sin(omega)*np.exp(-5*t/length)*np.minimum(t/.004, 1)


def add(name, sample):
    start = sum(map(len, chunks))
    peak = np.max(np.abs(sample))
    assert peak > .01
    # Only round off the loudest transients; retain the space between footfalls.
    chunks.extend([np.tanh(sample*1.25/peak)*.88, np.zeros(round(.060*RATE))])
    cues[name] = [round(start/RATE, 5), round(len(sample)/RATE, 5)]


CACHE.mkdir(parents=True, exist_ok=True)
waves = {name: pcm(download(name+".mp3", "https://cdn.freesound.org/previews/"+asset+"-hq.mp3"))
         for name, asset in SOURCES.items()}
pack = zipfile.ZipFile(io.BytesIO(download("rpg.zip", "https://opengameart.org/sites/default/files/RPGsounds_Kenney.zip")))
for name in ["beltHandle2", "cloth2", "chop", "metalClick", "doorClose_2", "knifeSlice", "knifeSlice2", "creak2"]:
    waves[name] = pcm(pack.read("OGG/"+name+".ogg"))
    # Strip leading quiet from these individual takes before layering transients.
    onset = np.flatnonzero(np.abs(waves[name]) > .035*np.max(np.abs(waves[name])))[0]
    waves[name] = waves[name][max(0, onset-round(.006*RATE)):]

terrain_pack = zipfile.ZipFile(io.BytesIO(download("terrain-steps.zip",
    "https://opengameart.org/sites/default/files/%5Bkdd%5DDifferentSteps_0.zip")))
for name in ["stone01", "leaves01", "leaves02", "gravel"]:
    waves[name] = pcm(terrain_pack.read(name+".ogg"))

chunks, cues = [np.zeros(round(.06*RATE))], {}
for i, at in enumerate([.407, .822, 1.207, 1.759]):
    add("walk"+str(i), layer((0, .90, take("run", at, .275, 1.02+i*.012)),
                             (.009, .18, weight(.105, 152, 87))))
for i, at in enumerate([12.494, 13.122, 13.749, 15.272]):
    add("run"+str(i), layer((0, 1, take("run", at, .205)),
                            (.005, .22, weight(.125, 157, 76)),
                            (.029, .075, take("beltHandle2", 0, .11, .93))))
cloth = take("cloth2", 0, .28, .91)
buckle = take("beltHandle2", 0, .20, .89)
add("windup", layer((0, .55, cloth), (.055, .38, buckle)))
air = take("swish", .028, .31, .78)
add("swing", layer((0, .87, air), (.028, .26, take("swish", .04, .24, .51)),
                   (.043, .075, take("knifeSlice2", 0, .20, .81))))
add("downstroke", layer((0, 1, take("swish", .041, .27, .66)),
                        (.017, .44, take("swish", .052, .20, .48))))
punch = take("body", .329, .30, .90)
crack = take("branch", 1.045, .19, .80)
# An edge under tension makes a bright drawn hiss with a fibrous tail.
# High-pass the rubbing foley so even the lethal cut has no impact thump.
for i, pitch in enumerate([1.04, .93, 1.12]):
    edge = take("knifeSlice" if i == 1 else "knifeSlice2", 0, .23, pitch, .004, .040)
    rasp = take("cloth2", .018, .20, pitch*1.32, .015, .045)
    slice_sound = layer((0, .95, edge), (.011, .48, rasp),
                        (.007, .33, take("swish", .054, .15, 1.2*pitch)))
    # Smoothly remove the low end, preserving the edge transient.
    freq = np.fft.rfftfreq(len(slice_sound), 1/RATE)
    freq_response = freq**2/(freq**2+480**2)
    add("cut"+str(i), np.fft.irfft(np.fft.rfft(slice_sound)*freq_response, n=len(slice_sound)))
add("armor", layer((0, .95, punch), (.013, .41, take("metalClick", 0, .21, .79)), (.038, .22, buckle)))
add("heavyArmor", layer((0, .94, take("body", 5.10, .43, .74)), (.009, .45, weight(.31, 167, 61)),
                        (.024, .42, take("metalClick", 0, .24, .70)), (.095, .21, buckle)))
add("woodCut", layer((0, .92, take("chop", 0, .29, .87)), (.009, .52, crack)))
add("woodBreak", layer((0, .86, crack), (.044, .74, take("branch", 1.045, .25, .53)),
                       (.098, .78, take("doorClose_2", 0, .37, .62)), (.16, .37, take("branch", 1.50, .21))))
add("barkBump", layer((0, .73, take("doorClose_2", 0, .21, .76)),
                      (.015, .38, cloth), (.032, .25, take("branch", 1.50, .14, .95))))
add("bodyBump", layer((0, .88, take("body", 3.457, .27, .70)), (.019, .34, cloth)))
# The slab transmits a rolling shock through packed ground. Mid-bass
# harmonics and settling grit carry the weight on small phone speakers.
t = np.arange(round(1.13*RATE))/RATE
phase = 2*np.pi*(46*t + 31*.21*(1-np.exp(-t/.21)))
quake = (np.sin(phase) + .50*np.sin(phase*2.02) + .26*np.sin(phase*3.03)
         + .16*np.sin(phase*4.12))*(.73+.27*np.cos(23*t+6*t*t))
quake *= np.minimum(1,t/.015)*np.exp(-3.9*t)*np.minimum(1,(1.13-t)/.14)
add("groundSlam", layer((0,.92,take("chop",0,.25,.68)), (.002,.52,weight(.23,213,73)),
                        (.021,.91,quake), (.019,.60,take("boot",2.19,.37,.65)),
                        (.136,.44,weight(.37,134,51)), (.238,.24,take("branch",1.04,.22,.67)),
                        (.39,.20,weight(.49,112,45)), (.56,.11,take("boot",.073,.26,.71))))
add("land", layer((0,.85,weight(.19,138,64)),(.022,.26,buckle)))
# Separate movement transients from the heads' voices; the claw and hoof
# still coincide with contact as the call swells and exhales around them.
add("claw",layer((0,.77,take("swish",.027,.28,.83)),(.031,.43,take("swish",.045,.24,1.23)),(.022,.27,cloth)))
add("bite",layer((0,.71,air),(.045,.26,take("beltHandle2",0,.12,.74))))
add("charge",layer((0,.8,take("run",13.746,.23,.64)),(.105,.44,air)))
add("fang",layer((0,.69,take("swish",.051,.18,1.22)),(.04,.26,cloth)))

# Source landmarks within each recording. Short files yield different
# articulations through interrupted calls, inhalations, and double syllables.
voices = {
    "bull": ("bull", .83, [.65,.94,1.17,1.48,1.84,2.03,2.25], "throat"),
    "crocodile": ("reptile", .84, [.47,1.2,2.07,4.39,5.17,7.33,8.59], "throat"),
    "goat": ("ram", 1.00, [12.74,17.00,33.61,42.36,52.91,58.71,63.91], "throat"),
    "wolf": ("dog", .81, [.07,.31,.56,.84,1.03,1.17,1.30], "throat"),
    "hyena": ("hyena", 1.01, [.01,.11,.21,.31,.38,.47,.56], "throat"),
    "lionHead": ("lion", .86, [10.49,12.00,18.06,19.62,26.00,41.15,58.48], "throat"),
    "ramHead": ("ram", .72, [4.99,9.19,12.84,33.60,42.31,53.01,58.74], "bull"),
    "serpentHead": ("snake", .85, [.4,1.14,1.95,2.87,3.73,4.75,5.42], "reptile"),
}
# Each gesture specifies the location, duration and strength of each
# syllable, plus its intake and exhalation as fractions of the utterance.
gestures = {
    "Stalk": [
        ([(0,.67,.84)], .24,.43),
        ([(0,.20,.43),(.26,.39,1)], .15,.34),
        ([(0,.45,.9),(.40,.21,.46)], .28,.33),
        ([(0,.17,.53),(.21,.19,.81),(.45,.19,.62)], .14,.30),
        ([(0,.88,1)], .33,.49),
    ],
    "Attack": [
        ([(0,.37,1),(.33,.21,.45)], .085,.35),
        ([(0,.185,.78),(.22,.37,1)], .074,.29),
        ([(0,.64,1)], .17,.41),
        ([(0,.21,.70),(.24,.15,1),(.42,.22,.62)], .09,.28),
        ([(0,.31,.88),(.24,.47,.68)], .11,.40),
    ],
    "Warning": [
        ([(0,.80,1)], .29,.36),
        ([(0,.28,.5),(.30,.60,1)], .20,.42),
        ([(0,.37,.62),(.32,.32,.92),(.69,.23,.58)], .16,.30),
        ([(0,1.02,1)], .36,.35),
        ([(0,.52,.85),(.48,.36,.74)], .23,.43),
    ],
}
def phrasing(species, source, pitch, starts, undertone, family, variation, gesture):
    syllables, rise, fall = gesture
    take_index = variation + {"Stalk":0,"Warning":2,"Attack":4}[family]
    parts = []
    for j,(when,length,loudness) in enumerate(syllables):
        start = starts[(take_index+2*j)%len(starts)]
        rate = pitch * (0.94+0.032*((variation+2*j)%5))
        note=take(source,start,length,rate,.017 if family=="Attack" else .036,.07)
        parts.append((when,loudness,note))
        # A different part of the throat opens and closes with each mouthful.
        under_start = (.06+.10*((take_index+j)%5)) if undertone=="throat" else (
            .69+.22*((take_index+j)%5) if undertone=="bull" else 4.52+.35*((take_index+j)%5))
        body=take(undertone,under_start,min(length+.11,.52),pitch*.85,.052,.12)
        parts.append((when+.027+.013*(variation%3),loudness*(.17 if family=="Stalk" else .32),body))
    dry=layer(*parts)
    # A short, dark outdoor reflection decays after the mouth closes.
    delayed=np.convolve(dry,[.2,.3,.3,.2],"same")
    wave=layer((0,1,dry),(.043,.105,delayed),(.086,.049,delayed))
    phase=np.linspace(0,1,len(wave))
    def ease(x):
        x=np.clip(x,0,1)
        return x*x*(3-2*x)
    swell=ease(phase/rise)*ease((1-phase)/fall)
    # Keep the body of a held growl moving between inhalation and release.
    crest=.76+.24*np.sin(np.pi*phase)**2
    add(f"{species}{family}{variation}",wave*swell*crest)

for species,(source,pitch,starts,undertone) in voices.items():
    for family,variants in gestures.items():
        if family=="Warning" and not species.endswith("Head"):
            continue
        for variation,gesture in enumerate(variants):
            phrasing(species,source,pitch,starts,undertone,family,variation,gesture)

# A loaded cable drum, earth breaking loose, and the mechanical stop.
t = np.arange(round(.60*RATE))/RATE
motor = np.sin(2*np.pi*(72*t+3*t*t))+.34*np.sin(2*np.pi*146*t+.8*np.sin(26*t))
motor *= np.minimum(1,t/.06)*np.minimum(1,(.60-t)/.12)*(.73+.27*np.sin(41*t))
add("winch", layer((0,.28,motor), (.035,.53,take("creak2",0,.57,.78)),
                   (.014,.26,take("boot",2.19,.29,.69)), (.31,.22,take("branch",1.05,.13,.68))))
add("latch", layer((0,.77,take("metalClick",0,.23,.74)), (.022,.55,take("doorClose_2",0,.24,.73))))
add("canvas", layer((0,.82,take("cloth2",0,.28,.76)), (.16,.49,take("cloth2",.012,.22,.91)),
                    (.32,.30,buckle)))
# A single struck brass bell rings across the motor stop. Separate the sliding
# gate from the bell so reversing the doors never triggers a second arrival.
t = np.arange(round(.91*RATE))/RATE
bell = sum(amp*np.sin(2*np.pi*hz*t)*np.exp(-decay*t)
           for hz,amp,decay in [(846,1,4.4),(849,.34,5.8),(1994,.41,7.2),(2611,.22,12),(3948,.082,17)])
bell *= np.minimum(t/.003,1)*np.minimum((.91-t)/.10,1)
add("bell", bell)
add("door", layer((0,.35,take("metalClick",0,.14,.76)),(.065,.66,take("creak2",.015,.53,.74)),
                   (.28,.25,take("beltHandle2",0,.25,.68)),(.61,.47,take("doorClose_2",0,.19,.79))))
# The scrape releases into cloth and air as the foot leaves the soil.
# Keep this envelope separate from the short, downward landing impact.
add("springBack", layer((0,.65,take("cloth2",.018,.19,1.14)),
                        (.025,.61,take("swish",.058,.18,1.31,.012,.047)),(.043,.14,buckle)))
add("springForward", layer((0,.31,weight(.115,169,91)),(.014,.54,take("cloth2",0,.27,.83)),
                           (.039,.77,take("swish",.039,.27,.95,.014,.080))))
# A sliding sole drags a bed of grit. Overlapping granular boot contacts
# supply the little stone ticks without a repeating footfall transient.
rng = np.random.default_rng(4137)
n=round(.89*RATE)
grain=rng.normal(0,1,n)
freq=np.fft.rfftfreq(n,1/RATE)
grain=np.fft.irfft(np.fft.rfft(grain)*(freq/(freq+540))**2/(1+(freq/4100)**2),n=n)
t=np.arange(n)/RATE
grain*=.55+.12*np.sin(2*np.pi*t*4.0)+.11*np.sin(2*np.pi*t*9.1)
tread=take("boot",.073,.275,.88)
active=np.flatnonzero(np.abs(tread[:-1100])>.075)
for i in range(76):
    start=rng.choice(active)
    length=rng.integers(260,1040)
    piece=tread[start:start+length]*np.hanning(length)
    pos=rng.integers(0,n-len(piece))
    grain[pos:pos+len(piece)]+=piece*(.13+.34*rng.random())
overlap=round(.065*RATE)
blend=np.linspace(0,1,overlap)
grain[-overlap:]=grain[-overlap:]*(1-blend)+grain[:overlap]*blend
add("skid",grain[overlap:])
# Shale gives a hard heel tick with loose chips. Straw gives a brushed,
# two-part contact. Vary the underlying recordings as the feet alternate.
for i, start in enumerate([.076,.785,1.458,3.034]):
    pitch=[1.02,.94,1.10,.98][i]
    stalks=take("grass",start,.285,pitch)
    leaves=take("leaves02" if i%2 else "leaves01",.015 if i%2 else .13,.19,pitch)
    heel=take("stone01",.020,.18,pitch)
    gravel=take("boot",[.073,.828,1.528,2.195][i],.225,pitch)
    add("grassWalk"+str(i),layer((0,.84,stalks),(.020,.33,leaves)))
    add("grassRun"+str(i),layer((0,.86,stalks),(.005,.36,weight(.11,160,76)),(.029,.52,leaves)))
    add("rockWalk"+str(i),layer((0,.92,heel),(.017,.42,gravel)))
    add("rockRun"+str(i),layer((0,.86,heel),(.004,.29,weight(.103,192,82)),(.022,.67,gravel)))
add("dirtPush",layer((0,.83,take("run",.407,.22,.91)),(.055,.22,take("boot",.828,.102,1.31))))
add("grassPush",layer((0,.74,take("grass",.785,.26,1.07)),(.041,.47,take("leaves01",.12,.22,1.10))))
add("rockPush",layer((0,.95,take("stone01",.020,.19,1.08)),(.037,.56,take("gravel",.13,.18,1.07))))
add("dirtHit",layer((0,.93,take("run",13.122,.25,.86)),(.021,.24,take("run",6.27,.17,1.22))))
add("grassHit",layer((0,.84,take("grass",.078,.25,.89)),(.028,.56,take("leaves02",.015,.34,.90))))
add("rockHit",layer((0,.91,take("stone01",.015,.23,.79)),(.022,.65,take("gravel",.13,.32,.94)),
                    (.081,.16,take("stone01",.03,.105,1.51))))
# Stretch the friction portion of each recording by overlapping short tapered
# grains. Wrapping the grains over the loop boundary avoids a repeated heel hit.
def drag(bed, grains, spacing):
    out=bed.copy()
    for pos in range(0,len(bed),spacing):
        clip=grains[rng.integers(len(grains))]
        length=rng.integers(round(.038*RATE),round(.094*RATE))
        start=rng.integers(0,len(clip)-length)
        part=clip[start:start+length]*np.hanning(length)
        indices=(pos+rng.integers(spacing)+np.arange(length))%len(bed)
        out[indices]+=part*(.34+.68*rng.random())
    return out
grass_grains=[take("leaves02",.04,.35),take("leaves01",.10,.25),take("grass",.81,.28)]
shale_grains=[take("gravel",.10,.40),take("stone01",.035,.18,1.14)]
rough=rng.normal(0,1,n)
stone_tone=np.fft.irfft(np.fft.rfft(rough)*(freq/(freq+850))**3/(1+(freq/5100)**3),n=n)
stone_tone*=.14+.12*np.sin(2*np.pi*7*np.arange(n)/n)**2
add("skidRock",drag(stone_tone,shale_grains,round(.016*RATE)))
add("skidGrass",drag(np.zeros(n),grass_grains,round(.012*RATE)))
# Short macaque coos open into harsher, two-register alarm barks. Rearticulate
# each syllable and blend a recorded throat breath beneath the voiced harmonics.
for attacking in (False, True):
    for take_id in range(5):
        notes = []
        time = .018
        for j in range(2 + take_id % 3):
            length = (.16 if attacking else .22) + .024*((take_id+j)%3)
            t = np.arange(round(length*RATE))/RATE
            u = t/length
            pitch = (365 if attacking else 285) + 24*take_id + 28*j
            frequency = pitch*(.84+.45*np.sin(np.pi*u)-.23*u+.025*np.sin(34*u))
            phase = 2*np.pi*np.cumsum(frequency)/RATE
            envelope = np.sin(np.pi*u)**(1.45 if attacking else 2)
            voiced = (np.sin(phase)+.46*np.sin(2*phase)+.21*np.sin(3*phase))*(.83+.17*np.sin(phase*.5))
            notes.append((time, .8 if j == 0 else .61, voiced*envelope))
            notes.append((time+.018,.15,take("throat",.07+.06*take_id,length,1.85,.02,.05)))
            time += length + (.03 if attacking else .065)
        family = "Attack" if attacking else "Stalk"
        add("monkey"+family+str(take_id),layer(*notes))

# The sentinel's low jackal calls layer a narrow canid bark over a deeper chest resonance.
for family in ("Stalk","Attack"):
    for variation, gesture in enumerate(gestures[family]):
        phrasing("jackal","dog",.67,[.15,.38,.58,.87,1.02,1.22,1.35],"bull",family,variation,gesture)
add("bowDraw",layer((0,.55,take("creak2",0,.40,.69,.08,.12)),(.03,.24,take("beltHandle2",0,.19,.78))))
t=np.arange(round(.43*RATE))/RATE
string=np.sin(2*np.pi*(96*t+3*(1-np.exp(-23*t))))+.43*np.sin(2*np.pi*271*t)
string*=np.minimum(1,t/.004)*np.exp(-11*t)
add("bowLoose",layer((0,.79,string),(.015,.36,take("swish",.04,.26,1.52))))
add("greatarrowHit",layer((0,.72,take("chop",0,.18,.85)),
                         (.012,.55,weight(.24,122,47))))

# An original fairy utterance, "hé-li? ti va, shalú!" A pitched throat
# supplies the harmonics; moving vowel resonances and breath shape the syllables.
def fairy_syllable(duration, pitches, vowels, breath):
    t = np.arange(round(duration*RATE))/RATE
    u = t/duration
    pitch = np.interp(u, [0, .46, 1], pitches) * (1 + .012*np.sin(2*np.pi*6*t))
    phase = 2*np.pi*np.cumsum(pitch)/RATE
    formants = {"e": (570, 2330, 3180), "i": (350, 2740, 3380),
                "a": (880, 1650, 3010), "u": (390, 1050, 2660), "o": (530, 1130, 2850)}
    glide = np.clip((u-.10)/.65, 0, 1)
    centers = [a+(b-a)*glide for a,b in zip(formants[vowels[0]], formants[vowels[1]])]
    voiced = np.zeros(len(t))
    for k in range(1, 18):
        harmonic = k*pitch
        gain = .30/k**1.5
        for center,width,level in zip(centers, (155,205,255), (1,.64,.30)):
            gain = gain + level/k**.63*np.exp(-.5*((harmonic-center)/width)**2)
        voiced += gain*np.sin(k*phase)
    onset,frequency,level = breath
    noise = rng.normal(size=len(t))
    freq = np.fft.rfftfreq(len(t), 1/RATE)
    hiss = np.fft.irfft(np.fft.rfft(noise)*np.exp(-.5*((freq-frequency)/900)**2), n=len(t))
    envelope = np.minimum(t/.012,1) * np.minimum((duration-t)/.040,1)
    return envelope*(voiced*np.clip(t/onset,0,1) + level*hiss*np.exp(-2*t/onset))

phrase = [
    (0,    .76, .19, (322,390,370), "ae", (.036,2500,.17)),
    (.17,  .91, .27, (351,415,441), "ei", (.024,1400,.08)),
    (.56,  .66, .11, (391,358,345), "ii", (.021,5500,.41)),
    (.67,  .82, .18, (326,352,331), "oa", (.027,1800,.15)),
    (.88,  .83, .20, (325,389,361), "ea", (.062,4100,.52)),
    (1.07, .94, .32, (364,349,280), "ou", (.029,1700,.09)),
]
def fairy_line(name, syllables):
    voice = layer(*[(start,volume,fairy_syllable(length,pitches,vowels,breath))
                    for start,volume,length,pitches,vowels,breath in syllables])
    add(name, layer((0,1,voice),(.032,.06,voice)))

fairy_line("fairyInvite", phrase)
# Clipped rising warning, descending sigh of relief, and a longer explanation.
fairy_line("fairyAlert", [
    (0,    .89, .12, (355,450,480), "ai", (.024,4900,.40)),
    (.19,  .94, .19, (403,472,445), "ea", (.023,1900,.12)),
    (.37,  .73, .17, (417,391,350), "io", (.040,4500,.29)),
])
fairy_line("fairyRelief", [
    (0,    .72, .23, (330,395,380), "oe", (.040,2100,.19)),
    (.26,  .79, .14, (366,348,324), "ia", (.025,3300,.21)),
    (.39,  .60, .31, (330,301,263), "au", (.035,1700,.11)),
])
fairy_line("fairyExplain", [
    (0,    .70, .17, (309,361,353), "ei", (.031,2700,.23)),
    (.16,  .77, .25, (351,398,362), "oa", (.020,1900,.09)),
    (.53,  .68, .13, (330,345,332), "iu", (.029,4600,.36)),
    (.66,  .79, .19, (321,369,381), "ae", (.026,2100,.18)),
    (.88,  .60, .12, (378,358,337), "ei", (.023,3900,.32)),
    (1.01, .72, .24, (340,311,284), "ou", (.030,1600,.11)),
])

# A short bark, a clenched bellow and a sustained roar. Keep the recorded
# consonant and exhausted release, shortening only the steady held vowel.
war_voices = {
    "warBark": "623/623441_13749321", "kinglyYell": "623/623449_13749321",
    "warCry": "621/621343_13749321",
}
for name, asset in war_voices.items():
    waves[name] = pcm(download(name+".mp3", "https://cdn.freesound.org/previews/"+asset+"-hq.mp3"))
giants = zipfile.ZipFile(io.BytesIO(download("ogre-rpg.zip",
    "https://opengameart.org/sites/default/files/rpg_sound_pack.zip")))


def bellow(name, onset, release, duration):
    voice = waves[name]
    start, end = (round(t*RATE) for t in onset)
    vowel = voice[start:end]
    if release:
        start, end = (round(t*RATE) for t in release)
        tail = voice[start:end]
        overlap = round(.070*RATE)
        blend = np.linspace(0, 1, overlap)
        vowel = np.concatenate((vowel[:-overlap], (1-blend)*vowel[-overlap:]+blend*tail[:overlap], tail[overlap:]))
    # Open the throat into the accented vowel, then drop in register as the
    # breath runs out. Moving along the recording also lowers its formants.
    t = np.linspace(0, 1, round(duration*RATE))
    phase = np.cumsum(np.interp(t, [0,.14,.36,.74,1], [.90,1.10,1.06,.97,.77]))
    phase = (phase-phase[0])*(len(vowel)-1)/(phase[-1]-phase[0])
    return np.interp(phase, np.arange(len(vowel)), vowel)


for tier, (name, onset, release, duration, giant_id, rasp, rasp_start) in enumerate([
    ("warBark", (.263, .569), None, .70, 4, "throat", .08),
    ("kinglyYell", (.48, .86), (3.64, 3.935), 1.24, 5, "lion", 11.98),
    ("warCry", (.96, 1.44), (4.45, 4.875), 1.72, 2, "lion", 19.49),
], 1):
    voice = bellow(name, onset, release, duration)
    voice /= np.max(np.abs(voice))
    # Let the underlying snarl follow the actor's breath and pauses so the
    # layers come from one throat. Keep the rasp audible above a phone's bass cutoff.
    rms_window = np.ones(round(.032*RATE))
    pressure = np.sqrt(np.convolve(voice**2, rms_window / len(rms_window), mode="same"))
    pressure = np.minimum(1, pressure/max(np.percentile(pressure, 85), .001))
    chest = pcm(giants.read(f"RPG Sound Pack/NPC/giant/giant{giant_id}.wav"),
                "highpass=f=65,lowpass=f=1550")
    chest = np.interp(np.linspace(0,len(chest)-1,len(voice)), np.arange(len(chest)), chest)
    fry = waves[rasp][round(rasp_start*RATE):round(rasp_start*RATE)+len(voice)]
    freq = np.fft.rfftfreq(len(voice), 1/RATE)
    grit_band = freq**2/(freq**2+440**2) * 2100**2/(freq**2+2100**2)
    fry = np.fft.irfft(np.fft.rfft(fry)*grit_band, n=len(voice))
    call = voice + pressure*(.62*chest/np.max(np.abs(chest)) + (.18+.07*tier)*fry/np.max(np.abs(fry)))
    call = np.tanh(1.65*call)
    db = np.interp(freq, [0,55,100,260,460,920,1700,3400,8000], [-35,-6,3,2,-1,2,-1,-5,-15])
    call = np.fft.irfft(np.fft.rfft(call)*10**(db/20), n=len(call))
    t = np.arange(len(call))/RATE
    call *= np.minimum(t/.012, 1)*np.minimum((duration-t)/.058, 1)
    add("rageYell"+str(tier), call)

bank = np.concatenate(chunks).astype("<f4")
subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "f32le", "-ar", str(RATE), "-ac", "1",
                "-i", "pipe:0", "-map_metadata", "-1", "-c:a", "libmp3lame", "-q:a", "4",
                str(ASSETS / "combat-foley.mp3")], input=bank.tobytes(), check=True)
lines = [f"  {json.dumps(name)}: {json.dumps(bounds)}" for name, bounds in cues.items()]
(ASSETS / "combat-foley.json").write_text("{\n" + ",\n".join(lines) + "\n}\n")
