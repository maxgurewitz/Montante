const notes = [
  "Two flutes pick up the melody a few notes at a time above the harp.",
  "The bassoon takes an uneven little step as the merchant lays out his cloth.",
  "The violins sing the whole tune for the first time, leaping from A up to F.",
  "While the fairy heals you, a flute answers the strings over a single bell.",
  "The cellos start the chase. Violas and second violins pick up the pace.",
  "An E-flat hangs above a low D. The orchestra leaves a space for the roar.",
  "Three heavy brass accents pull against the two beats of the swordsman’s tune.",
  "The horns take up the swordsman’s melody under a new line in the violins.",
  "The strings run up the scale as the brass closes in.",
  "One note changes the color of the tune. F becomes F-sharp, and D minor opens into D major.",
  "The first wave returns, a little quicker and back in the minor key.",
  "The blow lands where the music should have resolved.",
  "The cello retraces the tune two octaves down, leaving longer silences as the body recedes.",
  "Over the last low D, the two flutes find each other again."
];
const $ = selector => document.querySelector(selector);
const audio = $('audio'), play = $('#play'), seek = $('input');
const stamp = s => Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0');
const shape = recording.wave.map((v,i) =>
  'M'+(i*3+1.5)+' '+(50-v*.46)+'v'+Math.max(v*.92,3)).join('');
$('#remaining').setAttribute('d',shape);
$('#elapsed').setAttribute('d',shape);
$('#end').textContent = stamp(recording.duration);
seek.max = recording.duration;
let current = -1;
function start() {
  audio.play().catch(error => {
    if (error.name !== 'AbortError') $('#detail').textContent = 'Playback unavailable. Open the MP3 to listen.';
  });
}
const rows = recording.chapters.map(([time,title]) => {
  const li = document.createElement('li'), button = document.createElement('button');
  const clock = document.createElement('time');
  clock.textContent = stamp(time);
  button.append(title,clock);
  button.onclick = () => { audio.currentTime = time; start(); sync(); };
  li.append(button);
  $('ol').append(li);
  return button;
});
function sync() {
  const t = audio.currentTime;
  seek.value = t;
  seek.setAttribute('aria-valuetext',stamp(t));
  $('#clock').textContent = stamp(t);
  $('#elapsed').style.clipPath = 'inset(0 '+(100-100*t/recording.duration)+'% 0 0)';
  const i = recording.chapters.findLastIndex(([time]) => time <= t+.003);
  if (current !== i) {
    rows[current]?.removeAttribute('aria-current');
    current = i;
    rows[i].setAttribute('aria-current','true');
    $('#current').textContent = recording.chapters[i][1];
    $('#detail').textContent = notes[i];
  }
}
play.onclick = () => audio.paused ? start() : audio.pause();
seek.oninput = () => { audio.currentTime = Number(seek.value); sync(); };
audio.onplay = audio.onpause = () => {
  play.classList.toggle('active',!audio.paused);
  play.setAttribute('aria-label',audio.paused ? 'Play' : 'Pause');
};
audio.ontimeupdate = sync;
sync();
