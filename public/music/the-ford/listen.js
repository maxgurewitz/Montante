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
const revised = {
  0: "Two flutes trade fragments of the tune. A clarinet slips into the spaces between them.",
  1: "The bassoon lingers on a note, then hurries to catch up with the plucked strings.",
  2: "The violins leap from A to F. A descending bass pulls the other way as the cellos answer.",
  4: "The cellos call out to the violins. Short, bouncing bows give way to a rush of strings.",
  6: "The swordsman’s falling tune turns sinister. The bassoon, horn and violins take it up in turn.",
  8: "The violins climb higher with each phrase, then the whole orchestra holds its breath.",
  9: "An oboe brings the melody back in D major. The violins take it up, and the shadows return.",
};
const $ = selector => document.querySelector(selector);
const players = document.querySelectorAll('audio');
const choices = document.querySelectorAll('.takes button');
const play = $('#play'), seek = $('input');
const stamp = s => Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0');
let audio = players[0], take = recording, current = -1;

// Each take comes whole. Not every host sends a part of a file when asked for
// one, and without that Safari plays nothing and no browser can jump ahead.
const fetched = new Map();
function fetchWhole(player) {
  const { file } = player.dataset;
  if (!fetched.has(player)) fetched.set(player, fetch(file)
    .then(reply => reply.ok ? reply.blob() : Promise.reject(Error(reply.status)))
    // A page opened from a folder can't fetch, but it can play the file itself.
    .then(blob => URL.createObjectURL(blob), () => file)
    .then(address => { player.src = address; }));
  return fetched.get(player);
}

function start() {
  const source = audio;
  fetchWhole(source).then(() => source === audio && source.play()).catch(error => {
    if (source !== audio || error.name === 'AbortError') return;
    // It took so long that the browser no longer takes it for the visitor's wish.
    $('#detail').textContent = error.name === 'NotAllowedError'
      ? 'The recording is here now. Press play again.'
      : 'Playback unavailable. Open the MP3 to listen.';
  });
}
const rows = recording.chapters.map(([,title],i) => {
  const li = document.createElement('li'), button = document.createElement('button');
  button.append(title, document.createElement('time'));
  button.onclick = () => { audio.currentTime = take.chapters[i][0]; start(); sync(); };
  li.append(button);
  $('ol').append(li);
  return button;
});

function sync() {
  const t = Math.min(audio.currentTime, take.duration);
  seek.value = t;
  seek.setAttribute('aria-valuetext',stamp(t));
  $('#clock').textContent = stamp(audio.ended ? Math.round(take.duration) : t);
  $('#elapsed').style.clipPath = 'inset(0 '+(100-100*t/take.duration)+'% 0 0)';
  const i = take.chapters.findLastIndex(([time]) => time <= t+.003);
  if (current !== i) {
    rows[current]?.removeAttribute('aria-current');
    current = i;
    rows[i].setAttribute('aria-current','true');
    $('#current').textContent = take.chapters[i][1];
    $('#detail').textContent = take === recording ? (revised[i] ?? notes[i]) : notes[i];
  }
}

function displayTake() {
  const shape = take.wave.map((v,i) =>
    'M'+(i*3+1.5)+' '+(50-v*.46)+'v'+Math.max(v*.92,3)).join('');
  $('#remaining').setAttribute('d',shape);
  $('#elapsed').setAttribute('d',shape);
  $('#end').textContent = stamp(Math.round(take.duration));
  seek.max = take.duration;
  rows.forEach((button,i) => {
    button.querySelector('time').textContent = stamp(take.chapters[i][0]);
    button.removeAttribute('aria-current');
  });
  choices.forEach((button,i) => button.setAttribute('aria-pressed', String(players[i] === audio)));
  document.querySelectorAll('nav a').forEach((link, i) => {
    link.href = audio.dataset.file.replace('.mp3', ['.mp3', '.mid', '.mxl'][i]);
  });
  current = -1;
  sync();
}

// Compare the same bar even after the two performances drift apart.
// Map the reverb after the final bar separately.
function correspondingTime(t, from, to) {
  const i = from.bars.findLastIndex(time => time <= t);
  const duration = (from.bars[i+1] ?? from.duration) - from.bars[i];
  const fraction = Math.min(1, (t-from.bars[i])/duration);
  return to.bars[i] + fraction * ((to.bars[i+1] ?? to.duration)-to.bars[i]);
}
choices.forEach((button,i) => {
  button.onclick = () => {
    if (players[i] === audio) return;
    const next = i === 0 ? recording : original;
    const position = audio.ended ? 0 : correspondingTime(audio.currentTime, take, next);
    const resume = !audio.paused;
    audio.pause();
    audio = players[i];
    take = next;
    audio.currentTime = position;
    if (resume) start();
    displayTake();
  };
});
play.onclick = () => audio.paused ? start() : audio.pause();
seek.oninput = () => { audio.currentTime = Number(seek.value); sync(); };
for (const player of players) {
  // Whoever listens may soon want to compare.
  player.addEventListener('playing', () => players.forEach(fetchWhole), { once: true });
  player.onplay = player.onpause = () => {
    play.classList.toggle('active',!audio.paused);
    play.setAttribute('aria-label',audio.paused ? 'Play' : 'Pause');
  };
  player.ontimeupdate = sync;
}
fetchWhole(audio);
displayTake();
