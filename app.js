const $ = id => document.getElementById(id);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const secret = n => Array.from(crypto.getRandomValues(new Uint8Array(n)), b => b.toString(16).padStart(2, '0')).join('');

// What the detector can name, grouped the way a person would say it.
const KINDS = {
  person: { name: 'Person', icon: '🚶', classes: ['person'], on: true },
  dog: { name: 'Dog', icon: '🐕', classes: ['dog'], on: true },
  cat: { name: 'Cat', icon: '🐈', classes: ['cat'], on: true },
  animal: { name: 'Other animal', icon: '🐾', classes: ['bird', 'horse', 'sheep', 'cow', 'bear', 'elephant', 'zebra', 'giraffe'], on: true },
  vehicle: { name: 'Vehicle', icon: '🚗', classes: ['car', 'truck', 'bus', 'motorcycle', 'bicycle'], on: false },
  unknown: { name: 'Unidentified motion', icon: '❔', classes: [], on: false },
};
const kindOf = cls => Object.keys(KINDS).find(k => KINDS[k].classes.includes(cls));

// ---------- settings ----------
const KEY = 'window-watch';
const defaults = () => ({
  token: '', chat: '', who: '', quiet: 2, sens: 'normal', ignored: [], watching: false,
  want: Object.fromEntries(Object.entries(KINDS).map(([k, v]) => [k, v.on])),
  liveId: 'ww-' + secret(12), liveKey: secret(16),
});
let cfg = defaults();
try { cfg = Object.assign(cfg, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch (e) {}
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(cfg)); } catch (e) {} };

// ---------- snapshots kept on this phone ----------
const store = {
  db: null, mem: [],
  open() {
    return new Promise(done => {
      try {
        const r = indexedDB.open(KEY, 1);
        r.onupgradeneeded = () => r.result.createObjectStore('events', { keyPath: 'id' });
        r.onsuccess = () => { this.db = r.result; done(); };
        r.onerror = () => done();
      } catch (e) { done(); }
    });
  },
  tx(mode, fn) {
    return new Promise((ok, bad) => {
      const t = this.db.transaction('events', mode), r = fn(t.objectStore('events'));
      t.oncomplete = () => ok(r && r.result); t.onerror = t.onabort = () => bad(t.error);
    });
  },
  // Snapshots live in memory too, so alerts still go out if the phone's storage fails.
  async load() { if (this.db) this.mem = (await this.tx('readonly', s => s.getAll()).catch(() => [])).sort((a, b) => b.id - a.id); },
  async put(ev) {
    if (ev.gone) return;                 // deleted while its alert was being sent
    if (!this.mem.includes(ev)) this.mem.unshift(ev);
    const old = this.mem.splice(200);
    if (this.db) await this.tx('readwrite', s => { s.put(ev); old.forEach(o => s.delete(o.id)); }).catch(() => {});
  },
  async remove(ev) {
    ev.gone = true; this.mem = this.mem.filter(e => e !== ev);
    if (this.db) await this.tx('readwrite', s => s.delete(ev.id));
  },
  async clear() { this.mem.forEach(e => { e.gone = true; }); this.mem = []; if (this.db) await this.tx('readwrite', s => s.clear()).catch(() => {}); },
};

// ---------- camera ----------
const video = $('video'), overlay = $('overlay');
let stream = null, model = null, running = false, wake = null, live = null, tg = null, run = 0;
const motion = new Motion();

function problem(text) { $('problem').textContent = text || ''; $('problem').hidden = !text; }
function state(text, on) { $('state').textContent = text; $('state').className = on ? 'on' : ''; }

async function openCamera() {
  if (stream) stream.getTracks().forEach(t => t.stop());
  stream = await navigator.mediaDevices.getUserMedia({
    audio: false, video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 24 } },
  });
  video.srcObject = stream;
  await video.play();
  motion.reset();
  if (live) live.dropViewers();          // viewers reconnect by themselves and get the new picture
}

function loadScript(src) {
  return new Promise((ok, bad) => {
    const s = document.createElement('script'); s.src = src; s.onload = ok;
    s.onerror = () => bad(new Error('Could not load ' + src)); document.head.append(s);
  });
}
async function loadModel() {
  if (model) return;
  if (!window.tf) await loadScript('vendor/tf.min.js');
  if (!window.cocoSsd) await loadScript('vendor/coco-ssd.min.js');
  await tf.ready();
  model = await cocoSsd.load({ modelUrl: 'model/model.json' });
  const c = document.createElement('canvas'); c.width = c.height = 300; c.getContext('2d').fillRect(0, 0, 300, 300);
  await model.detect(c);                 // the first run is slow, so get it over with
}

async function keepAwake() {
  if (!running || !navigator.wakeLock || document.hidden) return;
  try { wake = await navigator.wakeLock.request('screen'); } catch (e) {}
}

async function start() {
  const mine = ++run;
  $('arm').disabled = true; problem('');
  try {
    state('Starting camera…'); await openCamera();
    state('Loading the detector…'); await loadModel();
    if (mine !== run) return;
    running = true; cfg.watching = true; save();
    $('arm').textContent = 'Stop watching'; $('arm').classList.remove('primary'); $('dark').disabled = false;
    state('Watching', true); keepAwake();
    if (!live) live = new LiveCamera(cfg.liveId, cfg.liveKey, () => running ? stream : null, showViewers);
    if (tg) tg.text('Window Watch is on. Send /photo, /live, /status or /stop any time.', true).catch(() => {});
    watch(mine);
  } catch (e) {
    state('Off');
    const why = e && e.name === 'NotAllowedError'
      ? 'The camera is blocked. Allow it in Settings, Safari, Camera, then try again.'
      : !navigator.mediaDevices ? 'This page needs an https:// address to use the camera.'
      : 'Could not start: ' + (e.message || e);
    problem(why); stop(true);
  } finally { $('arm').disabled = false; }
}

function stop(keepIntent) {
  run++; running = false;
  if (!keepIntent) { cfg.watching = false; save(); }
  if (stream) stream.getTracks().forEach(t => t.stop());
  stream = null; video.srcObject = null;
  if (wake) { wake.release().catch(() => {}); wake = null; }
  if (live) { live.close(); live = null; }
  showViewers(0); state('Off'); $('blackout').hidden = true;
  $('arm').textContent = 'Start watching'; $('arm').classList.add('primary'); $('dark').disabled = true;
  overlay.getContext('2d').clearRect(0, 0, overlay.width, overlay.height);
}
function showViewers(n) { $('viewers').hidden = !n; $('viewers').textContent = n === 1 ? '1 watching live' : n + ' watching live'; }

// ---------- motion, then identification ----------
const frame = document.createElement('canvas'), mid = document.createElement('canvas'), tiny = document.createElement('canvas'), crop = document.createElement('canvas');
const tinyCtx = tiny.getContext('2d', { willReadFrequently: true });

function look() {
  const vw = video.videoWidth, vh = video.videoHeight;
  if (!vw) return null;
  const w = MOTION_W, h = Math.round(w * vh / vw);
  if (tiny.width !== w || tiny.height !== h) { tiny.width = w; tiny.height = h; mid.width = w * 4; mid.height = h * 4; }
  mid.getContext('2d').drawImage(video, 0, 0, w * 4, h * 4);   // two steps, so fine detail averages out
  tinyCtx.drawImage(mid, 0, 0, w, h);
  const px = tinyCtx.getImageData(0, 0, w, h).data, gray = new Float32Array(w * h);
  for (let i = 0; i < gray.length; i++) gray[i] = px[i * 4] * 0.3 + px[i * 4 + 1] * 0.59 + px[i * 4 + 2] * 0.11;
  motion.level = cfg.sens; motion.ignored = new Set(cfg.ignored);
  return motion.step(gray, w, h);
}

function grab() {
  frame.width = video.videoWidth; frame.height = video.videoHeight;
  frame.getContext('2d').drawImage(video, 0, 0);
  return frame;
}

// Finds nameable things that are moving. Zooming in on the motion makes small, distant things readable.
async function identify(m) {
  const W = frame.width, H = frame.height, found = [];
  const areas = [{ x: 0, y: 0, w: W, h: H }];
  if (m.box && !m.sweeping) {
    const cx = (m.box.x + m.box.w / 2) * W, cy = (m.box.y + m.box.h / 2) * H;
    const side = Math.min(W, H, Math.max(300, 1.6 * Math.max(m.box.w * W, m.box.h * H)));
    areas.unshift({ x: Math.max(0, Math.min(W - side, cx - side / 2)), y: Math.max(0, Math.min(H - side, cy - side / 2)), w: side, h: side });
  }
  for (const a of areas) {
    const k = Math.min(1, 640 / Math.max(a.w, a.h));
    crop.width = a.w * k; crop.height = a.h * k;
    crop.getContext('2d').drawImage(frame, a.x, a.y, a.w, a.h, 0, 0, crop.width, crop.height);
    for (const d of await model.detect(crop, 10, 0.45)) {
      const kind = kindOf(d.class);
      if (!kind || (m.sweeping && kind !== 'person')) continue;
      const box = { x: (a.x + d.bbox[0] / k) / W, y: (a.y + d.bbox[1] / k) / H, w: d.bbox[2] / k / W, h: d.bbox[3] / k / H };
      if (!m.sweeping && movingShare(m, box) < (kind === 'vehicle' ? 0.3 : 0.08)) continue;
      found.push({ kind, score: d.score, box });
    }
    if (found.length) break;             // the close-up was enough
  }
  return found;
}

const lastAlert = {};
async function investigate(m, mine) {
  state('Something moved…', true);
  const tally = {};
  let picture = await shot(m, []);
  for (let i = 0; i < 6 && mine === run; i++) {
    if (i) { await sleep(350); const next = look(); if (!next) continue; if (next.moving) m = next; else continue; }
    grab();
    const found = await identify(m);
    drawBoxes(found);
    for (const kind of new Set(found.map(f => f.kind))) {
      const best = found.filter(f => f.kind === kind).sort((a, b) => b.score - a.score)[0];
      const t = tally[kind] || (tally[kind] = { hits: 0, score: 0 });
      t.hits++;
      if (best.score > t.score) { t.score = best.score; t.picture = await shot(m, found); }
    }
    if (i >= 2 && confirmed(tally).length) break;
  }
  if (mine !== run) return;
  drawBoxes([]);
  let kinds = confirmed(tally);
  if (!kinds.length) kinds = ['unknown'];

  const now = Date.now(), fresh = kinds.filter(k => now - (lastAlert[k] || 0) > cfg.quiet * 60000);
  if (!fresh.length) return;
  fresh.forEach(k => { lastAlert[k] = now; });
  const alert = fresh.some(k => cfg.want[k]);
  if (alert) kinds = kinds.filter(k => cfg.want[k]);   // name only what was asked for
  const names = kinds.map(k => KINDS[k].name);
  const note = kinds[0] === 'unknown' ? 'Unidentified motion' : names.map((n, i) => i ? n.toLowerCase() : n).join(' and ') + ' detected';
  if (tally[kinds[0]]) picture = tally[kinds[0]].picture;
  await store.put({
    id: now, note, icon: KINDS[kinds[0]].icon, score: tally[kinds[0]] ? tally[kinds[0]].score : 0,
    blob: await caption(picture, note, now), send: alert ? 'waiting' : 'no', person: kinds.includes('person'),
  });
  showEvents(); deliver();
}
// One very sure look, or two reasonable ones. People first, because they matter most.
function confirmed(tally) {
  return Object.keys(KINDS).filter(k => tally[k] && (tally[k].hits >= 2 || tally[k].score >= 0.75));
}

async function watch(mine) {
  let hits = 0, lastTime = -1, stuck = 0;
  while (running && mine === run) {
    try {
      if (video.currentTime === lastTime) stuck++; else { stuck = 0; lastTime = video.currentTime; }
      if (stuck > 40 && !document.hidden) {     // about 10 seconds with a frozen picture
        stuck = 0; state('Restarting camera…'); await openCamera(); state('Watching', true); problem('');
      }
      const m = stuck ? null : look();
      hits = m && m.moving ? hits + 1 : m ? 0 : hits;
      if (m && (hits >= 2 || m.sweeping)) {
        hits = 0; await investigate(m, mine);
        if (mine === run) state('Watching', true);
        await sleep(1500);
      }
    } catch (e) { problem('Hit a snag and will keep trying: ' + (e.message || e)); await sleep(5000); }
    await sleep(250);
  }
}

// ---------- pictures ----------
async function shot(m, found) {
  if (!found.length) grab();
  const c = document.createElement('canvas'); c.width = frame.width; c.height = frame.height;
  const g = c.getContext('2d'); g.drawImage(frame, 0, 0);
  boxes(g, found, c.width, c.height);
  return c;
}
function boxes(g, found, w, h) {
  const u = Math.max(w, h) / 1280;
  g.lineWidth = 4 * u; g.strokeStyle = '#ffc94d'; g.font = `600 ${26 * u}px -apple-system, sans-serif`; g.textBaseline = 'top';
  for (const f of found) {
    const x = f.box.x * w, y = f.box.y * h, label = KINDS[f.kind].name;
    g.strokeRect(x, y, f.box.w * w, f.box.h * h);
    const ty = Math.max(0, y - 34 * u);
    g.fillStyle = '#ffc94d'; g.fillRect(x, ty, g.measureText(label).width + 16 * u, 34 * u);
    g.fillStyle = '#1c1500'; g.fillText(label, x + 8 * u, ty + 4 * u);
  }
}
const when = t => new Date(t).toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', second: '2-digit' });

function toJpeg(c) { return new Promise((ok, bad) => c.toBlob(b => b ? ok(b) : bad(new Error('Could not save the picture')), 'image/jpeg', 0.82)); }
function caption(src, note, t) {
  const u = Math.max(src.width, src.height) / 1280, bar = Math.round(52 * u);
  const c = document.createElement('canvas'); c.width = src.width; c.height = src.height + bar;
  const g = c.getContext('2d'); g.fillStyle = '#10161a'; g.fillRect(0, 0, c.width, c.height); g.drawImage(src, 0, 0);
  g.fillStyle = '#eef3f5'; g.textBaseline = 'middle'; g.font = `600 ${26 * u}px -apple-system, sans-serif`;
  g.fillText(`${note}  ·  ${when(t)}`, 16 * u, src.height + bar / 2, c.width - 32 * u);
  return toJpeg(c);
}

function fit() {
  const r = video.getBoundingClientRect(), s = $('stage').getBoundingClientRect();
  const k = video.videoWidth ? Math.min(r.width / video.videoWidth, r.height / video.videoHeight) : 0;
  const w = video.videoWidth * k, h = video.videoHeight * k;
  for (const el of [overlay, $('zones')]) {
    el.style.left = r.left - s.left + (r.width - w) / 2 + 'px'; el.style.top = r.top - s.top + (r.height - h) / 2 + 'px';
    el.style.width = w + 'px'; el.style.height = h + 'px';
  }
}
function drawBoxes(found) {
  fit(); overlay.width = video.videoWidth; overlay.height = video.videoHeight;
  boxes(overlay.getContext('2d'), found, overlay.width, overlay.height);
}

// ---------- the list on this phone ----------
let urls = [];
function showEvents() {
  urls.forEach(URL.revokeObjectURL); urls = [];
  $('empty').hidden = store.mem.length > 0;
  $('events').replaceChildren(...store.mem.slice(0, 40).map(ev => {
    const li = document.createElement('li'), b = document.createElement('button'), img = new Image(), div = document.createElement('div'), small = document.createElement('small');
    const url = URL.createObjectURL(ev.blob); urls.push(url); img.src = url; img.alt = '';
    small.textContent = when(ev.id) + ({ waiting: tg ? ' · sending' : ' · alerts not set up', sent: ' · sent to your phone', failed: ' · could not send' }[ev.send] || '');
    div.append(ev.note, small); b.append(img, div); li.append(b);
    b.onclick = () => openPhoto(ev, url);
    return li;
  }));
}

let opened = null, sure = false;
function askDelete(on) { sure = on; $('photoDelete').textContent = on ? 'Tap again to delete' : 'Delete'; }
function openPhoto(ev, url) {
  opened = ev; askDelete(false);
  $('photo').querySelector('img').src = url; $('photo').querySelector('p').textContent = `${ev.note}, ${when(ev.id)}`; $('photo').hidden = false;
}
function closePhoto() { $('photo').hidden = true; opened = null; }
$('photo').onclick = e => { if (e.target.tagName !== 'BUTTON') closePhoto(); };
$('photoClose').onclick = closePhoto;
$('photoDelete').onclick = async () => {
  if (!sure) return askDelete(true);
  const ev = opened; closePhoto();
  try { await store.remove(ev); } catch (e) { problem('That snapshot could not be deleted from the phone\'s storage. It may come back after a restart.'); }
  showEvents();
};

// ---------- alerts ----------
let delivering = false;
async function deliver() {
  if (!tg || delivering) return;
  delivering = true;
  try {
    for (const ev of store.mem.filter(e => e.send === 'waiting').reverse()) {
      if (ev.gone) continue;
      const sure = ev.score ? ` · ${Math.round(ev.score * 100)}% sure` : '';
      try { await tg.photo(ev.blob, `${ev.icon} ${ev.note}\n${when(ev.id)}${sure}`, ev.person && running ? liveUrl() : ''); ev.send = 'sent'; problem(''); }
      catch (e) {
        if (e.code === 400) ev.send = 'failed';
        else { problem(e.code === 401 || e.code === 403 ? 'Telegram turned the alert away. Reconnect it in Settings.' : 'No connection to Telegram. The alert will go out when it is back.'); break; }
      }
      await store.put(ev);
    }
  } finally { delivering = false; showEvents(); }
}
setInterval(deliver, 30000);
window.addEventListener('online', deliver);

function connectTelegram() {
  if (tg) tg.stop();
  tg = cfg.token && cfg.chat ? new Telegram(cfg.token, cfg.chat) : null;
  $('tgOff').hidden = !!tg; $('tgOn').hidden = !tg; $('tgPair').hidden = true;
  $('liveSend').disabled = !tg;
  $('tgWho').textContent = tg ? `Alerts go to ${cfg.who}.` : '';
  if (tg) { const mine = tg; tg.listen(msg => command(mine, msg)); }
}

const liveUrl = () => `${location.origin}${location.pathname}#watch=${cfg.liveId}.${cfg.liveKey}`;

async function command(bot, msg) {
  if (String(msg.chat.id) !== String(cfg.chat) || Date.now() / 1000 - msg.date > 120) return;
  const word = msg.text.trim().toLowerCase().replace(/^\//, '').split(/[\s@]/)[0];
  try {
    if (word === 'photo') {
      if (!running) return void await bot.text('The camera is stopped. Send /watch to start it.');
      await bot.photo(await caption(await shot(null, []), 'Photo you asked for', Date.now()), `📷 Right now, ${when(Date.now())}`);
    } else if (word === 'live') await bot.text(running ? 'Watch live: ' + liveUrl() : 'The camera is stopped. Send /watch to start it.');
    else if (word === 'stop') { stop(); await bot.text('Stopped watching. Send /watch to start again.'); }
    else if (word === 'watch') { if (running) await bot.text('Already watching.'); else { await start(); if (!running) await bot.text('The camera could not start. Check the phone in the window.'); } }
    else if (word === 'status') {
      const last = store.mem[0];
      await bot.text(`${running ? 'Watching.' : 'Stopped.'} ${last ? `Last seen: ${last.note}, ${when(last.id)}.` : 'Nothing seen yet.'}`);
    } else await bot.text('Commands: /photo, /live, /status, /stop, /watch');
  } catch (e) { /* the next command gets a fresh try */ }
}

// ---------- settings screen ----------
function qr(el, text) { const q = qrcode(0, 'M'); q.addData(text); q.make(); el.innerHTML = q.createSvgTag({ scalable: true, margin: 0 }); }

let pairing = null;
$('tgConnect').onclick = async () => {
  const token = $('token').value.trim(), msg = $('tgMsg');
  if (!/^\d+:[\w-]{30,}$/.test(token)) { msg.textContent = 'That does not look like a bot token. Copy the whole line BotFather gave you.'; return; }
  msg.textContent = 'Checking…'; $('tgConnect').disabled = true;
  try {
    const bot = pairing = new Telegram(token), me = await bot.call('getMe'), code = secret(8);
    msg.textContent = 'Waiting for you to tap Start…';
    $('tgOff').hidden = true; $('tgPair').hidden = false; qr($('tgQr'), `https://t.me/${me.username}?start=${code}`);
    bot.listen(async m => {
      if (m.text !== '/start ' + code) return;          // only whoever scanned the code
      bot.stop(); pairing = null;
      await bot.call('getUpdates', { offset: bot.offset, timeout: 0 }).catch(() => {});
      cfg.token = token; cfg.chat = m.chat.id; cfg.who = `${m.chat.first_name || 'you'} on Telegram`; save();
      $('token').value = ''; msg.textContent = 'Connected.'; connectTelegram();
      tg.text('Connected. Window Watch will send alerts here.').catch(() => {}); deliver();
    });
  } catch (e) { msg.textContent = e.code === 401 || e.code === 404 ? 'Telegram does not recognize that token.' : e.code ? `Telegram answered, but with a problem: ${e.message}` : 'Could not reach Telegram. Check the wifi and try again.'; }
  $('tgConnect').disabled = false;
};
$('tgCancel').onclick = () => { if (pairing) pairing.stop(); pairing = null; $('tgMsg').textContent = ''; connectTelegram(); };
$('tgForget').onclick = () => { cfg.token = cfg.chat = cfg.who = ''; save(); $('tgMsg').textContent = ''; connectTelegram(); };
$('tgTest').onclick = async () => {
  $('tgMsg').textContent = 'Sending…';
  try { await tg.text('🔔 Test alert from Window Watch'); $('tgMsg').textContent = 'Sent. Check your phone.'; }
  catch (e) { $('tgMsg').textContent = 'That did not go through: ' + e.message; }
};
$('liveSend').onclick = async () => {
  try { await tg.text('Watch live: ' + liveUrl()); $('liveMsg').textContent = 'Sent.'; } catch (e) { $('liveMsg').textContent = 'That did not go through.'; }
};
$('liveReset').onclick = () => {
  cfg.liveId = 'ww-' + secret(12); cfg.liveKey = secret(16); save(); qr($('liveQr'), liveUrl());
  if (live) { live.close(); live = new LiveCamera(cfg.liveId, cfg.liveKey, () => running ? stream : null, showViewers); }
  $('liveMsg').textContent = 'Done. The old link no longer works.';
};
let wipeSure = 0;
$('wipe').onclick = async () => {
  if (Date.now() - wipeSure > 5000) { wipeSure = Date.now(); $('wipe').textContent = 'Tap again to delete them all'; setTimeout(() => { $('wipe').textContent = 'Delete all snapshots'; }, 5000); return; }
  await store.clear(); showEvents(); $('wipe').textContent = 'Deleted';
};

for (const [k, v] of Object.entries(KINDS)) {
  const l = document.createElement('label'), i = document.createElement('input');
  i.type = 'checkbox'; i.checked = cfg.want[k]; i.onchange = () => { cfg.want[k] = i.checked; save(); };
  l.append(i, v.name); $('wants').append(l);
}
$('quiet').value = cfg.quiet; $('quiet').onchange = e => { cfg.quiet = +e.target.value; save(); };
$('sens').value = cfg.sens; $('sens').onchange = e => { cfg.sens = e.target.value; save(); };

// Settings hide the camera screen without stopping it: iOS keeps playing a video that is only covered.
$('openSettings').onclick = () => { $('settings').hidden = false; $('log').hidden = $('controls').hidden = true; $('camera').classList.add('behind'); $('stage').hidden = !running; qr($('liveQr'), liveUrl()); scrollTo(0, 0); };
$('closeSettings').onclick = () => { $('settings').hidden = true; $('log').hidden = $('controls').hidden = false; $('camera').classList.remove('behind'); $('stage').hidden = false; scrollTo(0, 0); };

for (let i = 0; i < 96; i++) {
  const b = document.createElement('button');
  b.setAttribute('aria-label', `Row ${(i / 12 | 0) + 1}, column ${i % 12 + 1}`);
  b.onclick = () => {
    cfg.ignored = cfg.ignored.includes(i) ? cfg.ignored.filter(z => z !== i) : [...cfg.ignored, i];
    save(); showZones();
  };
  $('zones').append(b);
}
function showZones() { [...$('zones').children].forEach((b, i) => b.setAttribute('aria-pressed', cfg.ignored.includes(i))); }
$('editZones').onclick = () => {
  $('closeSettings').click();
  if (!running) { problem('Start watching first, so you can see what you are choosing.'); return; }
  showZones(); fit(); $('zones').hidden = $('zoneBar').hidden = false; $('controls').hidden = $('log').hidden = true;
};
$('zoneClear').onclick = () => { cfg.ignored = []; save(); showZones(); };
$('zoneDone').onclick = () => { $('zones').hidden = $('zoneBar').hidden = true; $('controls').hidden = $('log').hidden = false; };

$('arm').onclick = () => running ? stop() : start();
$('dark').onclick = () => { $('blackout').hidden = false; };
$('blackout').onclick = () => { $('blackout').hidden = true; };
window.addEventListener('resize', fit);
video.addEventListener('resize', fit);
document.addEventListener('visibilitychange', () => { if (!document.hidden) { keepAwake(); if (running) video.play().catch(() => {}); } });
setInterval(save, 3600000);

// ---------- go ----------
(async () => {
  const watchLink = /^#watch=([\w-]+)\.([0-9a-f]+)$/.exec(location.hash);
  if (watchLink) {
    $('viewer').hidden = false;
    startViewer(watchLink[1], watchLink[2], $('remote'), t => { $('vstate').textContent = t; });
    return;
  }
  save();
  $('camera').hidden = false;
  await store.open(); await store.load();
  connectTelegram(); showEvents();
  if (cfg.watching) start();             // carry on after a reload or a crash
})();
