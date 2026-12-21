/* © 2026 Emmanuel Surace (Garadron). Uso gratuito non commerciale: vedi LICENSE e LICENZA.md. */
'use strict';
const $ = (id) => document.getElementById(id);
const VERSION = '0.7.0';

const S = {
  p: null,              // the project (saved on disk by the server)
  stato: {},            // app state kept by the server (tutorial, chosen microphone and headphones)
  ctx: null,            // AudioContext
  buf: {},              // take file -> AudioBuffer
  peaks: {},            // take file -> Float32Array of peaks (100 per second)
  orig: null,           // peaks of the video's own audio
  pos: 0,               // playhead, seconds on the timeline
  playing: false, startCtx: 0, startPos: 0, sources: [], gains: {}, master: null, metroGain: null,
  rec: null,            // recording in progress
  mic: null, micStream: null, micId: '', micNome: '', micVoluto: false, micFallito: null, analyser: null,
  livello: 0, livelloMax: 0, picco: -1e9, inProva: false, provaBuf: null, uscitaId: null,
  stem: null,           // the video's voice and music apart: {voci, musica: AudioBuffer, pv, pm: peaks, chiave}
  ia: null, iaTimer: null, iaVisti: {},  // the AI jobs (downloads, parting, lines), as the server last told them
  battuta: null,        // the chosen line: REC records just that one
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
// a message at the bottom: it goes away by itself (an error stays longer) and ✕ closes it at once; while the pointer
// is on it, it waits. durata 0: it stays until closed, only for what must not be missed. fisso: no ✕ (the update)
function avviso(html, tipo, durata, fisso) {
  const a = $('avviso');
  a.innerHTML = '<div class="avviso-testo">' + html + '</div>' +
    (fisso ? '' : '<button class="b piccolo chiudi" title="Chiudi" aria-label="Chiudi il messaggio">✕</button>');
  a.className = 'avviso' + (tipo ? ' ' + tipo : '');
  a.hidden = false;
  const tempo = durata === 0 ? 0 : (durata || (tipo === 'errore' ? 12000 : 4000));
  const via = () => { clearTimeout(avvisoTimer); if (tempo) avvisoTimer = setTimeout(() => { a.hidden = true; }, tempo); };
  if (!fisso) a.querySelector('.chiudi').onclick = () => { clearTimeout(avvisoTimer); a.hidden = true; };
  a.onmouseenter = () => clearTimeout(avvisoTimer);
  a.onmouseleave = via;
  via();
}
function finestra(html) { lasciaTrova(); $('finestra').innerHTML = html; $('velo').hidden = false; }
function chiudiFinestra() { $('velo').hidden = true; lasciaTrova(); }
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
  S.buf = {}; S.peaks = {}; S.orig = null; S.pos = 0; S.undo = []; S.sel = null; S.stem = null; S.battuta = null;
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
  adottaBattute(S.p.trascrizione, false); // lines written while the page was closed
  aggiornaRec();
  disegna();
  caricaSeparazione();
  seguiIA();
}
function salva(subito) {
  $('salvato').textContent = 'salvo…';
  clearTimeout(S.saveTimer);
  const go = async (volta) => {
    try { await api('PUT', '/api/progetto?id=' + S.p.id, S.p); $('salvato').textContent = 'salvato'; }
    catch (e) {
      // the server may be switching to a new version for a moment: try again before saying anything
      if (volta < 6) { S.saveTimer = setTimeout(() => go(volta + 1), 1000); return; }
      $('salvato').textContent = 'non salvato'; avviso('Non sono riuscito a salvare: ' + esc(e.message), 'errore');
    }
  };
  if (subito) return go(0);
  S.saveTimer = setTimeout(() => go(0), 400);
}
async function conRiprova(fare, volte) {
  for (let i = 0; ; i++) {
    try { return await fare(); }
    catch (e) { if (i >= (volte || 6)) throw e; await new Promise((r) => setTimeout(r, 1000)); }
  }
}
function ricorda() {
  S.undo.push(JSON.stringify(S.p));
  if (S.undo.length > 100) S.undo.shift();
  $('b-annulla').disabled = false;
}
function annulla() {
  if (!S.undo.length || S.rec) return;
  const sep = S.p.separazione, tr = S.p.trascrizione; // the server's: an undo does not bring back old ones
  S.p = JSON.parse(S.undo.pop());
  S.p.separazione = sep; S.p.trascrizione = tr;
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
  ['voci', 'musica'].forEach((k) => {
    const g = S.gains['_' + k];
    if (g) g.gain.setTargetAtTime(volumeOrig(k), S.ctx.currentTime, 0.01);
  });
  $('video').volume = Math.min(1, S.p.volume_originale ?? 1);
  $('video').muted = !!S.stem; // with the voice and music apart, the sound comes from them
}
function originali() {
  if (!S.p.originali) S.p.originali = { voci: { volume: 1, muto: false }, musica: { volume: 1, muto: false } };
  return S.p.originali;
}
function volumeOrig(k) { const o = originali()[k]; return o.muto ? 0 : (S.p.volume_originale ?? 1) * o.volume; }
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
  if (S.stem) {
    ['voci', 'musica'].forEach((k) => {
      const b = S.stem[k];
      if (!b || S.startPos >= b.duration) return;
      let g = S.gains['_' + k];
      if (!g) { g = S.gains['_' + k] = ctx.createGain(); g.connect(S.master); }
      g.gain.value = volumeOrig(k);
      const src = ctx.createBufferSource();
      src.buffer = b; src.connect(g);
      src.start(S.startCtx, S.startPos);
      S.sources.push(src);
    });
  }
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
  if (S.inProva) return;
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
// click or drag along the timeline (the ruler, the yellow line, an empty spot of a lane): the line follows the
// pointer and the video shows that frame; if it was playing, it goes on from where you let go
function scorri(e) {
  if (e.button !== 0 || S.rec || S.inProva) return;
  e.preventDefault();
  const el = e.currentTarget, suonava = S.playing;
  if (suonava) ferma();
  let t = xToT(e), raf = 0;
  const metti = () => {
    raf = 0;
    S.pos = Math.max(0, Math.min(durata(), t));
    if (S.p.video) $('video').currentTime = Math.min(S.pos, $('video').duration || 0);
    disegnaTestina();
  };
  metti();
  try { el.setPointerCapture(e.pointerId); } catch (err) { /* the pointer is gone already */ }
  el.onpointermove = (m) => { t = xToT(m); if (!raf) raf = requestAnimationFrame(metti); };
  el.onpointerup = el.onpointercancel = () => {
    el.onpointermove = el.onpointerup = el.onpointercancel = null;
    if (raf) { cancelAnimationFrame(raf); metti(); }
    if (suonava) suona();
  };
}
function giro() {
  if (!S.playing) return;
  const t = posizione();
  if (S.rec && S.rec.fine != null && t >= S.rec.fine) { fineRegistrazione(); return; } // the line is over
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

/* ---------------- microphone and headphones ---------------- */
// the raw voice: no echo cancelling, no noise gate, no automatic volume (they ruin singing)
const VOCE = { echoCancellation: false, noiseSuppression: false, autoGainControl: false };
const PUO_USCITA = typeof AudioContext !== 'undefined' && 'setSinkId' in AudioContext.prototype;
const TESTO_PROVA = 'Prova: registra 3 secondi e riascolta';
async function salvaStato(campi) {
  Object.assign(S.stato, campi);
  try { await api('PUT', '/api/stato', campi); }
  catch (e) { avviso('Non sono riuscito a ricordare la scelta: ' + esc(e.message), 'errore'); }
}
async function periferiche() {
  if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) return { mic: [], out: [] };
  const all = await navigator.mediaDevices.enumerateDevices();
  // Windows lists each device again as «communications»: one entry is enough
  const tieni = (kind) => all.filter((d) => d.kind === kind && d.deviceId !== 'communications');
  return { mic: tieni('audioinput'), out: tieni('audiooutput') };
}
function pulito(label) { return String(label || '').replace(/^(Predefinito|Default)\s*-\s*/i, '').trim(); }
// the remembered device: same id, or the same name if Windows gave it a new id
function trova(list, ricordato) {
  if (!ricordato || !ricordato.id) return null;
  return list.find((d) => d.deviceId === ricordato.id) || list.find((d) => d.label && pulito(d.label) === ricordato.nome) || null;
}
function riempi(sel, list, ricordato, parola) {
  const def = list.find((d) => d.deviceId === 'default');
  const altri = list.filter((d) => d.deviceId && d.deviceId !== 'default');
  const conosciuti = list.some((d) => d.label);
  const nomeDef = def && pulito(def.label);
  sel.innerHTML = '';
  sel.add(new Option('Quello di Windows' + (nomeDef ? ' (' + nomeDef + ')' : ''), ''));
  altri.forEach((d, i) => sel.add(new Option(pulito(d.label) || (parola + ' ' + (i + 1)), d.deviceId)));
  const t = trova(altri, ricordato);
  sel.value = t ? t.deviceId : '';
  if (!t && ricordato && ricordato.id) {
    // remembered but not here: it stays in the menu, so the choice is not lost
    const o = new Option(ricordato.nome + (conosciuti ? ' (non collegato)' : ''), ricordato.id);
    o.disabled = conosciuti;
    sel.add(o);
    if (!conosciuti) sel.value = ricordato.id;
  }
  return t;
}
async function mostraPeriferiche() {
  let liste;
  try { liste = await periferiche(); } catch (e) { return; }
  const { mic, out } = liste;
  const ric = S.stato.microfono;
  const m = riempi($('mic-scelta'), mic, ric, 'Microfono');
  const id = m ? m.deviceId : '';
  if (ric && ric.id && mic.some((d) => d.label)) {
    if (!m && S.mancante !== ric.id) {
      S.mancante = ric.id;
      avviso('Non trovo «' + esc(ric.nome) + '»: per ora uso il microfono di Windows. Quando lo ricolleghi, Spillis lo riprende da solo.', '', 8000);
    } else if (m && S.mancante === ric.id) {
      S.mancante = null;
      avviso('Ho ritrovato «' + esc(ric.nome) + '»: lo uso di nuovo.');
    }
  }
  if (S.micVoluto && !S.rec && !S.inProva && !S.aprendo && !document.hidden &&
      (!S.micStream || (S.micId !== id && S.micFallito !== id))) apriMicrofono().catch(erroreMicrofonoQuieto);
  $('uscita-riga').hidden = !PUO_USCITA;
  if (PUO_USCITA) {
    const u = riempi($('uscita-scelta'), out, S.stato.uscita, 'Cuffie');
    const uid = u ? u.deviceId : '';
    if (S.uscitaId !== uid) usaUscita(uid);
  }
  bloccaPeriferiche(!!(S.rec || S.inProva));
}
// one microphone; when it does not open, the error carries its name (to say which one is busy)
async function apri(id, nome) {
  try { return await navigator.mediaDevices.getUserMedia({ audio: id ? { ...VOCE, deviceId: { exact: id } } : VOCE }); }
  catch (e) { try { e.nome = nome; } catch (x) { /* a frozen error: no name, then */ } throw e; }
}
async function apriMicrofono() {
  if (S.aprendo) return S.aprendo;
  S.aprendo = (async () => {
    const ctx = creaAudio();
    const { mic } = await periferiche().catch(() => ({ mic: [] }));
    const voluto = trova(mic, S.stato.microfono);
    const def = mic.find((d) => d.deviceId === 'default');
    const nomeDef = (def && pulito(def.label)) || 'Il microfono di Windows';
    let id = voluto ? voluto.deviceId : '';
    let stream;
    try {
      stream = await apri(id, id ? pulito(voluto.label) || 'Il microfono scelto' : nomeDef);
      if (S.micFallito === id) S.micFallito = null;
    } catch (e) {
      if (!id || e.name === 'NotAllowedError' || e.name === 'SecurityError') throw e;
      S.micFallito = id; // the chosen one does not answer: Windows' own, for now
      avviso('«' + esc(e.nome) + '» non risponde (forse lo usa un altro programma): per ora uso quello di Windows. ' +
        '<button class="b piccolo" onclick="trovaMicrofono()">Trova il microfono giusto</button>', '', 10000);
      id = '';
      stream = await apri('', nomeDef);
    }
    S.micOccupato = null;
    chiudiMicrofono();
    const track = stream.getAudioTracks()[0];
    S.micStream = stream; S.micId = id; S.micNome = pulito(track && track.label); S.micVoluto = true; S.micNegato = false;
    const ric = S.stato.microfono;
    if (id && ric && ric.id !== id) salvaStato({ microfono: { id, nome: ric.nome } }); // found again by its name: keep the new id
    S.mic = ctx.createMediaStreamSource(stream);
    S.analyser = ctx.createAnalyser(); S.analyser.fftSize = 2048;
    S.mic.connect(S.analyser);
    if (track) track.onended = microfonoStaccato;
    if (!S.workletPronto) {
      await ctx.audioWorklet.addModule(URL.createObjectURL(new Blob([WORKLET], { type: 'text/javascript' })));
      S.workletPronto = true;
    }
    $('b-mic-on').hidden = true;
    if (!S.livelloRaf) S.livelloRaf = requestAnimationFrame(giroLivello);
    await mostraPeriferiche(); // the names are known only after the permission
  })();
  try { return await S.aprendo; } finally { S.aprendo = null; }
}
function chiudiMicrofono() {
  if (S.micStream) S.micStream.getTracks().forEach((t) => { t.onended = null; t.stop(); });
  try { if (S.mic) S.mic.disconnect(); } catch (e) { /* already off */ }
  S.micStream = null; S.mic = null; S.analyser = null; S.livello = 0;
  disegnaLivello(performance.now());
}
function microfonoStaccato() {
  const eraRec = !!S.rec;
  chiudiMicrofono();
  if (eraRec) {
    fineRegistrazione();
    avviso('Il microfono si è staccato: ho fermato la registrazione e ho tenuto quello che c\'era.', 'errore', 15000);
  }
  mostraPeriferiche();
}
async function microfono() {
  await audio();
  if (!S.mic) await apriMicrofono();
  return S.mic;
}
function erroreMicrofono(e) {
  erroreMicrofonoQuieto(e);
  const n = e && e.name;
  if (n === 'NotReadableError' || n === 'AbortError') {
    return trovaMicrofono('<b>«' + esc(e.nome || 'Il microfono') + '» adesso è occupato</b>: lo sta usando un altro programma, che non lo divide. ' +
      'Di solito Windows lascia usare lo stesso microfono a più programmi insieme (Discord, OBS e Spillis): con questo ingresso adesso no. ' +
      'Scegli qui sotto un altro ingresso della tua scheda audio.');
  }
  let testo = 'Spillis ha bisogno del permesso per il microfono. In alto a sinistra, nella barra della finestra, tocca il lucchetto e scegli «Consenti» per il microfono, poi riprova.';
  if (n === 'NotFoundError' || n === 'OverconstrainedError') testo = 'Non trovo nessun microfono. Collegalo al PC e riprova: Spillis lo vede da solo.';
  else if (n === 'NotReadableError' || n === 'AbortError') testo = 'Il microfono è occupato da un altro programma che lo tiene tutto per sé. Chiudi quel programma, oppure scegli un altro microfono, poi riprova.';
  finestra('<h2>Il microfono non risponde</h2><p>' + esc(testo) + '</p>' +
    '<div class="bottoni"><button class="b primario" onclick="chiudiFinestra()">Ho capito</button></div>');
}
function erroreMicrofonoQuieto(e) {
  S.micNegato = !!e && (e.name === 'NotAllowedError' || e.name === 'SecurityError');
  S.micOccupato = e && (e.name === 'NotReadableError' || e.name === 'AbortError') ? (e.nome || 'Il microfono') : null;
  $('b-mic-on').hidden = false;
  disegnaLivello(performance.now());
  console.warn('microfono', e);
}
function bloccaPeriferiche(on) { $('mic-scelta').disabled = on; $('uscita-scelta').disabled = on; }
async function usaUscita(id, avvisa) {
  creaAudio();
  try {
    if (PUO_USCITA && S.ctx.sinkId !== id) await S.ctx.setSinkId(id);
    const v = $('video');
    if (v.setSinkId && v.sinkId !== id) await v.setSinkId(id);
    S.uscitaId = id;
    return true;
  } catch (e) {
    if (avvisa) avviso('Non riesco a usare queste cuffie: ' + esc(e.message), 'errore');
    return false;
  }
}
// the level meter: the loudest sample of each frame, falling back slowly
function giroLivello() {
  S.livelloRaf = 0;
  const a = S.analyser;
  let pk = 0;
  if (a) {
    if (!S.livelloBuf || S.livelloBuf.length !== a.fftSize) S.livelloBuf = new Float32Array(a.fftSize);
    a.getFloatTimeDomainData(S.livelloBuf);
    for (let i = 0; i < S.livelloBuf.length; i++) { const v = Math.abs(S.livelloBuf[i]); if (v > pk) pk = v; }
  }
  const now = performance.now();
  S.livello = Math.max(pk, S.livello * 0.92);
  if (pk > S.livelloMax) S.livelloMax = pk;
  if (pk >= 0.98) S.picco = now;
  disegnaLivello(now);
  if (a) S.livelloRaf = requestAnimationFrame(giroLivello);
}
function disegnaLivello(now) {
  const db = 20 * Math.log10(Math.max(1e-5, S.livello));
  const f = Math.max(0, Math.min(1, (db + 60) / 60));
  const el = $('mic-livello');
  el.firstElementChild.style.width = (f * 100).toFixed(1) + '%';
  const pct = String(Math.round(f * 100));
  if (el.getAttribute('aria-valuenow') !== pct) el.setAttribute('aria-valuenow', pct);
  const troppo = now - S.picco < 1500;
  el.classList.toggle('troppo', troppo);
  el.classList.toggle('forte', !troppo && db > -6);
  let testo;
  if (!S.micStream) {
    testo = S.micNegato ? 'Il permesso per il microfono è negato: tocca il lucchetto in alto a sinistra e scegli «Consenti».'
      : S.micOccupato ? '«' + S.micOccupato + '» è occupato da un altro programma: tocca «Trova il microfono giusto».'
        : 'Il microfono è spento: tocca «Accendi il microfono». Il permesso si dà una volta sola.';
  } else if (S.ctx.state !== 'running') testo = 'Tocca un punto qualsiasi della finestra per vedere il livello.';
  else if (troppo) testo = 'Troppo forte: allontanati un po\' dal microfono.';
  else testo = 'Parla: la barra si muove. In uso: ' + (S.micNome || 'il microfono di Windows') + '.';
  if ($('mic-stato').textContent !== testo) $('mic-stato').textContent = testo;
  $('mic-stato').classList.toggle('attenzione', troppo || !!S.micNegato || (!S.micStream && !!S.micOccupato));
}

/* ---------------- the right microphone: all of them at once, each with its level ---------------- */
// a sound card like the RØDECaster gives Windows many inputs (the faders, Chat, the main mix): speak, and the one that
// moves is yours. The ones another program keeps for itself say so.
async function trovaMicrofono(perche) {
  if (S.rec || S.inProva) return;
  const ctx = creaAudio();
  if (ctx.state !== 'running') ctx.resume().catch(() => {});
  let list = [];
  try { list = (await periferiche()).mic; } catch (e) { /* none */ }
  if (!list.some((d) => d.label)) { // no permission yet: ask once, then the names are there
    try { (await navigator.mediaDevices.getUserMedia({ audio: true })).getTracks().forEach((x) => x.stop()); }
    catch (e) { if (e.name === 'NotAllowedError' || e.name === 'SecurityError') return erroreMicrofono(e); }
    try { list = (await periferiche()).mic; } catch (e) { /* none */ }
  }
  list = list.filter((d) => d.deviceId && d.deviceId !== 'default')
    .sort((a, b) => pulito(a.label).localeCompare(pulito(b.label), 'it', { numeric: true }));
  finestra('<h2>Trova il microfono giusto</h2>' + (perche ? '<p>' + perche + '</p>' : '') +
    '<p>Spillis ascolta tutti gli ingressi insieme: quando parli, la barra del tuo microfono si muove. Poi tocca «Usa questo», e Spillis se lo ricorda.</p>' +
    '<div class="tr-fase"><span id="tr-fase" aria-live="polite">Apro gli ingressi…</span>' +
    '<button class="b piccolo" id="tr-ancora" hidden>Riprova</button></div>' +
    '<div class="trova" id="trova"></div>' +
    '<div class="bottoni"><button class="b" id="tr-chiudi">Chiudi</button></div>');
  $('tr-chiudi').onclick = chiudiFinestra;
  $('tr-ancora').onclick = riconosciVoce;
  if (!list.length) { $('trova').innerHTML = '<p class="nota">Non trovo nessun microfono: collegalo al PC e riprova.</p>'; return; }
  const T = S.trova = { righe: [], raf: 0, buf: new Float32Array(1024) };
  list.forEach((d) => {
    const r = { id: d.deviceId, nome: pulito(d.label) || 'Microfono', livello: 0, max: -100 };
    r.el = document.createElement('div');
    r.el.className = 'tr-riga';
    r.el.dataset.id = d.deviceId;
    r.el.innerHTML = '<div class="tr-nome"><b></b><small>lo apro…</small></div><div class="livello"><div></div></div>' +
      '<button class="b piccolo" disabled>Usa questo</button>';
    r.el.querySelector('b').textContent = r.nome + (S.micStream && S.micId === r.id ? ' (quello di adesso)' : '');
    r.stato = r.el.querySelector('small'); r.barra = r.el.querySelector('.livello div'); r.btn = r.el.querySelector('button');
    r.btn.onclick = () => usaMicrofono(r.id, r.nome);
    $('trova').appendChild(r.el);
    T.righe.push(r);
  });
  await Promise.all(T.righe.map(async (r) => {
    try {
      const s = await navigator.mediaDevices.getUserMedia({ audio: { ...VOCE, deviceId: { exact: r.id } } });
      if (S.trova !== T) { s.getTracks().forEach((x) => x.stop()); return; } // closed meanwhile
      r.stream = s; r.src = ctx.createMediaStreamSource(s); r.an = ctx.createAnalyser(); r.an.fftSize = 1024;
      r.src.connect(r.an);
      r.stato.textContent = 'funziona'; r.btn.disabled = false;
    } catch (e) {
      r.el.classList.add('spento');
      r.stato.textContent = e.name === 'NotReadableError' || e.name === 'AbortError'
        ? 'occupato: lo tiene un altro programma' : 'non risponde';
    }
  }));
  if (S.trova !== T) return;
  T.righe.filter((r) => !r.an).forEach((r) => $('trova').appendChild(r.el)); // the busy ones at the bottom
  if (!T.raf) T.raf = requestAnimationFrame(giroTrova);
  riconosciVoce();
}
// which input is your voice: the loudest moment of each one during a little silence, then while you speak. A steady
// hum, a game on the capture card or music sound the same in both; the voice rises far above its silence.
async function riconosciVoce() {
  const T = S.trova;
  if (!T || T.riconosco) return;
  if (!T.righe.some((r) => r.an)) { $('tr-fase').textContent = 'Nessun ingresso si è aperto: chiudi il programma che li tiene, poi riprova.'; return; }
  T.riconosco = true;
  $('tr-ancora').hidden = true;
  T.righe.forEach((r) => { r.el.classList.remove('sembra'); if (r.an) r.stato.textContent = 'funziona'; });
  const misura = (ms) => new Promise((res) => {
    T.righe.forEach((r) => { r.max = -100; });
    setTimeout(() => res(new Map(T.righe.map((r) => [r, r.max]))), ms);
  });
  $('tr-fase').textContent = 'Un attimo di silenzio…';
  const zitto = await misura(2000);
  if (S.trova !== T) return;
  $('tr-fase').textContent = 'Adesso parla o canta qualcosa…';
  const voce = await misura(3000);
  if (S.trova !== T) return;
  T.riconosco = false;
  let meglio = null, salto = 12;
  T.righe.forEach((r) => {
    if (!r.an || voce.get(r) < -45) return;
    const d = voce.get(r) - Math.max(zitto.get(r), -70);
    if (d > salto) { salto = d; meglio = r; }
  });
  $('tr-ancora').hidden = false;
  if (!meglio) {
    $('tr-fase').textContent = 'Non ho sentito la tua voce: tocca «Riprova», oppure guarda quale barra si muove mentre parli.';
    return;
  }
  meglio.el.classList.add('sembra');
  meglio.stato.textContent = 'è questo: qui la tua voce si sente';
  $('tr-fase').textContent = 'Trovato: «' + meglio.nome + '». Tocca «Usa questo».';
  $('trova').prepend(meglio.el); // first in the list, where it is seen at once
  $('trova').scrollTop = 0;
}
function giroTrova() {
  const T = S.trova;
  if (!T) return;
  T.righe.forEach((r) => {
    if (!r.an) return;
    r.an.getFloatTimeDomainData(T.buf);
    let pk = 0;
    for (let i = 0; i < T.buf.length; i++) { const v = Math.abs(T.buf[i]); if (v > pk) pk = v; }
    r.livello = Math.max(pk, r.livello * 0.92);
    r.max = Math.max(r.max, 20 * Math.log10(Math.max(1e-5, pk)));
    const lv = 20 * Math.log10(Math.max(1e-5, r.livello));
    r.barra.style.width = (Math.max(0, Math.min(1, (lv + 60) / 60)) * 100).toFixed(1) + '%';
  });
  T.raf = requestAnimationFrame(giroTrova);
}
function lasciaTrova() {
  const T = S.trova;
  if (!T) return;
  S.trova = null;
  cancelAnimationFrame(T.raf);
  T.righe.forEach((r) => {
    try { if (r.src) r.src.disconnect(); } catch (e) { /* off already */ }
    if (r.stream) r.stream.getTracks().forEach((x) => x.stop());
  });
}
async function usaMicrofono(id, nome) {
  chiudiFinestra();
  await salvaStato({ microfono: { id, nome } });
  S.micVoluto = true; S.micFallito = null; S.mancante = null; S.micOccupato = null;
  try { await apriMicrofono(); avviso('Microfono: ' + esc(S.micNome || nome) + '. Spillis se lo ricorda.'); }
  catch (err) { erroreMicrofono(err); }
}
// the check: 3 seconds of voice, then you hear yourself through the chosen headphones
async function prova() {
  if (S.rec || S.inProva) return;
  try { await microfono(); } catch (e) { return erroreMicrofono(e); }
  const ctx = await audio();
  ferma(); disegnaTestina();
  S.inProva = true;
  bloccaPeriferiche(true);
  $('b-rec').disabled = true;
  const b = $('b-prova');
  b.classList.add('registrando');
  $('prova-esito').hidden = true;
  const node = new AudioWorkletNode(ctx, 'spillis-rec');
  const sink = ctx.createGain(); sink.gain.value = 0;
  S.mic.connect(node); node.connect(sink); sink.connect(ctx.destination);
  const sr = ctx.sampleRate, serve = 3 * sr, parti = [];
  let presi = 0;
  node.port.onmessage = (ev) => { if (presi < serve) { parti.push(ev.data.d); presi += ev.data.d.length; } };
  const t0 = performance.now();
  await new Promise((res) => {
    const tick = () => {
      const left = 3 - (performance.now() - t0) / 1000;
      b.textContent = 'Parla adesso… ' + Math.max(1, Math.ceil(left));
      if (presi >= serve || left < -1.5) return res(); // no sound at all: stop anyway
      setTimeout(tick, 100);
    };
    tick();
  });
  node.port.onmessage = null;
  try { if (S.mic) S.mic.disconnect(node); } catch (e) { /* the mic went away */ }
  node.disconnect(); sink.disconnect();
  const n = Math.min(presi, serve);
  let pk = 0;
  S.provaBuf = null;
  if (n > sr * 0.5) {
    const data = new Float32Array(n);
    let o = 0;
    for (const p of parti) { const d = p.subarray(0, Math.min(p.length, n - o)); data.set(d, o); o += d.length; if (o >= n) break; }
    for (let i = 0; i < n; i++) { const v = Math.abs(data[i]); if (v > pk) pk = v; }
    S.provaBuf = ctx.createBuffer(1, n, sr);
    S.provaBuf.copyToChannel(data, 0);
  }
  S.provaPicco = pk;
  let cls = 'bene', testo = 'Ti sento bene: sei pronto per registrare.';
  if (!S.provaBuf) { cls = 'male'; testo = 'Dal microfono non è arrivato niente. Guarda di aver scelto quello giusto qui sopra.'; }
  else if (pk < 0.03) { cls = 'male'; testo = 'Ti sento appena: avvicinati al microfono, oppure guarda di aver scelto quello giusto qui sopra.'; }
  else if (pk >= 0.98) { cls = 'male'; testo = 'Troppo forte, la voce si rompe: allontanati un po\', oppure abbassa il microfono nelle impostazioni audio di Windows.'; }
  $('prova-esito').innerHTML = '<p class="' + cls + '">' + esc(testo) + '</p>' +
    '<div class="riga"><small>Con «' + esc(S.micNome || 'il microfono di Windows') + '»</small>' +
    (S.provaBuf ? '<button class="b piccolo" id="b-riascolta">Riascolta</button>' : '') + '</div>';
  $('prova-esito').hidden = false;
  if (S.provaBuf) { $('b-riascolta').onclick = riascolta; await riascolta(); }
  S.inProva = false;
  b.classList.remove('registrando'); b.textContent = TESTO_PROVA;
  bloccaPeriferiche(false);
  $('b-rec').disabled = false;
}
async function riascolta() {
  if (!S.provaBuf || S.rec) return;
  const ctx = await audio();
  if (S.provaSrc) { try { S.provaSrc.stop(); } catch (e) { /* ended */ } }
  const src = ctx.createBufferSource();
  src.buffer = S.provaBuf; src.connect(ctx.destination);
  S.provaSrc = src;
  $('b-prova').textContent = 'Riascolto…';
  await new Promise((res) => { src.onended = res; src.start(); });
  if (S.provaSrc === src) S.provaSrc = null;
  if (!S.inProva) $('b-prova').textContent = TESTO_PROVA;
}

/* ---------------- recording ---------------- */
const WORKLET = `class R extends AudioWorkletProcessor{process(i){const c=i[0]&&i[0][0];if(c)this.port.postMessage({t:currentTime,d:c.slice(0)});return true}}registerProcessor('spillis-rec',R);`;
async function registra() {
  if (S.rec) return fineRegistrazione();
  if (S.inProva) return;
  let t = tracciaScelta();
  if (!t) { aggiungiTraccia(); t = tracciaScelta(); }
  try { await microfono(); }
  catch (e) { return erroreMicrofono(e); }
  bloccaPeriferiche(true);
  $('b-prova').disabled = true;
  ferma();
  const ctx = S.ctx;
  const node = new AudioWorkletNode(ctx, 'spillis-rec');
  const sink = ctx.createGain(); sink.gain.value = 0;
  S.mic.connect(node); node.connect(sink); sink.connect(ctx.destination);
  // one line: the video starts a little before it, the take keeps only the line, and stops by itself at its end
  const bt = battuta();
  if (bt) S.pos = Math.max(0, bt.start - PREROLL);
  const countIn = !bt && $('conteggio').checked ? 4 * beat() : 0;
  const t0 = ctx.currentTime + 0.1 + countIn;
  const startCtx = bt ? t0 + (bt.start - S.pos) : t0;
  if (countIn) for (let i = 0; i < 4; i++) click(ctx.currentTime + 0.1 + i * beat(), i === 0);
  S.rec = { node, sink, chunks: [], startCtx, startPos: bt ? bt.start : S.pos, track: t.id, sr: ctx.sampleRate,
    battuta: bt ? bt.id : null, fine: bt ? bt.end + 0.35 : null };
  node.port.onmessage = (ev) => { if (ev.data.t + 128 / S.rec.sr >= startCtx) S.rec.chunks.push(ev.data); };
  $('b-rec').classList.add('attivo'); $('b-rec').textContent = '■ FERMA';
  const dove = bt ? 'registro la battuta su «' + t.nome + '»' : 'registro su «' + t.nome + '»';
  $('dove').textContent = countIn || bt ? 'pronti…' : dove;
  const attesa = countIn || (bt ? startCtx - ctx.currentTime : 0);
  if (attesa) setTimeout(() => { if (S.rec) $('dove').textContent = dove; }, attesa * 1000 + 100);
  await suona(t0);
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
  $('b-rec').classList.remove('attivo'); $('dove').textContent = '';
  aggiornaRec();
  bloccaPeriferiche(false);
  $('b-prova').disabled = false;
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
  S.pos = r.battuta ? Math.max(0, r.startPos - PREROLL) : r.startPos; // a line: ready to say it again
  disegna();
  try {
    const dati = wav([buffer], buffer.sampleRate);
    await conRiprova(() => api('PUT', '/api/ripresa?id=' + S.p.id + '&nome=' + file.replace('.wav', ''), dati, true));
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
  disegnaOriginali();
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
    lane.onpointerdown = (e) => {
      if (e.target !== lane) return;
      if (S.p.scelta !== t.id || S.sel) { S.p.scelta = t.id; S.sel = null; segnaScelta(); }
      scorri(e);
    };
    t.clip.forEach((c) => lane.appendChild(clipEl(t, c)));
    lanes.appendChild(lane);
  });
  disegnaBattute();
  disegnaRighello();
  disegnaOnda();
  disegnaTestina();
  disegnaCopione(true);
}
// the chosen track and take, marked in place (redrawing everything would drop a drag that has just begun)
function segnaScelta() {
  document.querySelectorAll('#teste-tracce .testa, #corsie-tracce .corsia').forEach((x) => x.classList.toggle('scelta', x.dataset.id === S.p.scelta));
  document.querySelectorAll('.clip.selezionata').forEach((x) => x.classList.toggle('selezionata', x.dataset.id === S.sel));
}
function clipEl(t, c) {
  const el = document.createElement('div');
  el.className = 'clip' + (c.id === S.sel ? ' selezionata' : '');
  el.dataset.id = c.id;
  el.style.left = (c.start * zoom()) + 'px';
  el.style.width = Math.max(4, c.len * zoom()) + 'px';
  el.title = 'Trascina per spostare, trascina un bordo per tagliare l\'inizio o la fine. Canc per togliere.';
  const cv = document.createElement('canvas');
  el.appendChild(cv);
  ['sx', 'dx'].forEach((lato) => {
    const h = document.createElement('div');
    h.className = 'bordo ' + lato;
    h.title = lato === 'sx' ? 'Trascina per tagliare l\'inizio' : 'Trascina per tagliare la fine';
    h.onpointerdown = (e) => taglia(e, el, cv, t, c, lato);
    el.appendChild(h);
  });
  requestAnimationFrame(() => ondaClip(cv, c));
  el.onpointerdown = (e) => {
    e.stopPropagation();
    scegliClip(el, t, c);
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
function scegliClip(el, t, c) {
  S.sel = c.id; S.p.scelta = t.id;
  document.querySelectorAll('.clip').forEach((x) => x.classList.remove('selezionata'));
  el.classList.add('selezionata');
}
// drag an edge to cut the start or the end of a take: the audio stays where it is in time, and the part cut away is
// still in the file (dragging back, or Annulla, brings it back)
function taglia(e, el, cv, t, c, lato) {
  e.stopPropagation(); e.preventDefault();
  if (S.rec) return;
  scegliClip(el, t, c);
  const h = e.currentTarget, x0 = e.clientX, s0 = c.start, in0 = c.in, len0 = c.len, MIN = 0.1;
  const b = S.buf[c.file], fine = b ? b.duration : in0 + len0;
  let moved = false;
  h.setPointerCapture(e.pointerId);
  h.onpointermove = (m) => {
    const dx = m.clientX - x0;
    if (!moved && Math.abs(dx) < 2) return;
    if (!moved) { ricorda(); moved = true; }
    const dt = dx / zoom();
    if (lato === 'sx') {
      const d = Math.min(Math.max(dt, -in0, -s0), len0 - MIN);
      c.start = s0 + d; c.in = in0 + d; c.len = len0 - d;
    } else c.len = Math.max(MIN, Math.min(len0 + dt, fine - in0));
    el.style.left = (c.start * zoom()) + 'px';
    el.style.width = Math.max(4, c.len * zoom()) + 'px';
    ondaClip(cv, c);
  };
  h.onpointerup = () => {
    h.onpointermove = null; h.onpointerup = null;
    if (moved) { salva(); if (S.playing) { const p = posizione(); ferma(); S.pos = p; suona(); } }
  };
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
// the video's own sound: one lane, or «Voci originali» and «Musica» once they are apart
function disegnaOriginali() {
  const th = $('teste-orig'), lanes = $('corsie-orig');
  th.innerHTML = ''; lanes.innerHTML = '';
  const righe = S.stem ? [['voci', 'Voci originali'], ['musica', 'Musica']] : [[null, 'Video originale']];
  righe.forEach(([k, nome]) => {
    const h = document.createElement('div');
    if (!k) { h.className = 'testa originale'; h.innerHTML = '<span>' + nome + '</span>'; }
    else {
      const o = originali()[k];
      h.className = 'testa stem';
      h.dataset.stem = k;
      h.innerHTML = '<div class="su"><span>' + nome + '</span></div><div class="giu">' +
        '<button class="b piccolo muto' + (o.muto ? ' acceso' : '') + '" title="Muto" aria-pressed="' + o.muto + '">M</button>' +
        '<input type="range" min="0" max="1.5" step="0.05" value="' + o.volume + '" aria-label="Volume: ' + nome + '"></div>';
      h.querySelector('.muto').onclick = () => { o.muto = !o.muto; aggiornaVolumi(); disegna(); salva(); };
      h.querySelector('input').oninput = (e) => { o.volume = Number(e.target.value); aggiornaVolumi(); salva(); };
    }
    th.appendChild(h);
    const lane = document.createElement('div');
    lane.className = 'corsia originale' + (k ? ' stem' : '');
    const cv = document.createElement('canvas');
    cv.id = k ? 'onda-' + k : 'onda';
    lane.appendChild(cv);
    lane.onpointerdown = scorri;
    lanes.appendChild(lane);
  });
}
function disegnaOnda() {
  if (S.stem) {
    ondaIn($('onda-voci'), S.stem.pv, originali().voci.muto);
    ondaIn($('onda-musica'), S.stem.pm, originali().musica.muto);
  } else ondaIn($('onda'), S.orig, false);
}
function ondaIn(cv, pk, spento) {
  if (!cv) return;
  const W = larghezza(), h = cv.parentElement.clientHeight || 56, dpr = devicePixelRatio || 1;
  cv.style.width = W + 'px'; cv.width = Math.min(32000, W * dpr); cv.height = h * dpr;
  const g = cv.getContext('2d'); g.setTransform(cv.width / W, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, W, h);
  if (!pk) return;
  g.fillStyle = getComputedStyle(document.documentElement).getPropertyValue('--orig-onda');
  g.globalAlpha = spento ? 0.35 : 1; // a lane that is off looks off
  const per = 100 / zoom();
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
  disegnaCopione();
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
  v.muted = !!S.stem;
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
    S.p.video = r.file; S.p.video_ver = Date.now(); S.p.separazione = null; // the old voice, music and lines went with the old video
    S.p.trascrizione = null; S.p.battute = []; S.p.battute_da = null; S.battuta = null; aggiornaRec();
    if (!S.p.nome || S.p.nome === 'Progetto nuovo') { S.p.nome = file.name.replace(/\.[^.]+$/, ''); $('nome').value = S.p.nome; }
    chiudiFinestra(); caricaSeparazione(); caricaVideo(); salva(true); seguiIA();
  } catch (e) { chiudiFinestra(); avviso('Non ho caricato il video: ' + esc(e.message), 'errore', 15000); }
}
async function videoDaLink() {
  const url = $('link').value.trim();
  if (!url) { $('link').focus(); return avviso('Incolla prima il link del video.'); }
  stop();
  attesa('Scarico il video da YouTube… (per i video lunghi ci vuole un po\')');
  try {
    const r = await api('POST', '/api/youtube?id=' + S.p.id, { url });
    ricorda();
    S.p.video = r.file; S.p.video_ver = Date.now(); S.p.fonte = url; S.p.separazione = null;
    S.p.trascrizione = null; S.p.battute = []; S.p.battute_da = null; S.battuta = null; aggiornaRec();
    if (!S.p.nome || S.p.nome === 'Progetto nuovo') { S.p.nome = r.titolo.slice(0, 80); $('nome').value = S.p.nome; }
    $('link').value = '';
    chiudiFinestra(); caricaSeparazione(); caricaVideo(); salva(true); seguiIA();
    if (r.aggiornato) avviso('YouTube aveva cambiato qualcosa: ho aggiornato lo scaricatore, e il video è arrivato.', '', 8000);
  } catch (e) { chiudiFinestra(); avviso(esc(e.message), 'errore', 15000); }
}

/* ---------------- the optional AI, on this PC: voice and music apart (Demucs), the lines (Whisper) ---------------- */
const ATTIVI = ['in coda', 'diretta', 'lavoro'];
const IA = {
  separa: { nome: 'Demucs', di: 'Meta', bottone: 'Separa voce e musica', si: 'Scarica e separa', titolo: 'Separare voce e musica',
    fa: 'separa la voce del video dalla sua musica', fatto: () => !!S.p.separazione,
    gia: 'Voce e musica sono già separate: le trovi nella timeline, sotto il righello.' },
  battute: { nome: 'Whisper', di: 'OpenAI', bottone: 'Scrivi le battute', si: 'Scarica e scrivi', titolo: 'Scrivere le battute',
    fa: 'ascolta il video e scrive le frasi con il loro tempo', fatto: () => !!(S.p.battute && S.p.battute.length),
    gia: 'Le battute sono già scritte: le trovi sotto il video e nella timeline. Doppio clic su una battuta per correggerla.' },
};
// what the panel follows: a download first (it comes before), then this project's job
function lavoroDi(st) {
  const l = (st && st.lavori) || [];
  return l.find((j) => j.tipo === 'installa' && ATTIVI.includes(j.stato)) ||
    l.find((j) => j.tipo !== 'installa' && j.progetto === S.p.id && ATTIVI.includes(j.stato)) || null;
}
async function chiediIA(tipo) {
  const x = IA[tipo];
  if (!S.p.video) return avviso('Prima carica un video: poi Spillis ' + x.fa + '.');
  if (x.fatto()) return avviso(x.gia);
  let st;
  try { st = await api('GET', '/api/ia?id=' + S.p.id); } catch (e) { return avviso(esc(e.message), 'errore'); }
  if (!st.pronta[tipo] && !lavoroDi(st) && !(await permessoIA(st, tipo))) return;
  try { st = await api('POST', '/api/ia/' + tipo + '?id=' + S.p.id); } catch (e) { return avviso(esc(e.message), 'errore', 15000); }
  mostraIA(st);
  seguiIA();
}
// the first time: what it is, where it works, how much it weighs, and nothing until the person says yes
function permessoIA(st, tipo) {
  const x = IA[tipo];
  return new Promise((res) => {
    finestra('<h2>' + x.titolo + '</h2>' +
      '<p>Spillis usa <b>' + x.nome + '</b>, un\'IA gratuita fatta da ' + x.di + ', che ' + x.fa + ' qui sul tuo PC: il video non va su internet.</p>' +
      '<p>La prima volta va scaricata: <b>' + esc(st.peso[tipo]) + '</b>. ' +
      (st.gpu ? 'Usa la tua scheda video (' + esc(st.gpu) + '), così è più veloce.'
        : 'Senza una scheda video NVIDIA lavora con il processore: ci mette di più, ma funziona.') +
      ' Poi resta sul PC e funziona anche senza internet.</p>' +
      (tipo === 'battute' ? '<p>Se sul PC c\'è anche l\'IA che separa la voce, Whisper ascolta solo la voce: capisce meglio e sbaglia meno.</p>' : '') +
      '<p>Intanto puoi continuare a usare Spillis. Se sei in diretta con OBS, Spillis aspetta che la diretta finisca.</p>' +
      '<div class="bottoni"><button class="b" id="ia-no">Non adesso</button><button class="b primario" id="ia-si">' + x.si + '</button></div>');
    $('ia-si').onclick = () => { chiudiFinestra(); res(true); };
    $('ia-no').onclick = () => { chiudiFinestra(); res(false); };
    $('ia-si').focus();
  });
}
function mostraIA(st) {
  S.ia = st;
  // what ended since the last look is said once
  ((st && st.lavori) || []).forEach((x) => {
    const prima = S.iaVisti[x.id];
    if (prima === x.stato) return;
    S.iaVisti[x.id] = x.stato;
    if (prima === undefined && !ATTIVI.includes(x.stato)) return; // it ended before this page was open
    const mio = x.tipo === 'installa' || x.progetto === S.p.id;
    if (x.stato === 'errore' && mio) {
      const cosa = x.tipo === 'battute' || x.parte === 'battute' ? 'scrivere le battute' : 'separare voce e musica';
      avviso('Non sono riuscito a ' + cosa + ': ' + esc(x.errore || 'errore sconosciuto'), 'errore', 15000);
    }
    if (x.stato !== 'fatto' || x.progetto !== S.p.id) return;
    if (x.tipo === 'separa' && st.separazione) { S.p.separazione = st.separazione; caricaSeparazione(true); }
    if (x.tipo === 'battute') {
      // Whisper may have parted the voice first, to hear it better: it is there for the timeline too
      if (st.separazione && !S.p.separazione) { S.p.separazione = st.separazione; caricaSeparazione(false); }
      adottaBattute(st.trascrizione, true);
    }
  });
  const j = lavoroDi(st);
  $('sep-lavoro').hidden = !j;
  if (j) {
    $('sep-testo').textContent = j.fase || 'In coda';
    const pct = j.pct == null ? 0 : Math.max(0, Math.min(100, j.pct));
    $('sep-barra').firstElementChild.style.width = pct.toFixed(1) + '%';
    $('sep-barra').setAttribute('aria-valuenow', String(Math.round(pct)));
    $('b-sep-subito').hidden = j.stato !== 'diretta';
    $('b-sep-subito').dataset.lavoro = j.id;
    $('b-sep-ferma').dataset.lavoro = j.id;
  }
  [['separa', 'b-separa'], ['battute', 'b-battute']].forEach(([tipo, id]) => {
    const b = $(id), fatto = IA[tipo].fatto();
    b.hidden = !!j;
    b.textContent = fatto ? (tipo === 'separa' ? '✓ Voce e musica separate' : '✓ Battute scritte: ' + S.p.battute.length) : IA[tipo].bottone;
    b.classList.toggle('fatto', fatto);
  });
}
// while something is going on the panel looks every second; then it stops
function seguiIA() {
  if (S.iaTimer) return;
  const giro = async () => {
    let st = null;
    try { st = await api('GET', '/api/ia?id=' + S.p.id); } catch (e) { /* the server is changing version: next time */ }
    if (st) mostraIA(st);
    S.iaTimer = !st || lavoroDi(st) ? setTimeout(giro, 1000) : null;
  };
  S.iaTimer = setTimeout(giro, 0);
}
async function iaComando(cosa) {
  const id = $(cosa === 'subito' ? 'b-sep-subito' : 'b-sep-ferma').dataset.lavoro;
  if (!id) return;
  if (cosa === 'ferma' && !(await conferma('Fermo il lavoro dell\'IA?', 'Ferma', 'Continua'))) return;
  try { await api('POST', '/api/ia/' + cosa + '?lavoro=' + encodeURIComponent(id)); }
  catch (e) { return avviso(esc(e.message), 'errore'); }
  if (cosa === 'ferma') avviso('Fermato. Puoi ricominciare quando vuoi dal suo tasto.');
  seguiIA();
}
async function caricaSeparazione(appena) {
  const sep = S.p.separazione, id = S.p.id;
  if (!sep) {
    if (S.stem) { S.stem = null; riparti(); }
    $('video').muted = false;
    disegna(); mostraIA(S.ia);
    return;
  }
  if (S.stem && S.stem.chiave === sep.fatto) return;
  creaAudio();
  const prendi = async (f) => {
    const r = await fetch('/media/' + id + '/separazione/' + f + '?v=' + encodeURIComponent(sep.fatto));
    if (!r.ok) throw new Error('errore ' + r.status);
    return S.ctx.decodeAudioData(await r.arrayBuffer());
  };
  let voci, musica;
  try { [voci, musica] = await Promise.all([prendi(sep.voci), prendi(sep.musica)]); }
  catch (e) { return avviso('Non riesco a leggere la voce e la musica separate: ' + esc(e.message), 'errore'); }
  const applica = () => {
    if (!S.p || S.p.id !== id || S.p.separazione !== sep) return; // another project, or another video, meanwhile
    if (S.rec) return setTimeout(applica, 500); // never in the middle of a take
    S.stem = { voci, musica, pv: picchi(voci), pm: picchi(musica), chiave: sep.fatto };
    if (appena) { originali().voci.muto = true; salva(); } // for dubbing: the music stays, the old voice goes
    $('video').muted = true;
    riparti();
    disegna(); mostraIA(S.ia);
    if (appena) avviso('Fatto: voce e musica sono separate. Ho tolto la voce originale, ora senti solo la musica. Per riaverla tocca M su «Voci originali».', '', 10000);
  };
  applica();
}
function riparti() { if (S.playing && !S.rec) { const t = posizione(); ferma(); S.pos = t; suona(); } }

/* ---------------- the lines: a script under the video, and REC for one line ---------------- */
const PREROLL = 2; // seconds of the video before a line, to catch the timing
function adottaBattute(tr, appena) {
  if (!tr || !Array.isArray(tr.battute) || S.p.battute_da === tr.fatto) return;
  S.p.battute = tr.battute.map((b) => ({ id: b.id, start: b.start, end: b.end, testo: b.testo }));
  S.p.battute_da = tr.fatto;
  S.battuta = null;
  salva(); disegna(); mostraIA(S.ia);
  if (!appena) return;
  const n = S.p.battute.length;
  avviso(n ? 'Fatto: ho scritto ' + n + (n === 1 ? ' battuta' : ' battute') + '. Le vedi sotto il video e nella timeline: tocca una battuta e REC registra solo quella. Con le frecce ← → passi alla prossima.'
    : 'In questo video non ho sentito parole da scrivere.', '', 10000);
}
function battuta() { return (S.p.battute || []).find((x) => x.id === S.battuta) || null; }
function aggiornaRec() {
  if (S.rec) return;
  const b = battuta();
  $('b-rec').textContent = b ? '● REC battuta' : '● REC';
  $('b-rec').title = b ? 'Registra solo la battuta scelta, con ' + PREROLL + ' secondi prima (R). Le frecce ← → passano alla battuta dopo o a quella prima.'
    : 'Registra sulla traccia scelta (R)';
}
function scegliBattuta(id) {
  if (S.rec) return;
  S.battuta = id;
  const b = battuta();
  if (b) vai(Math.max(0, b.start - PREROLL));
  aggiornaRec(); disegnaBattute(); disegnaCopione(true);
}
// ← →: the line after or before the chosen one; with none chosen, the one after or before the playhead
function battutaVicina(dir) {
  const list = S.p.battute || [];
  if (!list.length || S.rec) return;
  const b = battuta(), t = posizione();
  let i;
  if (b) i = list.indexOf(b) + dir;
  else if (dir > 0) i = list.findIndex((x) => x.start > t + 0.05);
  else i = list.map((x) => x.start < t - 0.05).lastIndexOf(true);
  if (i >= 0 && i < list.length) scegliBattuta(list[i].id);
}
function correggiBattuta(id) {
  const b = (S.p.battute || []).find((x) => x.id === id);
  if (!b || S.rec) return;
  finestra('<h2>Correggi la battuta</h2><input id="bt-testo" class="campo" spellcheck="true" aria-label="Il testo della battuta">' +
    '<div class="bottoni"><button class="b" id="bt-no">Lascia com\'era</button><button class="b primario" id="bt-si">Salva</button></div>');
  const inp = $('bt-testo');
  inp.value = b.testo; inp.focus(); inp.select();
  const fatto = () => {
    const t = inp.value.trim();
    chiudiFinestra();
    if (!t || t === b.testo) return;
    ricorda(); b.testo = t; salva(); disegnaBattute(); disegnaCopione(true);
  };
  $('bt-si').onclick = fatto;
  $('bt-no').onclick = chiudiFinestra;
  inp.onkeydown = (e) => { if (e.key === 'Enter') fatto(); };
}
function disegnaBattute() {
  const list = S.p.battute || [], lane = $('corsia-battute');
  $('teste-battute').hidden = lane.hidden = !list.length;
  lane.innerHTML = '';
  lane.onpointerdown = (e) => { if (e.target === lane) { scegliBattuta(null); scorri(e); } };
  list.forEach((b) => {
    const el = document.createElement('div');
    el.className = 'battuta' + (b.id === S.battuta ? ' scelta' : '');
    el.dataset.id = b.id;
    el.style.left = (b.start * zoom()) + 'px';
    el.style.width = Math.max(8, (b.end - b.start) * zoom()) + 'px';
    el.textContent = b.testo;
    el.title = b.testo + '\nTocca per sceglierla, doppio clic per correggerla.';
    el.onpointerdown = (e) => { e.stopPropagation(); if (S.battuta !== b.id) scegliBattuta(b.id); };
    el.ondblclick = () => correggiBattuta(b.id);
    lane.appendChild(el);
  });
}
// the script over the video: the line being said, and the next one
function disegnaCopione(forza) {
  const list = S.p && S.p.battute;
  const box = $('copione');
  if (!list || !list.length) { box.hidden = true; return; }
  const t = posizione();
  const ora = list.find((b) => t >= b.start - 0.15 && t < b.end + 0.15);
  const dopo = list.find((b) => b.start > t + 0.15 && (!ora || b.start >= ora.end) && b.start - t < 6);
  const chiave = (ora ? ora.id : '') + '|' + (dopo ? dopo.id : '') + '|' + !!(S.rec && S.rec.battuta);
  if (!forza && box.dataset.chiave === chiave) return;
  box.dataset.chiave = chiave;
  box.hidden = !ora && !dopo;
  $('copione-ora').textContent = ora ? ora.testo : '';
  $('copione-ora').classList.toggle('registra', !!(ora && S.rec && S.rec.battuta === ora.id));
  $('copione-dopo').textContent = dopo ? (ora ? 'poi: ' : 'tra poco: ') + dopo.testo : '';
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
  if (S.stem) ['voci', 'musica'].forEach((k) => {
    const v = volumeOrig(k);
    if (v <= 0) return;
    const g = off.createGain(); g.gain.value = v; g.connect(off.destination);
    const src = off.createBufferSource(); src.buffer = S.stem[k]; src.connect(g);
    src.start(0);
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
    // with the voice and music apart they are already in the mix: the video's own sound stays out
    const r = await api('POST', '/api/esporta?id=' + S.p.id + '&volume=' + (S.stem ? 0 : (S.p.volume_originale ?? 1)), blob, true);
    chiudiFinestra();
    avviso('Video pronto: «' + esc(r.file) + '». <button class="b piccolo" id="apri-esp">Apri la cartella</button>', '', 20000);
    $('apri-esp').onclick = () => { api('POST', '/api/apri?file=' + encodeURIComponent(r.file)); $('avviso').hidden = true; };
  } catch (e) { chiudiFinestra(); avviso(esc(e.message), 'errore', 15000); }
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

/* ---------------- updates ---------------- */
// a new version of Spillis arrives by itself: the page reloads when nothing is going on, otherwise it asks first
const AGG = { firma: null, avvisato: false };
function occupato() {
  const a = document.activeElement;
  return !!(S.rec || S.inProva || S.playing || !$('velo').hidden || !$('tour').hidden ||
    (a && a.matches && a.matches('input[type=text], input:not([type]), input[type=number]'))); // typing a name or a link
}
async function firma() {
  try { const r = await fetch('/api/ping', { cache: 'no-store' }); return (await r.json()).firma || null; }
  catch (e) { return null; } // switching to the new version: next time
}
async function controllaAggiornamento() {
  const f = await firma();
  if (!f) return;
  if (!AGG.firma) { AGG.firma = f; return; }
  if (f === AGG.firma) return;
  if (!AGG.avvisato && !occupato()) return ricarica();
  AGG.avvisato = true;
  if (!$('b-aggiorna')) { // shown again if another message took its place
    avviso('C\'è un aggiornamento: riavvia per vedere le novità. Non si perde niente. <button class="b piccolo" id="b-aggiorna">Riavvia adesso</button>', '', 0, true);
    $('b-aggiorna').onclick = ricarica;
  }
}
async function ricarica() {
  if (S.rec) await fineRegistrazione();
  ferma();
  clearTimeout(S.saveTimer);
  if (S.p) await conRiprova(() => api('PUT', '/api/progetto?id=' + S.p.id, S.p), 10).catch(() => {});
  location.reload();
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
  { el: 'b-separa', v: '0.4.0', t: 'Voce e musica', d: 'Tocca qui e Spillis separa la voce del video dalla sua musica, con un\'IA che lavora sul tuo PC. Poi nella timeline trovi «Voci originali» e «Musica»: con M togli la voce e resta la base.' },
  { el: 'b-battute', v: '0.5.0', t: 'Le battute', d: 'Tocca qui e Spillis scrive le frasi del video con il loro tempo, con un\'IA che lavora sul tuo PC. Le leggi sotto il video come un copione. Tocca una battuta nella timeline: REC registra solo quella, con due secondi prima per prendere il tempo, e si ferma da solo quando la battuta finisce. Con le frecce ← → passi alla battuta dopo o a quella prima; con il doppio clic la correggi.' },
  { el: 'r-mic', v: '0.7.0', t: 'Microfono e cuffie', d: 'Scegli dai menu il microfono e le cuffie: Spillis se li ricorda, anche quando li stacchi e li ricolleghi. Mentre parli la barra si muove; se diventa rossa sei troppo forte. Non sai quale scegliere, o il tuo è occupato? «Trova il microfono giusto» li accende tutti: parli, e vedi quale si muove.' },
  { el: 'b-prova', v: '0.3.0', t: 'La prova', d: 'Prima di registrare tocca qui: parli per 3 secondi e poi ti riascolti nelle cuffie. Spillis ti dice se ti sente bene.' },
  { el: 'r-metronomo', v: '0.1.0', t: 'Il metronomo', d: 'Più lento con −, più veloce con +. Acceso, batte il tempo mentre suoni e registri. «Batti il tempo»: toccalo 4 volte a ritmo.' },
  { el: 'teste-tracce', v: '0.1.0', t: 'Le tracce', d: 'Ogni voce ha la sua traccia: tocca il nome per sceglierla. M la fa tacere, S fa sentire solo lei, il cursore è il volume.' },
  { el: 'b-traccia', v: '0.1.0', t: 'Nuova traccia', d: 'Per l\'a cappella aggiungi una traccia per ogni voce: accordo, percussioni, cantato.' },
  { el: 'b-rec', v: '0.1.0', t: 'Registra', d: 'Registra sulla traccia scelta, dal punto dove sei. Con il conto senti 4 battiti prima di partire. Tocca di nuovo per fermare (o il tasto R).' },
  { el: 'b-play', v: '0.7.0', t: 'Ascolta e sistema', d: 'Play e pausa (anche con la barra spaziatrice). Tocca o trascina la linea gialla, il righello del tempo o un punto vuoto della timeline per spostarti. Trascina una ripresa per metterla a tempo; trascina il suo bordo sinistro o destro per tagliare il pezzo in più all\'inizio o alla fine.' },
  { el: 'b-annulla', v: '0.1.0', t: 'Annulla', d: 'Hai sbagliato? «Annulla» (o Ctrl+Z) torna indietro. Le riprese restano salvate sul PC.' },
  { el: 'b-esporta', v: '0.1.0', t: 'Esporta il video', d: 'Mette insieme video e voci e ti apre la cartella con il file pronto per Instagram e i social.' },
  { el: 'b-storia', v: '0.2.0', t: 'Spillo Pio', d: 'Il gatto dell\'icona è Spillo Pio, il gatto di Emmanuel, con i suoi occhi. Tocca qui per la storia di Spillis.' },
];
let passo = -1, soloNovita = null;
async function statoTutorial() { try { return await api('GET', '/api/stato'); } catch (e) { return {}; } }
function vNum(v) { return v.split('.').map(Number).reduce((a, x) => a * 1000 + x, 0); }
function preparaTutorial() {
  const st = S.stato;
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
  $('righello').onpointerdown = scorri;
  $('testina').onpointerdown = scorri;
  $('b-trova').onclick = () => trovaMicrofono();
  $('b-separa').onclick = () => chiediIA('separa');
  $('b-battute').onclick = () => chiediIA('battute');
  $('b-sep-subito').onclick = () => iaComando('subito');
  $('b-sep-ferma').onclick = () => iaComando('ferma');
  $('velo').onclick = (e) => { if (e.target === $('velo') && !$('finestra').querySelector('.ruota')) chiudiFinestra(); };
  $('corsie').onwheel = (e) => {
    if (e.ctrlKey) { e.preventDefault(); const z = Math.max(15, Math.min(300, zoom() * (e.deltaY < 0 ? 1.15 : 0.87))); S.p.zoom = Math.round(z); $('zoom').value = S.p.zoom; disegna(); }
  };
  document.addEventListener('keydown', (e) => {
    if (!$('tour').hidden) { if (e.key === 'Escape') chiudiTutorial(); return; }
    if (!$('velo').hidden) { if (e.key === 'Escape' && !$('finestra').querySelector('.ruota')) chiudiFinestra(); return; }
    const typing = e.target.matches('input[type=text], input:not([type]), input[type=number], select');
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !typing) { e.preventDefault(); return annulla(); }
    if (typing) return;
    if (e.code === 'Space') { e.preventDefault(); playPausa(); }
    else if (e.key === 'r' || e.key === 'R') registra();
    else if (e.key === 'Escape') { stop(); disegnaTestina(); }
    else if (e.key === 'Home') vai(0);
    else if ((e.key === 'Delete' || e.key === 'Backspace') && S.sel) togliClip(S.sel);
    else if ((e.key === 'ArrowRight' || e.key === 'ArrowLeft') && !e.target.matches('input[type=range]') &&
             S.p && (S.p.battute || []).length) { e.preventDefault(); battutaVicina(e.key === 'ArrowRight' ? 1 : -1); }
  });
  matchMedia('(prefers-color-scheme: light)').addEventListener('change', (m) => { if (!localStorage.getItem('spillis-tema')) tema(m.matches ? 'giorno' : 'notte'); });
  addEventListener('resize', () => { if (passo < 0) disegna(); });
  // microphone and headphones
  $('mic-scelta').onchange = async (e) => {
    const val = e.target.value, o = e.target.selectedOptions[0];
    await salvaStato({ microfono: val ? { id: val, nome: o.textContent } : null });
    S.micVoluto = true; S.micFallito = null; S.mancante = null;
    try { await apriMicrofono(); avviso('Microfono: ' + esc(S.micNome || 'quello di Windows') + '. Prova a parlare.'); }
    catch (err) { erroreMicrofono(err); }
  };
  $('uscita-scelta').onchange = async (e) => {
    const val = e.target.value, o = e.target.selectedOptions[0];
    await salvaStato({ uscita: val ? { id: val, nome: o.textContent } : null });
    if (await usaUscita(val, true)) {
      await audio();
      click(S.ctx.currentTime + 0.05, true);
      avviso('Ti ho fatto sentire un «tic»: se è arrivato nelle cuffie giuste, sei a posto.');
    }
  };
  $('b-mic-on').onclick = () => { S.micVoluto = true; apriMicrofono().catch(erroreMicrofono); };
  $('b-prova').onclick = prova;
  if (navigator.mediaDevices && navigator.mediaDevices.addEventListener) {
    navigator.mediaDevices.addEventListener('devicechange', () => { S.micFallito = null; mostraPeriferiche(); });
  }
  // the microphone is open only while Spillis is in view (never closed in the middle of a take)
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { if (!S.rec && !S.inProva) chiudiMicrofono(); }
    else if (S.micVoluto && !S.micStream) apriMicrofono().catch(erroreMicrofonoQuieto);
  });
  // the browser starts the sound only after a touch: the first one wakes it up
  const sveglia = () => { if (S.ctx && S.ctx.state === 'suspended') S.ctx.resume(); };
  addEventListener('pointerdown', sveglia, true);
  addEventListener('keydown', sveglia, true);
}
async function preparaPeriferiche() {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    $('mic-stato').textContent = 'Questa finestra non può usare il microfono: apri Spillis dal suo collegamento.';
    return;
  }
  let permesso = 'prompt';
  try { permesso = (await navigator.permissions.query({ name: 'microphone' })).state; } catch (e) { /* not supported: ask */ }
  await mostraPeriferiche();
  if (permesso === 'granted') { S.micVoluto = true; await apriMicrofono().catch(erroreMicrofonoQuieto); }
  else { $('b-mic-on').hidden = false; disegnaLivello(performance.now()); }
}

(async function avvio() {
  AGG.firma = await firma();
  tema(document.documentElement.dataset.tema);
  collega();
  try { await carica(); } catch (e) { avviso('Il programma non risponde: chiudi e riapri Spillis. (' + esc(e.message) + ')', 'errore', 0); return; }
  S.stato = await statoTutorial();
  preparaTutorial();
  preparaPeriferiche();
  setInterval(controllaAggiornamento, 3000);
})();
