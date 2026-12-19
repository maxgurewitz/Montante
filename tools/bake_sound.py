"""Rebuild the mono combat and meadow sound banks with Python, NumPy and ffmpeg.

Usage: python3 tools/bake_sound.py [source-cache-directory]
Only the compressed banks and their cue sheets are shipped to browsers.
"""
import io
import json
from pathlib import Path
import subprocess
import sys
import zipfile

import numpy as np

CACHE = Path(sys.argv[1]) if len(sys.argv) > 1 else Path.home() / ".cache" / "montante-foley"
ASSETS = Path(__file__).resolve().parents[1] / "src"
RATE = 32000
SOURCES = {
    "grass": "521/521587_9395330", "boot": "521/521588_9395330", "run": "264/264469_1042839",
    "swish": "802/802462_5287430", "body": "503/503277_2247456",
    "branch": "354/354103_6544544", "lion": "488/488348_10507382",
    "reptile": "527/527844_11431915", "dog": "270/270590_3094998",
    "throat": "483/483816_9961300", "bull": "827/827111_15895934",
    "hyena": "680/680846_9938123", "ram": "784/784193_2479206", "snake": "706/706977_14781925",
    "filmEfforts": "481/481737_2524442",
    "low1": "700/700378_13818935", "low2": "700/700379_13818935",
    "deepLow": "59/59245_91975", "groan": "457/457449_8605152", "wounded": "567/567988_12744684",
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


def band_noise(random, time, low, high):
    frequencies = np.fft.rfftfreq(len(time), 1/RATE)
    spectrum = np.fft.rfft(random.normal(size=len(time)))
    band = (frequencies / (frequencies + low))**2 / (1 + (frequencies/high)**4)
    noise = np.fft.irfft(spectrum * band, n=len(time))
    return noise / np.sqrt(np.mean(noise**2))


def add(name, sample, *, clean_peak=None):
    start = sum(map(len, chunks))
    peak = np.max(np.abs(sample))
    assert peak > .01
    # Only round off the loudest transients; retain the space between footfalls.
    mastered = np.tanh(sample*1.25/peak)*.88 if clean_peak is None else sample*(clean_peak/peak)
    chunks.extend([mastered, np.zeros(round(.060*RATE))])
    cues[name] = [round(start/RATE, 5), round(len(sample)/RATE, 5)]


CACHE.mkdir(parents=True, exist_ok=True)
waves = {name: pcm(download(name+".mp3", "https://cdn.freesound.org/previews/"+asset+"-hq.mp3"))
         for name, asset in SOURCES.items()}
waves["jackal"] = pcm(download("jackal.ogg", "https://upload.wikimedia.org/wikipedia/commons/1/1a/Jackal.ogg"),
                      "highpass=f=170,afftdn=nf=-32,lowpass=f=5500")
# NPS, Grand Teton. Remove wind and low rumble before lowering the calls.
waves["raven"] = pcm(download("raven.mp3",
    "https://www.nps.gov/nps-audiovideo/legacy/mp3/nri/avElement/nri-CommonRavenGRTE.mp3"),
    "highpass=f=365,highpass=f=345,lowpass=f=6500")
pack = zipfile.ZipFile(io.BytesIO(download("rpg.zip", "https://opengameart.org/sites/default/files/RPGsounds_Kenney.zip")))
for name in ["beltHandle2", "cloth1", "cloth2", "cloth3", "cloth4", "dropLeather", "chop", "metalClick", "doorClose_2", "knifeSlice", "knifeSlice2", "creak2", "handleSmallLeather",
             "handleSmallLeather2", "clothBelt2", "drawKnife2", "metalPot2", "handleCoins", "metalLatch"]:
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
# A short pressure transient under the edge, then a rough wet pull as it exits.
for i, pitch in enumerate([1.04, .93, 1.12]):
    random = np.random.default_rng(631+i)
    edge = take("knifeSlice" if i == 1 else "knifeSlice2", 0, .23, pitch, .004, .040)
    t = np.arange(len(edge))/RATE
    tear = band_noise(random, t, 1650, 7100)
    grain = np.zeros_like(t)
    for onset in np.sort(random.uniform(.012, .108, size=8)):
        age = np.maximum(0, t-onset)
        grain += random.uniform(.12,.40) * (1-np.exp(-age/.001)) * np.exp(-age/.007)
    shear = tear * ((1-np.exp(-t/.002))*np.exp(-t/.024) + grain)
    pull = band_noise(random, t, 260, 1500) * grain
    contact = take("body", [.329, 3.457, 5.10][i], .093, .95+.06*i, .002, .028)
    add("cut"+str(i), layer((0, .56, contact), (0, .56, weight(.093,244-16*i,98)),
                            (0, .57, shear), (0, .46, pull), (0, .43, edge*np.exp(-t/.10))))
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


def pitched_note(name, start, duration, pitches, attack=.025, release=.09):
    # Resample along a pitch contour rather than shifting the entire clip.
    # Keep the cracking voice and the breath at the end of a bellow.
    t = np.arange(round(duration*RATE))/RATE
    speed = np.interp(t/duration, np.linspace(0, 1, len(pitches)), pitches)
    cursor = np.cumsum(speed)-speed[0]
    first = round(start*RATE)
    body = waves[name][first:first+int(cursor[-1])+2]
    note = np.interp(cursor, np.arange(len(body)), body)
    envelope = np.minimum(1, t/attack)*np.minimum(1, (duration-t)/release)
    return note*envelope/np.max(np.abs(note))


# Keep one continuous cattle take in front. The slower human voice catches
# inside the vowel, then frays as the animal runs out of breath.
def bull_cue(family, i, low, human, delay, level):
    # Follow the cattle envelope so a strained onset never sounds like
    # a second, separately shouting character. Let some breath trail off.
    strain = np.pad(human, (round(delay*RATE), 0))
    length = max(len(low), len(strain))
    low = np.pad(low, (0, length-len(low)))
    strain = np.pad(strain, (0, length-len(strain)))
    energy = np.sqrt(np.convolve(low**2, np.ones(800)/800, mode="same"))
    strain *= level * (.18+.82*np.sqrt(energy/energy.max()))
    # Tame the nasal upper harmonics of the recordings before mixing.
    hz = np.fft.rfftfreq(length, 1/RATE)
    gain = 1 - .57*np.exp(-.5*((hz-730)/280)**2)
    low = np.fft.irfft(np.fft.rfft(low)*gain, n=length)
    voice = low + strain
    peak = min(.84, .224*np.max(np.abs(voice))/np.sqrt(np.mean(voice**2)))
    add("bull"+family+str(i), voice, clean_peak=peak)


# Source time at the nasal onset and at the open vowel, and relative pitch.
lows = [
    ("low1", .28, .68, .69),
    ("deepLow", .02, .32, .88),
    ("low2", .72, 1.12, .68),
    ("deepLow", .11, .49, .75),
    ("low2", .94, 1.42, .63),
]
cries = [6.52, 36.78, 41.07, .30, 26.70]
gasps = [57.89, 58.24, 58.53, 62.74, 62.21]
for i, (name, start, vowel, rate) in enumerate(lows):
    def low(at, length, contour, rise, fall):
        return pitched_note(name, at, length, np.array(contour)*rate, rise, fall)

    # Quiet, closed-mouth lowing. Open earlier in the warning so the rise
    # is audible before the live attack interrupts it at the release frame.
    stalk = low(start, [1.66,1.48,1.83,1.72,1.54][i], [.97,1.04,.87,.75], .14, .32)
    bull_cue("Stalk", i, stalk, pitched_note("groan", .05*i, 1.53,
             [.76,.84,.66], .21,.44), .06,.25)
    warning = low(start+.07, 1.38, [.95,1.03,1.07,1.02], .09,.22)
    bull_cue("Warning", i, warning, pitched_note("wounded", cries[i], 1.05,
             [.54,.64,.70], .18,.19), .22,.29)

    # Use the lower, breathier take for quick tosses and hits. The
    # pitch falls as the grunt gives way to an exhale.
    attack = pitched_note("deepLow", [.12,.19,.34,.08,.25][i],
             [.76,.72,.84,.79,.68][i], [1.04,.86,.74,.64], .026,.23)
    grunt = pitched_note("wounded", gasps[i], .49, [.56,.56,.50], .015,.14)
    breath = pitched_note("filmEfforts", [1.58,2.22,1.60,2.24,1.62][i], .44, [.63,.56], .048,.18)
    bull_cue("Attack", i, attack, layer((0,1,grunt),(.15,1.45,breath)), .075,.24)

    charge = low(vowel-.24, [1.34,1.22,1.48,1.37,1.19][i], [1.02,1.09,1.06,.93,.76], .05,.28)
    bull_cue("Charge", i, charge, pitched_note("wounded", cries[(i+2)%5], 1.16,
             [.58,.65,.57], .14,.25), .10,.31)

    hurt = pitched_note("deepLow", [.94,.29,.80,.15,1.10][i], .52,
             np.array([1,.92,.72])*[.97,1.03,.89,1.10,.94][i], .028,.24)
    gasp = pitched_note("wounded", gasps[(i+2)%5], .44, [.61,.54,.52], .013,.17)
    breath = pitched_note("filmEfforts", 1.59+.012*i, .46, [.64,.55], .017,.16)
    bull_cue("Hurt", i, hurt, layer((0,1,gasp),(.046,1.6,breath)), 0,.32)

    dying = low(start+.035, 2.14, [1.19,1.07,.87,.69,.58], .055,.48)
    bull_cue("Death", i, dying, pitched_note("wounded", cries[(i+3)%5]+.06, 2.26,
             [.75,.66,.56,.48], .26,.46), .10,.47)

    # The two halves of the hoof land just apart. Ground contact is mixed
    # separately at runtime so the same hoof sounds different on gravel.
    pitch = [.88,.94,.85,.99,.92][i]
    gap = [.021,.017,.026,.019,.023][i]
    add("bullHoof"+str(i),layer((0,.73,take("stone01",.018,.13,pitch*.79)),
        (gap,.52,take("boot",[.073,.828,1.528,2.195,.828][i],.153,pitch*.76)),
        (.006,.78,weight(.23,168+4*i,59+2*i)), (gap,.23,weight(.13,286,119))))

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

# A breathy human onset opens into a broken jackal call. The rasp and
# pitched cry share one pressure contour, so the vowel breaks with the growl.
howls = [1.43, 3.89, 6.79, 8.27, 10.76]
yelps = [.14, 4.25, 6.21, 7.03, 11.26]
efforts = [.57, 1.33, 5.68, 8.43, 11.35]


def jackal_note(i, length, contour, throat, effort, rise=.018, fall=.12, short=False):
    t = np.arange(round(length*RATE))/RATE
    start = (yelps if short else howls)[i]
    cry = pitched_note("jackal", start, length, contour, rise, fall)
    growl = pitched_note("throat", .055+.033*i, length, [.73, .58, .48], rise, fall)
    human = pitched_note("filmEfforts", efforts[(i+2)%5], length, [.81,.71,.64], rise, fall)
    # Follow the throat's amplitude with a short sliding RMS. The howl
    # comes through on exhalation and frays at the end of each syllable.
    energy = np.sqrt(np.convolve(growl**2, np.ones(488)/488, mode="same"))
    flutter = np.sin(2*np.pi*((25+1.3*i)*t+2*t*t))
    air = (.46+1.7*energy)*(.85+.15*flutter)
    opening = np.interp(t/length,[0,.12,.42,.79,1],[.11,.57,1,.83,.19])
    return cry*air*opening + throat*growl + effort*human*(1-.58*t/length)


def jackal_cue(family, i, *parts):
    voice = np.tanh(1.57*layer(*parts))
    peak = min(.89, .193*np.max(np.abs(voice))/np.sqrt(np.mean(voice**2)))
    add("jackal"+family+str(i), voice, clean_peak=peak)


for i in range(5):
    j = (i+3)%5
    # A short catch, then a wavering open vowel. Leave room for the draw.
    answer = jackal_note(i, [.82,.65,1.08,.88,.97][i], [.34,.63,.67,.52,.28], .46, .30, .085, .24)
    bark = jackal_note(j, .26, [.49,.79,.50], .44, .56, .018, .074, True)
    jackal_cue("Stalk", i, (0,.68,bark), ([.32,.40,.23,.29,.15][i],1,answer))

    # Sharp backhand, longer rising warning before the foot comes down.
    strike = jackal_note(i,.48,[.58,.83,.61,.31],.55,.91,.012,.14,True)
    jackal_cue("Attack", i, (0,.91,strike), (.21+.018*i,.57,bark))
    roar = jackal_note(i,.82,[.32,.42,.68,.79,.41],.75,.72,.13,.17)
    jackal_cue("Stomp", i, (0,.85,roar), (.46,.92,strike))

    # From .39 of a draw to release is 1.273 seconds. Let the effort
    # tighten in two stages and decay just before the cord snaps.
    effort = pitched_note("filmEfforts", [8.41,11.38,5.68,8.51,11.50][i],
                          1.22,[.61,.68,.80,.78],.11,.14)
    strain = jackal_note(i,.86,[.29,.43,.47,.66,.60],.46,.12,.21,.095)
    jackal_cue("Strain", i, (0,.68,effort), (.14,.33,bark), (.39,.98,strain))

    pain = jackal_note(j,.42,[.77,1.01,.72,.39],.31,.95,.006,.13,True)
    jackal_cue("Hurt", i, (0,1,pain),(.19,.46,pitched_note("throat",.08,.26,[1.09,.75])))
    collapse = jackal_note(i,1.13,[.61,.73,.54,.34,.22],.42,.56,.04,.30)
    breath = pitched_note("throat",.12,.71,[.70,.46,.34],.05,.29)
    jackal_cue("Death", i, (0,.78,pain),(.12,1,collapse),(.81+.044*i,.48,breath))

# Stave fibers slip in short, irregular clusters as load increases. Short
# damped wood resonances and string rubbing roll off before the arrow snaps.
def stave_draw(variant):
    random = np.random.default_rng(8201+variant)
    time = np.arange(round(2.12*RATE))/RATE
    progress = time/time[-1]
    pull = np.interp(progress, [0,.09,.31,.44,.62,.78,.94,1], [0,.22,.85,.48,1,.50,.24,0])
    noise = np.fft.rfft(random.normal(size=len(time)))
    hz = np.fft.rfftfreq(len(time), 1/RATE)
    friction = np.fft.irfft(noise*(hz/(hz+1050))**2/(1+(hz/3700)**4), n=len(time))
    stave = .12*friction*pull
    onset = .075
    while onset < 1.98:
        strain = onset/2.12
        for _ in range(random.integers(2,6)):
            t = np.arange(round(.045*RATE))/RATE
            pitch = random.uniform(.82,1.19)*(.86+.26*strain)
            tick = sum(amp*np.sin(2*np.pi*f*pitch*t)*np.exp(-d*t)
                       for f,amp,d in [(245,.42,105),(533,.26,148),(1270,.13,230)])
            start = round(onset*RATE)
            stave[start:start+len(t)] += tick*pull[start]*random.uniform(.33,1)
            onset += random.uniform(.006,.017)
        onset += random.uniform(.040,.105)
    return layer((0,1,stave), (0,.12,take("handleSmallLeather",0,.27,.87,.04,.10)))

for i in range(3):
    add("staveDraw"+str(i), stave_draw(i), clean_peak=.73)
t=np.arange(round(.43*RATE))/RATE
string=np.sin(2*np.pi*(96*t+3*(1-np.exp(-23*t))))+.43*np.sin(2*np.pi*271*t)
string*=np.minimum(1,t/.004)*np.exp(-11*t)
add("bowLoose",layer((0,.79,string),(.015,.36,take("swish",.04,.26,1.52))))
add("greatarrowHit",layer((0,.72,take("chop",0,.18,.85)),
                         (.012,.55,weight(.24,122,47))))

# Whole exertions from one performance, with the original breath, pitch and
# release. The second builds under strain and the third opens into a shout.
for tier, (start, end, peak) in enumerate([
    (1.32, 1.88, .78),
    (11.40, 12.30, .82),
    (5.68, 6.48, .84),
], 1):
    voice = take("filmEfforts", start, end-start, attack=.012, release=.045)
    add("rageYell"+str(tier), voice, clean_peak=peak)

add("cinderThrow", layer(
    (0, .55, take("cloth2", .015, .10, 1.16, attack=.010, release=.038)),
    (.014, .38, take("swish", .025, .17, 1.22, attack=.020, release=.055)),
), clean_peak=.62)


for variant in range(2):
    random = np.random.default_rng(2454 + variant)
    duration = .76 + .06*variant
    t = np.arange(round(duration*RATE))/RATE
    crack = band_noise(random, t, 800, 5600) * np.exp(-t/.024)
    roar = band_noise(random, t, 140, 1500) * np.exp(-t/(.115 + .012*variant))
    # Give the falling pressure pulse upper harmonics that carry on phone speakers.
    phase = 2*np.pi*((54 + 4*variant)*t + 4.6*(1-np.exp(-22*t)))
    boom = (np.sin(phase) + .40*np.sin(2*phase) + .19*np.sin(3*phase)) * np.exp(-t/.15)
    blast = np.tanh((1.45*crack + .96*roar + 1.18*boom) * np.minimum(1, t/.0012))
    blast *= np.minimum(1, (duration-t)/.06)
    add("cinderBlast"+str(variant), layer(
        (0, 1, blast),
        (.11 + .03*variant, .18, take("gravel", .12, .24, .94, release=.09)),
    ), clean_peak=.93)

# Air piles up ahead of the passing blade. The bright edge peaks first,
# followed by a lower, broader wake on the far side of the listener.
for i, (crest, duration, pitch) in enumerate([(.065,.25,.89), (.052,.21,1.09), (.078,.29,.78)]):
    random = np.random.default_rng(918+i)
    t = np.arange(round(duration*RATE))/RATE
    distance = t-crest
    edge = np.exp(-.5*(distance / np.where(distance<0,.020,.033))**2)
    wake = np.exp(-.5*((distance-.016) / np.where(distance<.016,.027,.058))**2)
    air_body = band_noise(random,t,70,530)*wake
    air_edge = band_noise(random,t,620,3200)*edge
    swish = take("swish",.035,.18,pitch,.014,.044)
    pass_by = .62*air_body + .34*air_edge
    pass_by *= np.minimum(t/.014,1)*np.minimum((duration-t)/.032,1)
    add("bladePass"+str(i), layer((0,1,pass_by), (.008,.42,swish)))

# A heavy folded edge lands first. The loose weave flaps and skims the earth
# as the keeper starts pushing the roller away.
add("canvasPlace", layer(
    (0, .82, take("dropLeather", 0, .22, .83)),
    (.008, .32, weight(.13, 157, 79)),
    (.037, .83, take("cloth1", .012, .38, .83)),
    (.30, .40, take("cloth3", .05, .29, .95, .035, .09)),
    (.52, .21, take("cloth2", .02, .17, 1.07, .02, .08)),
))
# The outer sleeve brushes the roll, then the last folds disappear into
# the coat. Filter that last push as if heard through a layer of wool.
pocket = take("cloth3", .014, .29, .78)
kernel = np.exp(-2*np.pi*1150*np.arange(48)/RATE)
pocket = np.convolve(pocket, kernel/kernel.sum(), mode="full")
add("canvasStow", layer(
    (0, .66, take("cloth4", 0, .24, 1.07, .01, .07)),
    (.12, .85, pocket),
    (.30, .30, take("handleSmallLeather", .012, .14, .82, .025, .06)),
))

# Soft hide pulling past a heel, plated fingers flexing, and an open gold cuff
# pressing closed. The last contact in each take lands at the end of the press.
add("fitMoccasin", layer((0, .58, take("cloth3", .02, .24, .93, .022, .062)),
                         (.12, .81, take("handleSmallLeather2", 0, .16, .76)),
                         (.29, .44, take("dropLeather", .018, .14, .81))))
add("fitGlove", layer((0, .93, take("handleSmallLeather", 0, .19, .79)),
                      (.13, .55, take("clothBelt2", .075, .20, 1.14)),
                      (.28, .50, take("metalClick", .025, .11, 1.32))))
add("fitCuff", layer((0, .44, take("cloth4", .016, .17, .94)),
                     (.16, .54, take("handleCoins", .08, .15, 1.05)),
                     (.29, .74, take("metalLatch", 0, .13, 1.18))))

# Two separate movements of the mantle: the vanes fan past the shoulder
# and the small clasp closes once the cloth has settled.
add("fitFeathers", layer((0, .44, take("cloth1", .03, .35, .89, .065, .10)),
                         (.08, .74, take("leaves01", .04, .34, 1.25, .07, .10)),
                         (.26, .52, take("cloth3", .025, .32, .88, .035, .11))))
add("fitClasp", layer((0, .79, take("metalLatch", 0, .13, 1.38)),
                      (.047, .30, take("clothBelt2", .17, .16, .99))))

# Short, hollow contacts as the hanging pots knock together. The cord pull
# at the hip is a separate, dry sound with the pots already under tension.
add("fitPots", layer((0, .72, take("metalPot2", .007, .12, .73)),
                     (.087, .56, take("metalPot2", .028, .09, .85)),
                     (.19, .34, take("metalPot2", .018, .10, .68)),
                     (.012, .30, take("clothBelt2", .09, .24, .83))))
add("fitCord", layer((0, .84, take("clothBelt2", .02, .26, .95)),
                     (.19, .60, take("beltHandle2", .014, .14, .85))))

# A crystal pressed into its setting has a brief high resonance. The blade
# extension makes a longer sliding steel sound followed by a blunt socket stop.
t = np.arange(round(.36*RATE))/RATE
crystal = sum(amp*np.sin(2*np.pi*hz*t)*np.exp(-t/decay)
              for hz, amp, decay in [(1247, 1, .073), (2370, .34, .094), (3431, .19, .045)])
crystal *= np.minimum(1,t/.006)*np.minimum(1,(.36-t)/.025)
add("fitGem", layer((0, .42, take("handleSmallLeather2", .012, .09, 1.05)),
                    (.067, .70, take("metalClick", .015, .09, 1.43)), (.07, .48, crystal)))
add("fitSteelSlide", layer((0, .87, take("drawKnife2", .01, .31, .72, .033, .09)),
                           (.19, .45, take("knifeSlice2", .025, .19, .67, .06, .07))))
add("fitSteelSeat", layer((0, .87, take("metalLatch", 0, .13, .73)),
                          (.005, .36, weight(.12, 243, 112)),
                          (.016, .34, take("metalClick", .055, .22, .85, .008, .08))))

# A bird's broken caw and a human exertion share one pitch contour and
# breath. Match their onsets and let the rasp follow the actor's syllables.
def vulture_note(bird, effort, length, pitch, fall):
    t = np.arange(round(RATE*length))/RATE
    u = t/length
    speed = pitch*np.interp(u, [0,.16,.44,.76,1], [.80,1.08,1,.53+.44*fall,fall])
    cursor = (np.cumsum(speed)-speed[0])/RATE

    def bend(source, onset, rate):
        samples = waves[source]
        positions = (onset+rate*cursor)*RATE
        first, end = int(positions[0]), int(positions[-1])+2
        signal = np.interp(positions-first, np.arange(end-first), samples[first:end])
        return signal/np.max(np.abs(signal))

    caw = bend("raven", [.405,1.717,3.447,4.524][bird], 1)
    # Constricted catches, then the open vowels from the longer efforts.
    human = bend("filmEfforts", [.592,1.344,5.69,8.475,11.693][effort], 1.08)
    throat = bend("throat", .085+.041*bird, .95)
    # Couple the two voices over short windows, preserving the human vowels
    # underneath the irregular breaks of the bird. Avoid two distinct onsets.
    def contour(x):
        hop = RATE//100
        power = np.add.reduceat(x*x, np.arange(0,len(x),hop))
        return np.interp(np.arange(len(x))/hop, np.arange(len(power)), (power/power.max())**.3)

    rasp = caw*(.33+.74*contour(human))
    body = human*(.57+.63*contour(caw))
    breath = np.sin(np.pi*u)**.65
    call = (.81*body + (.54+.41*u)*rasp + .26*throat*breath)
    edge = np.minimum(1,t/.021)*np.minimum(1,(length-t)/min(.17,.43*length))
    return np.tanh(1.6*call)*edge


# Onset, raven take, human take, duration, pitch, intensity. The warning
# gathers under the raised wings and cuts off before the separate acid jet.
vulture_phrases = {
    "Stalk": [
        [(0,0,0,.34,.96,.74),(.38,3,1,.41,.80,.58)],
        [(0,2,4,.76,.64,.82)],
        [(0,1,1,.28,1.02,.50),(.26,2,0,.29,.93,.79),(.60,0,1,.24,.85,.42)],
        [(0,3,3,.67,.71,.82),(.56,1,0,.32,.86,.40)],
        [(0,1,0,.42,.75,.66),(.48,2,4,.56,.78,.87)],
    ],
    "Attack": [
        [(0,3,1,.45,.68,.45),(.40,0,3,.87,.76,1)],
        [(0,1,4,.70,.61,.63),(.63,2,2,.61,.91,1)],
        [(0,0,0,.30,.87,.58),(.32,2,1,.31,.92,.64),(.62,3,3,.69,.86,1)],
        [(0,2,1,.44,.63,.49),(.36,1,2,.96,.66,1)],
        [(0,0,3,.64,.67,.70),(.62,3,0,.28,1,.71),(.85,1,4,.45,1.08,1)],
    ],
    "Hurt": [
        [(0,1,0,.33,1.19,1)], [(0,2,1,.39,1.08,1)],
        [(0,0,4,.46,1.12,1)], [(0,3,2,.42,1.22,1)],
        [(0,3,0,.21,1.18,1),(.19,1,1,.24,.96,.56)],
    ],
    "Death": [
        [(0,3,2,.78,.86,1),(.63,1,1,.45,.55,.39)],
        [(0,0,3,1.04,.68,1)], [(0,2,2,.94,.71,1)],
        [(0,1,3,.58,.98,1),(.50,3,0,.42,.65,.47)],
        [(0,2,4,.62,.86,1),(.46,0,1,.68,.51,.46)],
    ],
}
for family, variants in vulture_phrases.items():
    for i, notes in enumerate(variants):
        fall = .32 if family=="Death" else .69
        phrase = layer(*[(when, level, vulture_note(bird, effort, length, pitch, fall))
                         for when,bird,effort,length,pitch,level in notes])
        # Keep dense, sustained vowels level with the short broken caws
        # without flattening the dynamics within a phrase.
        rms = np.sqrt(np.mean(phrase**2))
        peak = min(.84, .22*np.max(np.abs(phrase))/rms)
        add("turkey-vulture"+family+str(i), phrase, clean_peak=peak)


def froth(rng, t, count, low, high):
    """Small, short-lived bubble resonances in a turbulent stream."""
    bubbles = np.zeros_like(t)
    for start in rng.integers(0, len(t), count):
        hz = np.exp(rng.uniform(np.log(low), np.log(high)))
        age = t[:min(len(t)-start, round(36*RATE/hz))]
        cycles = age*hz
        phase = 2*np.pi*cycles*(1 + .008*cycles)
        pop = np.sin(phase) * np.minimum(1, cycles*1.5) * np.exp(-cycles/6)
        bubbles[start:start+len(age)] += rng.uniform(.24, 1)*pop
    return bubbles / np.sqrt(np.mean(bubbles**2))


# A short glottal release opens into a wet jet. Pressure swells with the
# jaw pulse in poseVulture, then falls away after the last drop at 0.798s.
for i in range(2):
    rng = np.random.default_rng(8142+i)
    t = np.arange(round(.95*RATE))/RATE
    surge = .83 + .17*np.sin(t*41/2.35)
    throat = band_noise(rng, t, 130, 550)
    spray = band_noise(rng, t, 840, 4200)
    wet = froth(rng, t, 480, 260, 1700)
    pressure = np.minimum(1, t/.014) * np.minimum(1, (.95-t)/.19)**1.6
    jet = pressure * (surge*(.32*throat + .30*spray + .28*wet) +
                      np.exp(-t/.081)*(.64*throat + .36*wet))
    release = weight(.16, 202, 68)
    jet[:len(release)] += .48*release
    add("acidJet"+str(i), np.tanh(.95*jet), clean_peak=.85)

# Impact is short and local, leaving a fizz after the liquid has landed.
for i in range(3):
    rng = np.random.default_rng(8371+i)
    t = np.arange(round(.62*RATE))/RATE
    drops = froth(rng, t, 345, 460, 3000)
    slap = band_noise(rng, t, 270, 1480)*np.exp(-t/.035)
    fizz = band_noise(rng, t, 2900, 8800)
    sputter = np.interp(t, np.linspace(0, .62, 77), rng.uniform(.3, 1, 77))
    splash = slap + .52*drops*np.exp(-t/.112) + .48*fizz*sputter*np.exp(-t/.29)
    envelope = np.minimum(1, t/.003)*np.minimum(1, (.62-t)/.16)
    add("acidSplash"+str(i), np.tanh(.77*splash*envelope), clean_peak=.81)

def centipede_squeak(t, seed, final):
    """A pinched, voiced squeak above the dry stridulation."""
    u = t/(t[-1]+1/RATE)
    # Short sibilant onset, a scoop up into a held vowel, then a break.
    # Keep the glide coherent across many clicks so it reads as a voice.
    high = [1270, 1450, 1620, 1360, 1230, 1140, 1420][seed]
    if final:
        bend = np.interp(u,[0,.047,.12,.23,.29,.38,.50,.63,.70,.76,.89,.97,1],
                           [.35,.52,.92,.99,.64,.83,1.06,1.03,.71,1.02,1.13,1.08,.54])
    else:
        bend = np.interp(u,[0,.07,.14,.235,.34,.56,.73,.87,.96,1],
                           [.36,.4,.50,.85,1.01,.99,1.03,.95,.68,.44])
    vibrato = np.sin(2*np.pi*((12+seed*.94)*t+.25*np.sin(28*t)))
    pitch = high*bend*(1+.027*vibrato+.006*np.sin(303*t+seed))
    phase = 2*np.pi*np.cumsum(pitch)/RATE
    # A second, slightly detuned fold pulls in and out of lock under strain.
    companion = phase*1.017 + .57*np.sin(51*t)
    vowel = np.sin(phase)+.27*np.sin(companion)+.14*np.sin(.5*phase)
    for k in range(2,7):
        focus = np.exp(-((pitch*k-2680)/680)**2)
        vowel += (.46*focus+.15/k)*np.sin(k*phase+.27*k)
    gate = np.interp(u,[0,.045,.15,.28,.84,.98,1],[0,0,.49,1,.93,.38,0])
    return vowel*gate*(.88+.12*vibrato)


def centipede_cry(seed, length, contour, final=False):
    """Two chitin resonances driven by uneven trains of scraping clicks."""
    rng = np.random.default_rng(19015+seed)
    t = np.arange(round(length*RATE))/RATE
    u = t/length
    pitch = np.interp(u, np.linspace(0, 1, len(contour)), contour)
    knots = np.arange(0, length+.009, .009)
    pitch *= np.interp(t, knots, rng.uniform(.955,1.045,len(knots)))
    # A file scraping across a row of ridges gets quicker under pressure.
    # Each strike excites two different chitin resonances. Let them beat
    # against each other, then fray into a dry rattle as the cry gives out.
    rub = np.interp(u, [0, .15, .64, .9, 1], [33, 94, 67, 45, 19])
    rasp = np.zeros_like(t)
    for ratio, level in [(1, .94), (1.43, .45)]:
        flutter = np.interp(t, knots, rng.uniform(.78,1.22,len(knots)))
        phase = np.cumsum(rub*flutter*ratio)/RATE
        tooth = np.exp(-3.8*(phase % 1))
        carrier = np.cumsum(2*np.pi/RATE*ratio*pitch*(1+.24*(flutter-1)+.059*np.sin(phase*2*np.pi)))
        ring = np.sin(carrier)+.35*np.sin(2.06*carrier)+.18*np.sin(3.15*carrier)
        rasp += level*((.16+.78*tooth)*ring+.4*tooth*band_noise(rng,t,1550,6200))
    # A lower, fluttering throat follows the same gesture as the rasp.
    throat = np.cumsum(2*np.pi/RATE*pitch*.31)
    breath = .15*band_noise(rng,t,320,2300)+.13*band_noise(rng,t,2100,6100)
    voice = rasp + .17*np.sin(throat+1.34*np.sin(1.54*throat)) + breath
    chatter = np.cumsum(np.interp(t, knots, rng.uniform(8,41,len(knots))))/RATE
    trill = .37+.63*(.5+.5*np.sin(2*np.pi*chatter))**.74
    if final:
        # Two catches, then a last sustained push that breaks off at the burst.
        pressure = np.interp(u,[0,.06,.2,.29,.34,.44,.6,.7,.76,.93,1],
                              [.42,.94,.79,.19,.67,.86,.9,.37,1,.91,.8])
        # The final strain tightens into an uninterrupted shriek.
        trill += (1-trill)*np.interp(u,[0,.31,.47,.63,.71,.87,1],[0,0,.57,.18,0,.68,0])
    else:
        pressure = np.interp(u,[0,.1,.42,.76,1],[.46,1,.89,.6,.2])
    envelope = np.minimum(1,t/.012)*np.minimum(1,(length-t)/(.035 if final else .083))
    # Alternate raspier calls with much clearer, sustained squeals.
    amount = [.76, .47, .85, .79, .72, .62, .83][seed]
    squeak = centipede_squeak(t,seed,final)
    mix = (1-.84*amount)*np.tanh(voice*1.35)*trill + amount*squeak
    return np.tanh(1.2*mix)*pressure*envelope


for i, (length, contour) in enumerate([
    (.38, [850,1610,1730,1480,1390,760]),
    (.44, [1380,1580,1400,1840,1750,1080,630]),
    (.32, [1020,2070,1860,1490,790]),
    (.47, [730,1540,1660,1490,1020,1500,720]),
]):
    add("centipedeSqueal"+str(i), centipede_cry(i,length,contour), clean_peak=.69)

add("centipedeDeath", centipede_cry(4,1.82,
    [580,1250,1450,1490,1180,1340,980,1340,1620,1730,1850,1850,1710,1100,1240,1540,1750,1770,1460,490],
    final=True), clean_peak=.87)

# The shell gives way first. A heavy liquid slap fans out into droplets.
rng = np.random.default_rng(863)
t = np.arange(round(.87*RATE))/RATE
crack = band_noise(rng,t,1600,7600)*np.exp(-t/.024)
slap = band_noise(rng,t,95,1150)*np.exp(-t/.094)
spray = froth(rng,t,680,225,2700)*np.minimum(1,t/.055)*np.exp(-t/.31)
burst = layer((0,.77,crack),(.006,.96,slap),(.011,1.06,weight(.44,218,47)),(.02,.77,spray))
add("centipedeBurst", np.tanh(burst)*np.minimum(1,np.arange(len(burst))[::-1]/(.09*RATE)), clean_peak=.9)
add("centipedeWarning0", centipede_cry(5,.61,[510,1120,1490,1260,1160,690]), clean_peak=.69)
add("centipedeWarning1", centipede_cry(6,.52,[730,1360,1730,1480,1410,950]), clean_peak=.69)
add("centipedeChildDeath", centipede_cry(2,.54,[550,1340,1660,1620,1860,1440,520]), clean_peak=.77)

# Leave the open call intact. The field recording supplies the changing
# fundamental, while the isolated roars carry the rasp over the orchestra.
waves["lionCall"] = pcm(download("lionCall.mp3", "https://cdn.freesound.org/previews/69/69570_706955-hq.mp3"),
                        "highpass=f=54,lowpass=f=1400,lowpass=f=1700")
waves["lionRoars"] = pcm(download("lionRoars.mp3", "https://cdn.freesound.org/previews/437/437980_2524442-hq.mp3"),
                         "highpass=f=70,lowpass=f=6800")
add("lionEntrance", layer(
    (0, .63, take("lionCall", 16.05, 1.52, .96, .07, .22)),
    (.105, 1, take("lionRoars", 43.83, 1.56, .94, .09, .34)),
    (.48, .36, take("lionRoars", 72.96, 1.15, .89, .085, .19)),
), clean_peak=.93)

# Let a breath build with the crouch. The roar peaks as the jaws open
# and breaks off when they snap shut just after the 1.64 s windup.
for i, (call, rasp, pitch) in enumerate([(18.02, 72.96, .88), (19.91, 74.97, .91), (21.76, 11.73, .94)]):
    add(f"lionPounce{i}", layer(
        (0, .18, take("lionRoars", 68.27, .90, .92, .12, .22)),
        (.29, .62, take("lionCall", call, 1.45, .94, .16, .18)),
        (.59, 1, take("lionRoars", rasp, 1.20, pitch, .055, .22)),
    ), clean_peak=.89)

# A broad pad compressing soil, with a smaller trailing toe impact.
# The contact surface itself is mixed at the moving paw in the game.
for i, start in enumerate([12.494, 13.122, 13.749, 15.272]):
    add(f"lionPad{i}", layer(
        (0, .67, take("run", start, .24, .62+.018*i, .007, .095)),
        (.006, .73, weight(.27, 149+i*5, 54+i*2)),
        (.025, .42, take("body", 5.10, .18, .68+.027*i, .014, .1)),
        (.072, .20, weight(.14, 186, 81)),
    ))

def save_bank(basename):
    bank = np.concatenate(chunks).astype("<f4")
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "f32le", "-ar", str(RATE), "-ac", "1",
                    "-i", "pipe:0", "-map_metadata", "-1", "-c:a", "libmp3lame", "-q:a", "4",
                    str(ASSETS / f"{basename}.mp3")], input=bank.tobytes(), check=True)
    lines = [f"  {json.dumps(name)}: {json.dumps(bounds)}" for name, bounds in cues.items()]
    (ASSETS / f"{basename}.json").write_text("{\n" + ",\n".join(lines) + "\n}\n")


save_bank("combat-foley")

# Optional meadow bank. Keep the boot's bass in the terrain mix and let
# the lighter, irregular brushing of the seed heads sit above it.
chunks, cues = [np.zeros(round(.06*RATE))], {}
rng = np.random.default_rng(7189)


def straw(sample):
    freq = np.fft.rfftfreq(len(sample), 1/RATE)
    filtered = np.fft.irfft(np.fft.rfft(sample)*(freq/(freq+630))**2, n=len(sample))
    return filtered / np.max(np.abs(filtered))


for i, at in enumerate([.076, .785, 1.458, 3.034]):
    t = np.arange(round((.38 + .017*i)*RATE))/RATE
    pass_by = np.sin(np.pi*t/t[-1])**1.6
    air = band_noise(rng, t, 1150, 5400)*pass_by*(.65+.35*np.cos(46*t+i))
    leaves = take("leaves02" if i%2 else "leaves01", .04, .29, .87+.05*i, .026, .094)
    add(f"brush{i}", layer((0, .069, air), (.012, .68, straw(leaves)),
                            (.094+.013*i, .5, straw(take("grass", at, .285, 1.12+.04*i, .018, .08)))))

# Periodic noise and wrapped grains make a continuous tearing rush through
# the stalks, including when a long slide crosses several patches.
t = np.arange(round(1.32*RATE))/RATE
rush = band_noise(rng, t, 680, 4900)*(.066+.018*np.cos(18*np.pi*t/1.32))
add("slide", drag(rush, [straw(g) for g in grass_grains], round(.009*RATE)))

for i in range(3):
    t = np.arange(round(.2*RATE))/RATE
    shear = band_noise(rng, t, 2050, 8800)*np.minimum(t/.013, 1)*np.exp(-28*t)
    # Successive thin stems snap, followed by the scatter of severed ears.
    snaps = [(j*.009+rng.random()*.005, .58/(1+j*.21),
              straw(take("branch", 1.045, .104, rng.uniform(1.63, 2.46), .001, .017)))
             for j in range(6+i)]
    fall = straw(take("leaves01" if i==1 else "leaves02", .047, .31, 1.28-.1*i, .015, .078))
    add(f"shear{i}", layer((0, .24, shear), (.057, .48, fall), *snaps))

save_bank("meadow-foley")
