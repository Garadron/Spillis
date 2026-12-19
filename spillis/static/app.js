/* © 2026 Emmanuel Surace (Garadron). Uso gratuito non commerciale: vedi LICENSE e LICENZA.md. */
'use strict';
const $ = (id) => document.getElementById(id);
const VERSION = '0.2.0';

const S = {
  p: null,              // the project (saved on disk by the server)
  ctx: null,            // AudioContext
  buf: {},              // take file -> AudioBuffer
  peaks: {},            // take file -> Float32Array of peaks (100 per second)
  orig: null,           // peaks of the video's own audio
  pos: 0,               // playhead, seconds on the timeline
  playing: false, startCtx: 0, startPos: 0, sources: [], gains: {}, master: null, metroGain: null,
  rec: null,            // recording in progress
  mic: null, worklet: null,
  sel: null,            // selected clip id
  undo: [], saveTimer: null, nextBeat: 0, metroTimer: null, taps: [],
};

/* ---------------- small helpers ---------------- */
function fmt(t) {
  t = Math.max(0, t);
  const m = Math.floor(t / 60), s = t - m * 60;
  return m + ':' + (s < 10 ? '0' : '') + s.toFixed(1);
}
function esc(s) { return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
function uid(prefix) { return prefix + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }
async function api(method, url, body, isRaw) {
  const opt = { method };
  if (body !== undefined) opt.body = isRaw ? body : JSON.stringify(body);
  const r = await fetch(url, opt);
  const data = await r.json().catch(() => ({ errore: 'risposta non valida' }));
  if (!r.ok || data.errore) throw new Error(data.errore || ('errore ' + r.status));
  return data;
}
let avvisoTimer = null;
function avviso(html, tipo, durata) {
  const a = $('avviso');
  a.innerHTML = html;
  a.className = 'avviso' + (tipo ? ' ' + tipo : '');
  a.hidden = false;
  clearTimeout(avvisoTimer);
  if (durata !== 0) avvisoTimer = setTimeout(() => { a.hidden = true; }, durata || 4000);
}
function finestra(html) { $('finestra').innerHTML = html; $('velo').hidden = false; }
function chiudiFinestra() { $('velo').hidden = true; }
function attesa(testo) { finestra('<div class="attesa"><div class="ruota"></div><div>' + esc(testo) + '</div></div>'); }
function conferma(testo, si, no) {
  return new Promise((res) => {
    finestra('<h2>' + esc(testo) + '</h2><div class="bottoni"><button class="b" id="c-no">' + esc(no || 'No') +
      '</button><button class="b primario" id="c-si">' + esc(si || 'Sì') + '</button></div>');
    $('c-si').onclick = () => { chiudiFinestra(); res(true); };
    $('c-no').onclick = () => { chiudiFinestra(); res(false); };
    $('c-si').focus();
  });
}
function tracce() { return S.p.tracce; }
function tracciaScelta() { return tracce().find((t) => t.id === S.p.scelta) || tracce()[0]; }

/* ---------------- project: load, save, undo ---------------- */
async function carica(id) {
  stop();
  S.p = await api('GET', '/api/progetto' + (id ? '?id=' + encodeURIComponent(id) : ''));
  S.buf = {}; S.peaks = {}; S.orig = null; S.pos = 0; S.undo = []; S.sel = null;
  if (!S.p.scelta) S.p.scelta = tracce()[0] && tracce()[0].id;
  $('nome').value = S.p.nome || 'Progetto nuovo';
  $('bpm').value = S.p.bpm || 100;
  $('conteggio').checked = S.p.conteggio !== false;
  $('vol-orig').value = S.p.volume_originale ?? 1;
  $('zoom').value = S.p.zoom || 60;
  $('ritardo').value = S.p.ritardo || 0;
  aggiornaEtichette();
  impostaMetronomo(!!S.p.metronomo, true);
  caricaVideo();
  await caricaRiprese();
  disegna();
}
function salva(subito) {
  $('salvato').textContent = 'salvo…';
  clearTimeout(S.saveTimer);
  const go = async () => {
    try { await api('PUT', '/api/progetto?id=' + S.p.id, S.p); $('salvato').textContent = 'salvato'; }
    catch (e) { $('salvato').textContent = 'non salvato'; avviso('Non sono riuscito a salvare: ' + esc(e.message), 'errore'); }
  };
  if (subito) return go();
  S.saveTimer = setTimeout(go, 400);
}
function ricorda() {
  S.undo.push(JSON.stringify(S.p));
  if (S.undo.length > 100) S.undo.shift();
  $('b-annulla').disabled = false;
}
function annulla() {
  if (!S.undo.length || S.rec) return;
  S.p = JSON.parse(S.undo.pop());
  $('b-annulla').disabled = !S.undo.length;
  $('nome').value = S.p.nome;
  if (S.playing) { const t = posizione(); ferma(); S.pos = t; suona(); }
  disegna(); salva();
  avviso('Annullato.');
}

/* ---------------- audio engine ---------------- */
function creaAudio() {
  if (!S.ctx) {
    S.ctx = new AudioContext({ latencyHint: 'interactive' });
    S.master = S.ctx.createGain(); S.master.connect(S.ctx.destination);
    S.metroGain = S.ctx.createGain(); S.metroGain.gain.value = 0.6; S.metroGain.connect(S.ctx.destination);
  }
  return S.ctx;
}
async function audio() {
  creaAudio();
  if (S.ctx.state !== 'running') await S.ctx.resume();
  return S.ctx;
}
async function caricaRiprese() {
  const files = new Set();
  tracce().forEach((t) => t.clip.forEach((c) => files.add(c.file)));
  creaAudio();
  await Promise.all([...files].map(async (f) => {
    if (S.buf[f]) return;
    try {
      const r = await fetch('/media/' + S.p.id + '/riprese/' + f);
      const ab = await r.arrayBuffer();
      S.buf[f] = await S.ctx.decodeAudioData(ab);
      S.peaks[f] = picchi(S.buf[f]);
    } catch (e) { console.warn('ripresa non letta', f, e); }
  }));
}
function picchi(buffer) {
  const d = buffer.getChannelData(0), step = Math.max(1, Math.floor(buffer.sampleRate / 100));
  const out = new Float32Array(Math.ceil(d.length / step));
  for (let i = 0; i < out.length; i++) {
    let m = 0;
    for (let j = i * step, e = Math.min(d.length, j + step); j < e; j++) { const v = Math.abs(d[j]); if (v > m) m = v; }
    out[i] = m;
  }
  return out;
}
function udibile(t) {
  const solo = tracce().some((x) => x.solo);
  return !t.muto && (!solo || t.solo);
}
function aggiornaVolumi() {
  if (!S.ctx) return;
  tracce().forEach((t) => {
    const g = S.gains[t.id];
    if (g) g.gain.setTargetAtTime(udibile(t) ? t.volume : 0, S.ctx.currentTime, 0.01);
  });
  $('video').volume = Math.min(1, S.p.volume_originale ?? 1);
}
function posizione() { return S.playing ? S.startPos + (S.ctx.currentTime - S.startCtx) : S.pos; }
function durata() {
  const v = $('video');
  let end = 0;
  tracce().forEach((t) => t.clip.forEach((c) => { end = Math.max(end, c.start + c.len); }));
  if (S.p.video && isFinite(v.duration) && v.duration > 0) return Math.max(v.duration, end);
  return Math.max(30, end + 10);
}

async function suona(quando) {
  const ctx = await audio();
  if (S.playing) return;
  S.startPos = S.pos;
  S.startCtx = quando || ctx.currentTime + 0.06;
  S.sources = [];
  tracce().forEach((t) => {
    let g = S.gains[t.id];
    if (!g) { g = S.gains[t.id] = ctx.createGain(); g.connect(S.master); }
    g.gain.value = udibile(t) ? t.volume : 0;
    t.clip.forEach((c) => {
      const b = S.buf[c.file];
      if (!b || c.start + c.len <= S.startPos) return;
      const src = ctx.createBufferSource();
      src.buffer = b;
      src.connect(g);
      const when = S.startCtx + Math.max(0, c.start - S.startPos);
      const into = Math.max(0, S.startPos - c.start);
      src.start(when, c.in + into, c.len - into);
      S.sources.push(src);
    });
  });
  S.playing = true;
  const v = $('video');
  if (S.p.video && v.readyState >= 1) {
    v.currentTime = S.startPos;
    const delay = Math.max(0, (S.startCtx - ctx.currentTime) * 1000);
    setTimeout(() => { if (S.playing && S.startPos < v.duration) v.play().catch(() => {}); }, delay);
  }
  S.nextBeat = Math.ceil(S.startPos / beat() - 1e-6);
  avviaMetronomo();
  $('b-play').textContent = '❚❚'; $('b-play').setAttribute('aria-label', 'Pausa');
  requestAnimationFrame(giro);
}
function ferma() {
  if (!S.playing) return;
  S.pos = posizione();
  S.playing = false;
  S.sources.forEach((s) => { try { s.stop(); } catch (e) { /* already ended */ } });
  S.sources = [];
  $('video').pause();
  clearInterval(S.metroTimer);
  $('b-play').textContent = '▶'; $('b-play').setAttribute('aria-label', 'Play');
}
function stop() {
  if (S.rec) return fineRegistrazione();
  ferma();
}
async function playPausa() {
  if (S.rec) return fineRegistrazione();
  if (S.playing) { ferma(); disegnaTestina(); } else { if (S.pos >= durata() - 0.05) S.pos = 0; await suona(); }
}
function vai(t) {
  const was = S.playing && !S.rec;
  if (S.rec) return;
  ferma();
  S.pos = Math.max(0, Math.min(durata(), t));
  if (S.p.video) $('video').currentTime = Math.min(S.pos, $('video').duration || 0);
  if (was) suona(); else disegnaTestina();
}
function giro() {
  if (!S.playing) return;
  const t = posizione();
  const v = $('video');
  if (S.p.video && !v.paused && t < v.duration && Math.abs(v.currentTime - t) > 0.12) v.currentTime = t;
  if (t >= durata() && !S.rec) { ferma(); S.pos = durata(); }
  if (S.rec) disegnaRipresa();
  disegnaTestina(true);
  requestAnimationFrame(giro);
}

/* ---------------- metronome ---------------- */
function beat() { return 60 / (S.p.bpm || 100); }
function click(when, forte) {
  const ctx = S.ctx, o = ctx.createOscillator(), g = ctx.createGain();
  o.frequency.value = forte ? 1600 : 1000;
  g.gain.setValueAtTime(0.0001, when);
  g.gain.exponentialRampToValueAtTime(1, when + 0.002);
  g.gain.exponentialRampToValueAtTime(0.0001, when + 0.06);
  o.connect(g); g.connect(S.metroGain);
  o.start(when); o.stop(when + 0.08);
}
function avviaMetronomo() {
  clearInterval(S.metroTimer);
  if (!S.p.metronomo) return;
  const tick = () => {
    if (!S.playing) return;
    const ahead = S.ctx.currentTime + 0.12;
    for (;;) {
      const tl = S.nextBeat * beat();
      const when = S.startCtx + (tl - S.startPos);
      if (when > ahead) break;
      if (when >= S.ctx.currentTime - 0.01) click(when, S.nextBeat % 4 === 0);
      S.nextBeat++;
    }
  };
  tick();
  S.metroTimer = setInterval(tick, 25);
}
function impostaMetronomo(on, quiet) {
  S.p.metronomo = on;
  const b = $('b-metro');
  b.setAttribute('aria-pressed', String(on));
  b.textContent = on ? 'Metronomo acceso' : 'Metronomo spento';
  if (S.playing) { if (on) { S.nextBeat = Math.ceil(posizione() / beat()); avviaMetronomo(); } else clearInterval(S.metroTimer); }
  if (!quiet) { salva(); disegna(); }
}
function impostaBpm(v) {
  v = Math.round(Math.max(30, Math.min(300, Number(v) || 100)));
  S.p.bpm = v; $('bpm').value = v;
  if (S.playing) S.nextBeat = Math.ceil(posizione() / beat());
  salva(); disegnaRighello();
}
function batti() {
  const now = performance.now();
  S.taps = S.taps.filter((t) => now - t < 2500);
  S.taps.push(now);
  if (S.taps.length >= 2) {
    const d = (S.taps[S.taps.length - 1] - S.taps[0]) / (S.taps.length - 1);
    impostaBpm(60000 / d);
  }
  avviso('Tempo: ' + S.p.bpm + ' battiti al minuto' + (S.taps.length < 4 ? ' (batti ancora)' : ''), '', 1500);
}

/* ---------------- recording ---------------- */
const WORKLET = `class R extends AudioWorkletProcessor{process(i){const c=i[0]&&i[0][0];if(c)this.port.postMessage({t:currentTime,d:c.slice(0)});return true}}registerProcessor('spillis-rec',R);`;
async function microfono() {
  const ctx = await audio();
  if (!S.mic) {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
    S.micStream = stream;
    S.mic = ctx.createMediaStreamSource(stream);
    await ctx.audioWorklet.addModule(URL.createObjectURL(new Blob([WORKLET], { type: 'text/javascript' })));
  }
  return S.mic;
}
async function registra() {
  if (S.rec) return fineRegistrazione();
  let t = tracciaScelta();
  if (!t) { aggiungiTraccia(); t = tracciaScelta(); }
  try { await microfono(); }
  catch (e) {
    return finestra('<h2>Il microfono non risponde</h2><p>Spillis ha bisogno del permesso per il microfono. In alto a sinistra, ' +
      'nella barra della finestra, tocca il lucchetto e scegli «Consenti» per il microfono, poi riprova.</p>' +
      '<div class="bottoni"><button class="b primario" onclick="chiudiFinestra()">Ho capito</button></div>');
  }
  ferma();
  const ctx = S.ctx;
  const node = new AudioWorkletNode(ctx, 'spillis-rec');
  const sink = ctx.createGain(); sink.gain.value = 0;
  S.mic.connect(node); node.connect(sink); sink.connect(ctx.destination);
  const countIn = $('conteggio').checked ? 4 * beat() : 0;
  const startCtx = ctx.currentTime + 0.1 + countIn;
  if (countIn) for (let i = 0; i < 4; i++) click(ctx.currentTime + 0.1 + i * beat(), i === 0);
  S.rec = { node, sink, chunks: [], startCtx, startPos: S.pos, track: t.id, sr: ctx.sampleRate };
  node.port.onmessage = (ev) => { if (ev.data.t + 128 / S.rec.sr >= startCtx) S.rec.chunks.push(ev.data); };
  $('b-rec').classList.add('attivo'); $('b-rec').textContent = '■ FERMA';
  $('dove').textContent = countIn ? 'pronti…' : 'registro su «' + t.nome + '»';
  if (countIn) setTimeout(() => { if (S.rec) $('dove').textContent = 'registro su «' + t.nome + '»'; }, countIn * 1000 + 100);
  await suona(startCtx);
}
function latenza() {
  const ctx = S.ctx;
  let lat = (ctx.outputLatency || 0) + (ctx.baseLatency || 0);
  try { const s = S.micStream.getAudioTracks()[0].getSettings(); if (s.latency) lat += s.latency; } catch (e) { /* */ }
  return lat + (Number(S.p.ritardo) || 0) / 1000;
}
async function fineRegistrazione() {
  const r = S.rec;
  if (!r) return;
  S.rec = null;
  ferma();
  r.node.port.onmessage = null;
  try { S.mic.disconnect(r.node); } catch (e) { /* */ }
  r.node.disconnect(); r.sink.disconnect();
  $('b-rec').classList.remove('attivo'); $('b-rec').textContent = '● REC'; $('dove').textContent = '';
  // keep only samples from the start of the take
  let total = 0;
  const parts = [];
  for (const c of r.chunks) {
    const skip = Math.max(0, Math.round((r.startCtx - c.t) * r.sr));
    if (skip >= c.d.length) continue;
    const d = skip ? c.d.subarray(skip) : c.d;
    parts.push(d); total += d.length;
  }
  if (total < r.sr * 0.25) { disegna(); return avviso('Ripresa troppo corta: non l\'ho tenuta.'); }
  const data = new Float32Array(total);
  let o = 0; parts.forEach((p) => { data.set(p, o); o += p.length; });
  const buffer = S.ctx.createBuffer(1, total, r.sr);
  buffer.copyToChannel(data, 0);
  const file = uid('r') + '.wav';
  S.buf[file] = buffer; S.peaks[file] = picchi(buffer);
  const start = Math.max(0, r.startPos - latenza());
  const cut = Math.max(0, latenza() - r.startPos); // if the take began at 0, drop the latency head
  ricorda();
  const t = tracce().find((x) => x.id === r.track);
  const clip = { id: uid('c'), file, start, in: cut, len: buffer.duration - cut };
  sovrascrivi(t, clip.start, clip.start + clip.len);
  t.clip.push(clip);
  S.sel = clip.id;
  S.pos = r.startPos;
  disegna();
  try {
    await api('PUT', '/api/ripresa?id=' + S.p.id + '&nome=' + file.replace('.wav', ''), wav([buffer], buffer.sampleRate), true);
    salva(true);
    avviso('Ripresa salvata su «' + esc(t.nome) + '». <button class="b piccolo" onclick="annulla()">Annulla</button>');
  } catch (e) { avviso('La ripresa non è stata salvata: ' + esc(e.message), 'errore', 0); }
}
// a new take covers what was under it on the same track (the old audio stays on disk: Annulla brings it back)
function sovrascrivi(t, a, b) {
  const out = [];
  t.clip.forEach((c) => {
    const cs = c.start, ce = c.start + c.len;
    if (ce <= a || cs >= b) { out.push(c); return; }
    if (cs < a) out.push({ ...c, id: uid('c'), len: a - cs });
    if (ce > b) out.push({ ...c, id: uid('c'), start: b, in: c.in + (b - cs), len: ce - b });
  });
  t.clip = out;
}

/* ---------------- tracks and clips ---------------- */
function aggiungiTraccia() {
  ricorda();
  const n = tracce().length + 1;
  const t = { id: uid('t'), nome: 'Voce ' + n, volume: 1, muto: false, solo: false, clip: [] };
  tracce().push(t);
  S.p.scelta = t.id;
  disegna(); salva();
}
async function togliTraccia(id) {
  const t = tracce().find((x) => x.id === id);
  if (t.clip.length && !(await conferma('Tolgo la traccia «' + t.nome + '»? Puoi rimetterla con Annulla.', 'Togli', 'Lascia'))) return;
  ricorda();
  S.p.tracce = tracce().filter((x) => x.id !== id);
  if (S.p.scelta === id) S.p.scelta = tracce()[0] && tracce()[0].id;
  disegna(); salva();
}
function togliClip(id) {
  ricorda();
  tracce().forEach((t) => { t.clip = t.clip.filter((c) => c.id !== id); });
  S.sel = null;
  disegna(); salva();
  avviso('Ripresa tolta. <button class="b piccolo" onclick="annulla()">Annulla</button>');
}

/* ---------------- drawing ---------------- */
function zoom() { return Number(S.p.zoom) || 60; }
function larghezza() { return Math.ceil(durata() * zoom()) + 200; }
function disegna() {
  aggiornaEtichette();
  const W = larghezza();
  $('contenuto').style.width = W + 'px';
  // heads
  const th = $('teste-tracce'); th.innerHTML = '';
  const lanes = $('corsie-tracce'); lanes.innerHTML = '';
  tracce().forEach((t, i) => {
    const h = document.createElement('div');
    h.className = 'testa' + (t.id === S.p.scelta ? ' scelta' : '');
    h.dataset.id = t.id;
    h.innerHTML = '<div class="su"><input value="' + esc(t.nome) + '" aria-label="Nome della traccia">' +
      '<button class="b piccolo togli" title="Togli la traccia" aria-label="Togli la traccia">✕</button></div>' +
      '<div class="giu"><button class="b piccolo muto' + (t.muto ? ' acceso' : '') + '" title="Muto">M</button>' +
      '<button class="b piccolo solo' + (t.solo ? ' acceso' : '') + '" title="Solo questa">S</button>' +
      '<input type="range" min="0" max="1.5" step="0.05" value="' + t.volume + '" aria-label="Volume"></div>';
    h.onclick = (e) => { if (e.target.closest('button, input')) return; S.p.scelta = t.id; disegna(); salva(); };
    const name = h.querySelector('.su input');
    name.onfocus = () => { S.p.scelta = t.id; document.querySelectorAll('.testa').forEach((x) => x.classList.toggle('scelta', x.dataset.id === t.id)); };
    name.onchange = () => { ricorda(); t.nome = name.value.trim() || ('Voce ' + (i + 1)); salva(); };
    h.querySelector('.togli').onclick = () => togliTraccia(t.id);
    h.querySelector('.muto').onclick = () => { t.muto = !t.muto; aggiornaVolumi(); disegna(); salva(); };
    h.querySelector('.solo').onclick = () => { t.solo = !t.solo; aggiornaVolumi(); disegna(); salva(); };
    h.querySelector('input[type=range]').oninput = (e) => { t.volume = Number(e.target.value); aggiornaVolumi(); salva(); };
    th.appendChild(h);

    const lane = document.createElement('div');
    lane.className = 'corsia' + (t.id === S.p.scelta ? ' scelta' : '');
    lane.dataset.id = t.id;
    lane.onpointerdown = (e) => { if (e.target === lane) { S.p.scelta = t.id; S.sel = null; vai(xToT(e)); disegna(); } };
    t.clip.forEach((c) => lane.appendChild(clipEl(t, c)));
    lanes.appendChild(lane);
  });
  disegnaRighello();
  disegnaOnda();
  disegnaTestina();
}
function clipEl(t, c) {
  const el = document.createElement('div');
  el.className = 'clip' + (c.id === S.sel ? ' selezionata' : '');
  el.style.left = (c.start * zoom()) + 'px';
  el.style.width = Math.max(4, c.len * zoom()) + 'px';
  el.title = 'Trascina per spostare. Canc per togliere.';
  const cv = document.createElement('canvas');
  el.appendChild(cv);
  requestAnimationFrame(() => ondaClip(cv, c));
  el.onpointerdown = (e) => {
    e.stopPropagation();
    S.sel = c.id; S.p.scelta = t.id;
    document.querySelectorAll('.clip').forEach((x) => x.classList.remove('selezionata'));
    el.classList.add('selezionata');
    const x0 = e.clientX, s0 = c.start;
    let moved = false;
    el.setPointerCapture(e.pointerId);
    el.style.cursor = 'grabbing';
    el.onpointermove = (m) => {
      const dx = m.clientX - x0;
      if (!moved && Math.abs(dx) < 3) return;
      if (!moved) { ricorda(); moved = true; }
      c.start = Math.max(0, s0 + dx / zoom());
      el.style.left = (c.start * zoom()) + 'px';
    };
    el.onpointerup = () => {
      el.onpointermove = null; el.onpointerup = null; el.style.cursor = '';
      if (moved) { salva(); if (S.playing) { const p = posizione(); ferma(); S.pos = p; suona(); } }
      else disegna();
    };
  };
  return el;
}
function ondaClip(cv, c) {
  const pk = S.peaks[c.file];
  const w = cv.clientWidth, h = cv.clientHeight;
  if (!w || !h) return;
  const dpr = devicePixelRatio || 1;
  cv.width = w * dpr; cv.height = h * dpr;
  const g = cv.getContext('2d'); g.scale(dpr, dpr);
  g.fillStyle = getComputedStyle(document.documentElement).getPropertyValue('--clip-onda');
  if (!pk) return;
  const per = 100 / zoom(); // peaks per pixel
  for (let x = 0; x < w; x++) {
    const i0 = Math.floor(c.in * 100 + x * per), i1 = Math.max(i0 + 1, Math.floor(c.in * 100 + (x + 1) * per));
    let m = 0;
    for (let i = i0; i < i1 && i < pk.length; i++) if (pk[i] > m) m = pk[i];
    const y = Math.max(1, Math.min(1, m * 1.4) * (h / 2 - 2));
    g.fillRect(x, h / 2 - y, 1, y * 2);
  }
}
function disegnaRipresa() {
  const r = S.rec;
  if (!r) return;
  const lane = document.querySelector('.corsia[data-id="' + r.track + '"]');
  if (!lane) return;
  let el = lane.querySelector('.clip.registrando');
  if (!el) { el = document.createElement('div'); el.className = 'clip registrando'; el.innerHTML = '<span>registro…</span>'; lane.appendChild(el); }
  const now = Math.max(r.startPos, posizione());
  el.style.left = (r.startPos * zoom()) + 'px';
  el.style.width = Math.max(2, (now - r.startPos) * zoom()) + 'px';
}
function disegnaRighello() {
  const cv = $('righello'), W = larghezza(), dpr = devicePixelRatio || 1, h = 28;
  cv.style.width = W + 'px'; cv.width = Math.min(32000, W * dpr); cv.height = h * dpr;
  const g = cv.getContext('2d'); g.setTransform(cv.width / W, 0, 0, dpr, 0, 0);
  const st = getComputedStyle(document.documentElement);
  g.clearRect(0, 0, W, h);
  g.font = '11px Segoe UI, sans-serif';
  const z = zoom(), D = durata();
  if (S.p.metronomo) {
    const b = beat();
    for (let k = 0; k * b <= D; k++) {
      const x = k * b * z;
      g.fillStyle = st.getPropertyValue(k % 4 === 0 ? '--accent' : '--line');
      g.fillRect(x, k % 4 === 0 ? 10 : 18, 1, h);
      if (k % 4 === 0 && b * 4 * z > 26) { g.fillText(String(k / 4 + 1), x + 3, 22); }
    }
  }
  const stepOpts = [0.5, 1, 2, 5, 10, 15, 30, 60, 120];
  const step = stepOpts.find((s) => s * z >= 70) || 300;
  g.fillStyle = st.getPropertyValue('--soft');
  for (let t = 0; t <= D; t += step) {
    const x = t * z;
    g.fillRect(x, 0, 1, 7);
    const m = Math.floor(t / 60), s = Math.round(t % 60);
    g.fillText(m + ':' + (s < 10 ? '0' : '') + s, x + 3, 9);
  }
}
function disegnaOnda() {
  const cv = $('onda'), W = larghezza(), h = 56, dpr = devicePixelRatio || 1;
  cv.style.width = W + 'px'; cv.width = Math.min(32000, W * dpr); cv.height = h * dpr;
  const g = cv.getContext('2d'); g.setTransform(cv.width / W, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, W, h);
  if (!S.orig) return;
  g.fillStyle = getComputedStyle(document.documentElement).getPropertyValue('--orig-onda');
  const per = 100 / zoom(), pk = S.orig;
  for (let x = 0; x < W; x++) {
    const i0 = Math.floor(x * per), i1 = Math.max(i0 + 1, Math.floor((x + 1) * per));
    if (i0 >= pk.length) break;
    let m = 0;
    for (let i = i0; i < i1 && i < pk.length; i++) if (pk[i] > m) m = pk[i];
    const y = Math.max(0.5, Math.min(1, m * 1.3) * (h / 2 - 3));
    g.fillRect(x, h / 2 - y, 1, y * 2);
  }
}
function disegnaTestina(follow) {
  const t = posizione();
  const x = t * zoom();
  $('testina').style.transform = 'translateX(' + x + 'px)';
  $('tempo').textContent = fmt(t);
  if (follow) {
    const sc = $('corsie');
    if (x > sc.scrollLeft + sc.clientWidth - 60 || x < sc.scrollLeft) sc.scrollLeft = Math.max(0, x - 80);
  }
}
function xToT(e) {
  const r = $('contenuto').getBoundingClientRect();
  return Math.max(0, (e.clientX - r.left) / zoom());
}
function aggiornaEtichette() {
  const v = Number($('vol-orig').value);
  $('vol-orig-v').textContent = Math.round(v * 100) + '%';
  const r = Number($('ritardo').value);
  $('ritardo-v').textContent = r + ' ms';
  $('b-annulla').disabled = !S.undo.length;
  $('vuoto').hidden = !!(S.p && S.p.video);
}

/* ---------------- video ---------------- */
function caricaVideo() {
  const v = $('video');
  if (!S.p.video) { v.removeAttribute('src'); v.load(); aggiornaEtichette(); return; }
  v.src = '/media/' + S.p.id + '/' + S.p.video + '?v=' + (S.p.video_ver || 1);
  v.volume = Math.min(1, S.p.volume_originale ?? 1);
  v.onloadedmetadata = () => { disegna(); };
  ondaOriginale();
  aggiornaEtichette();
}
async function ondaOriginale() {
  S.orig = null;
  try {
    const r = await fetch('/media/' + S.p.id + '/' + S.p.video);
    const size = Number(r.headers.get('Content-Length') || 0);
    if (size > 600e6) { r.body && r.body.cancel(); return; } // too big to decode here: no waveform
    const ab = await r.arrayBuffer();
    const b = await creaAudio().decodeAudioData(ab);
    S.orig = picchi(b);
    disegnaOnda();
  } catch (e) { /* video without audio, or a format the page cannot decode */ }
}
async function videoDaFile(file) {
  if (!file) return;
  stop();
  attesa('Carico «' + file.name + '»…');
  try {
    const r = await api('POST', '/api/video?id=' + S.p.id + '&nome=' + encodeURIComponent(file.name), file, true);
    ricorda();
    S.p.video = r.file; S.p.video_ver = Date.now();
    if (!S.p.nome || S.p.nome === 'Progetto nuovo') { S.p.nome = file.name.replace(/\.[^.]+$/, ''); $('nome').value = S.p.nome; }
    chiudiFinestra(); caricaVideo(); salva(true);
  } catch (e) { chiudiFinestra(); avviso('Non ho caricato il video: ' + esc(e.message), 'errore', 0); }
}
async function videoDaLink() {
  const url = $('link').value.trim();
  if (!url) { $('link').focus(); return avviso('Incolla prima il link del video.'); }
  stop();
  attesa('Scarico il video da YouTube… (per i video lunghi ci vuole un po\')');
  try {
    const r = await api('POST', '/api/youtube?id=' + S.p.id, { url });
    ricorda();
    S.p.video = r.file; S.p.video_ver = Date.now(); S.p.fonte = url;
    if (!S.p.nome || S.p.nome === 'Progetto nuovo') { S.p.nome = r.titolo.slice(0, 80); $('nome').value = S.p.nome; }
    $('link').value = '';
    chiudiFinestra(); caricaVideo(); salva(true);
  } catch (e) { chiudiFinestra(); avviso(esc(e.message), 'errore', 0); }
}

/* ---------------- export ---------------- */
function wav(channels, sr) {
  const n = channels[0].length, ch = channels.length, bytes = 44 + n * ch * 2;
  const b = new ArrayBuffer(bytes), v = new DataView(b);
  const s = (o, str) => { for (let i = 0; i < str.length; i++) v.setUint8(o + i, str.charCodeAt(i)); };
  s(0, 'RIFF'); v.setUint32(4, bytes - 8, true); s(8, 'WAVE'); s(12, 'fmt '); v.setUint32(16, 16, true);
  v.setUint16(20, 1, true); v.setUint16(22, ch, true); v.setUint32(24, sr, true); v.setUint32(28, sr * ch * 2, true);
  v.setUint16(32, ch * 2, true); v.setUint16(34, 16, true); s(36, 'data'); v.setUint32(40, n * ch * 2, true);
  let o = 44;
  for (let i = 0; i < n; i++) for (let c = 0; c < ch; c++) {
    const x = Math.max(-1, Math.min(1, channels[c][i]));
    v.setInt16(o, x < 0 ? x * 0x8000 : x * 0x7fff, true); o += 2;
  }
  return new Blob([b], { type: 'audio/wav' });
}
async function mixVoci() {
  const sr = 48000, D = durata();
  const off = new OfflineAudioContext(2, Math.ceil(D * sr), sr);
  tracce().forEach((t) => {
    if (!udibile(t)) return;
    const g = off.createGain(); g.gain.value = t.volume; g.connect(off.destination);
    t.clip.forEach((c) => {
      const b = S.buf[c.file]; if (!b) return;
      const src = off.createBufferSource(); src.buffer = b; src.connect(g);
      src.start(c.start, c.in, c.len);
    });
  });
  const out = await off.startRendering();
  return wav([out.getChannelData(0), out.getChannelData(1)], sr);
}
async function esporta() {
  stop();
  const n = tracce().reduce((a, t) => a + t.clip.length, 0);
  if (!S.p.video) {
    if (!n) return avviso('Non c\'è ancora niente da esportare: registra una traccia.');
    attesa('Preparo l\'audio…');
    const blob = await mixVoci();
    chiudiFinestra();
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = (S.p.nome || 'Spillis') + '.wav'; a.click();
    return avviso('Senza video ho preparato solo l\'audio: lo trovi in Download.');
  }
  attesa('Preparo il video con le vostre voci…');
  try {
    const blob = await mixVoci();
    const r = await api('POST', '/api/esporta?id=' + S.p.id + '&volume=' + (S.p.volume_originale ?? 1), blob, true);
    chiudiFinestra();
    avviso('Video pronto: «' + esc(r.file) + '». <button class="b piccolo" id="apri-esp">Apri la cartella</button>', '', 0);
    $('apri-esp').onclick = () => { api('POST', '/api/apri?file=' + encodeURIComponent(r.file)); $('avviso').hidden = true; };
  } catch (e) { chiudiFinestra(); avviso(esc(e.message), 'errore', 0); }
}

/* ---------------- projects, share ---------------- */
async function progetti() {
  const r = await api('GET', '/api/progetti');
  finestra('<h2>I tuoi progetti</h2><div class="elenco">' + r.progetti.map((p) =>
    '<div class="voce"><div><b>' + esc(p.nome) + '</b><small>' + esc(p.creato) + ' · ' + p.tracce + ' tracce</small></div>' +
    (p.id === S.p.id ? '<small>aperto</small>' : '<button class="b piccolo" data-id="' + p.id + '">Apri</button>') + '</div>').join('') +
    '</div><div class="bottoni"><button class="b" id="p-chiudi">Chiudi</button><button class="b primario" id="p-nuovo">Progetto nuovo</button></div>');
  document.querySelectorAll('.elenco button[data-id]').forEach((b) => { b.onclick = async () => { chiudiFinestra(); await carica(b.dataset.id); }; });
  $('p-chiudi').onclick = chiudiFinestra;
  $('p-nuovo').onclick = async () => { const p = await api('POST', '/api/nuovo'); chiudiFinestra(); await carica(p.id); };
}
function condividi() {
  finestra('<h2>Condividi Spillis</h2><p>Per ora Spillis sta solo su questo PC: non c\'è ancora un link da mandare.</p>' +
    '<p>Quando arriveranno <b>le stanze</b>, qui troverai il link e il codice per far entrare gli amici, e il codice QR da inquadrare col telefono.</p>' +
    '<p>Il video finito invece si condivide già: «Esporta il video», poi lo mandi o lo carichi dove vuoi.</p>' +
    '<div class="bottoni"><button class="b primario" onclick="chiudiFinestra()">Ho capito</button></div>');
}

function storia() {
  finestra('<h2>La storia di Spillis</h2>' +
    '<div class="storia"><figure><img src="spillo-pio.png" alt="Spillo Pio disegnato, l\'icona di Spillis"><figcaption>l\'icona</figcaption></figure>' +
    '<figure><img src="spillo-pio-foto.jpg" alt="Spillo Pio nella foto"><figcaption>Spillo Pio</figcaption></figure></div>' +
    '<p>Spillis ha la faccia di <b>Spillo Pio</b>, il gatto di Emmanuel, con i suoi occhi così come sono: uno tutto nero e uno verde.</p>' +
    '<blockquote>«Così rimarrà sempre nella mia vita e nel mio cuore anche nel programma.»<br><small>Emmanuel, 19 dicembre 2026, il giorno in cui è nato Spillis</small></blockquote>' +
    '<p>Per questo Spillo Pio fa il suo cameo: è nell\'icona, e ti tiene compagnia ogni volta che cominci un progetto nuovo.</p>' +
    '<div class="bottoni"><button class="b primario" onclick="chiudiFinestra()">Chiudi</button></div>');
}

/* ---------------- theme ---------------- */
function tema(t) {
  document.documentElement.dataset.tema = t;
  $('b-tema').textContent = t === 'giorno' ? '☾' : '☀';
  $('b-tema').title = t === 'giorno' ? 'Passa alla notte' : 'Passa al giorno';
  document.querySelector('meta[name=theme-color]').content = t === 'giorno' ? '#dad6ce' : '#15171b';
  if (S.p) disegna();
}

/* ---------------- tutorial ---------------- */
const PASSI = [
  { el: 'r-video', v: '0.1.0', t: 'Il video', d: 'Scegli un video dal PC oppure incolla un link di YouTube e tocca «Scarica». Il cursore regola quanto si sente l\'audio del video.' },
  { el: 'r-metronomo', v: '0.1.0', t: 'Il metronomo', d: 'Più lento con −, più veloce con +. Acceso, batte il tempo mentre suoni e registri. «Batti il tempo»: toccalo 4 volte a ritmo.' },
  { el: 'teste-tracce', v: '0.1.0', t: 'Le tracce', d: 'Ogni voce ha la sua traccia: tocca il nome per sceglierla. M la fa tacere, S fa sentire solo lei, il cursore è il volume.' },
  { el: 'b-traccia', v: '0.1.0', t: 'Nuova traccia', d: 'Per l\'a cappella aggiungi una traccia per ogni voce: accordo, percussioni, cantato.' },
  { el: 'b-rec', v: '0.1.0', t: 'Registra', d: 'Registra sulla traccia scelta, dal punto dove sei. Con il conto senti 4 battiti prima di partire. Tocca di nuovo per fermare (o il tasto R).' },
  { el: 'b-play', v: '0.1.0', t: 'Ascolta', d: 'Play e pausa (anche con la barra spaziatrice). Tocca il righello per spostarti; trascina una ripresa per metterla a tempo.' },
  { el: 'b-annulla', v: '0.1.0', t: 'Annulla', d: 'Hai sbagliato? «Annulla» (o Ctrl+Z) torna indietro. Le riprese restano salvate sul PC.' },
  { el: 'b-esporta', v: '0.1.0', t: 'Esporta il video', d: 'Mette insieme video e voci e ti apre la cartella con il file pronto per Instagram e i social.' },
  { el: 'b-storia', v: '0.2.0', t: 'Spillo Pio', d: 'Il gatto dell\'icona è Spillo Pio, il gatto di Emmanuel, con i suoi occhi. Tocca qui per la storia di Spillis.' },
];
let passo = -1, soloNovita = null;
async function statoTutorial() { try { return await api('GET', '/api/stato'); } catch (e) { return {}; } }
function vNum(v) { return v.split('.').map(Number).reduce((a, x) => a * 1000 + x, 0); }
async function preparaTutorial() {
  const st = await statoTutorial();
  if (!st.tutorial_visto) { apriTutorial(); return; }
  const nuovi = PASSI.filter((p) => vNum(p.v) > vNum(st.tutorial_visto));
  if (nuovi.length) { $('novita').hidden = false; $('novita').textContent = nuovi.length + (nuovi.length === 1 ? ' novità' : ' novità'); soloNovita = nuovi; }
}
function apriTutorial() {
  api('PUT', '/api/stato', { tutorial_visto: VERSION }).catch(() => {});
  const list = soloNovita && soloNovita.length ? soloNovita : PASSI;
  $('novita').hidden = true; soloNovita = null;
  passo = 0; $('tour').hidden = false;
  mostraPasso(list);
}
function chiudiTutorial() { $('tour').hidden = true; passo = -1; }
function mostraPasso(list) {
  const p = list[passo], el = $(p.el);
  el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  const r = el.getBoundingClientRect(), pad = 6;
  const luce = $('tour-luce');
  luce.style.left = (r.left - pad) + 'px'; luce.style.top = (r.top - pad) + 'px';
  luce.style.width = (r.width + pad * 2) + 'px'; luce.style.height = (r.height + pad * 2) + 'px';
  const b = $('tour-bolla');
  b.innerHTML = '<small>Passo ' + (passo + 1) + ' di ' + list.length + '</small><h3>' + esc(p.t) + '</h3><p>' + esc(p.d) + '</p>' +
    '<div class="bottoni"><button class="b" id="t-esci">Esci</button><span><button class="b" id="t-indietro"' + (passo ? '' : ' disabled') +
    '>Indietro</button> <button class="b primario" id="t-avanti">' + (passo === list.length - 1 ? 'Fine' : 'Avanti') + '</button></span></div>';
  // the bubble stays fully on screen, next to the lit button without covering it
  const bw = b.offsetWidth, bh = b.offsetHeight, W = innerWidth, H = innerHeight, m = 12;
  let x, y;
  if (r.right + m + bw <= W) { x = r.right + m; y = r.top; }
  else if (r.left - m - bw >= 0) { x = r.left - m - bw; y = r.top; }
  else if (r.bottom + m + bh <= H) { x = r.left; y = r.bottom + m; }
  else { x = r.left; y = r.top - m - bh; }
  x = Math.max(m, Math.min(W - bw - m, x)); y = Math.max(m, Math.min(H - bh - m, y));
  b.style.left = x + 'px'; b.style.top = y + 'px';
  $('t-esci').onclick = chiudiTutorial;
  $('t-indietro').onclick = () => { passo--; mostraPasso(list); };
  $('t-avanti').onclick = () => { if (passo === list.length - 1) return chiudiTutorial(); passo++; mostraPasso(list); };
  $('t-avanti').focus();
}

/* ---------------- wiring ---------------- */
function collega() {
  $('b-play').onclick = playPausa;
  $('b-stop').onclick = () => { stop(); disegnaTestina(); };
  $('b-inizio').onclick = () => vai(0);
  $('b-rec').onclick = registra;
  $('b-traccia').onclick = aggiungiTraccia;
  $('b-annulla').onclick = annulla;
  $('b-esporta').onclick = esporta;
  $('b-progetti').onclick = progetti;
  $('b-condividi').onclick = condividi;
  $('b-tutorial').onclick = apriTutorial;
  $('b-storia').onclick = storia;
  $('b-tema').onclick = () => { const t = document.documentElement.dataset.tema === 'giorno' ? 'notte' : 'giorno'; localStorage.setItem('spillis-tema', t); tema(t); };
  $('file').onchange = (e) => { videoDaFile(e.target.files[0]); e.target.value = ''; };
  $('b-link').onclick = videoDaLink;
  $('link').onkeydown = (e) => { if (e.key === 'Enter') videoDaLink(); };
  $('vol-orig').oninput = (e) => { S.p.volume_originale = Number(e.target.value); aggiornaVolumi(); aggiornaEtichette(); salva(); };
  $('ritardo').oninput = (e) => { S.p.ritardo = Number(e.target.value); aggiornaEtichette(); salva(); };
  $('zoom').oninput = (e) => { S.p.zoom = Number(e.target.value); disegna(); salva(); };
  $('bpm-meno').onclick = () => impostaBpm(S.p.bpm - 1);
  $('bpm-piu').onclick = () => impostaBpm(S.p.bpm + 1);
  $('bpm').onchange = (e) => impostaBpm(e.target.value);
  $('b-metro').onclick = () => impostaMetronomo(!S.p.metronomo);
  $('b-tap').onclick = batti;
  $('conteggio').onchange = (e) => { S.p.conteggio = e.target.checked; salva(); };
  $('nome').onchange = () => { ricorda(); S.p.nome = $('nome').value.trim() || 'Progetto nuovo'; salva(); };
  $('righello').onpointerdown = (e) => vai(xToT(e));
  $('onda').parentElement.onpointerdown = (e) => vai(xToT(e));
  $('velo').onclick = (e) => { if (e.target === $('velo') && !$('finestra').querySelector('.ruota')) chiudiFinestra(); };
  $('corsie').onwheel = (e) => {
    if (e.ctrlKey) { e.preventDefault(); const z = Math.max(15, Math.min(300, zoom() * (e.deltaY < 0 ? 1.15 : 0.87))); S.p.zoom = Math.round(z); $('zoom').value = S.p.zoom; disegna(); }
  };
  document.addEventListener('keydown', (e) => {
    if (!$('tour').hidden) { if (e.key === 'Escape') chiudiTutorial(); return; }
    if (!$('velo').hidden) { if (e.key === 'Escape' && !$('finestra').querySelector('.ruota')) chiudiFinestra(); return; }
    const typing = e.target.matches('input[type=text], input:not([type]), input[type=number]');
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !typing) { e.preventDefault(); return annulla(); }
    if (typing) return;
    if (e.code === 'Space') { e.preventDefault(); playPausa(); }
    else if (e.key === 'r' || e.key === 'R') registra();
    else if (e.key === 'Escape') { stop(); disegnaTestina(); }
    else if (e.key === 'Home') vai(0);
    else if ((e.key === 'Delete' || e.key === 'Backspace') && S.sel) togliClip(S.sel);
  });
  matchMedia('(prefers-color-scheme: light)').addEventListener('change', (m) => { if (!localStorage.getItem('spillis-tema')) tema(m.matches ? 'giorno' : 'notte'); });
  addEventListener('resize', () => { if (passo < 0) disegna(); });
}

(async function avvio() {
  tema(document.documentElement.dataset.tema);
  collega();
  try { await carica(); } catch (e) { avviso('Il programma non risponde: chiudi e riapri Spillis. (' + esc(e.message) + ')', 'errore', 0); return; }
  preparaTutorial();
})();
