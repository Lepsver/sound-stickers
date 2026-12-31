// Sound Stickers engine. Epic Metal, Hip Hop and Case Film use real recordings (samples.js, all CC0 or public domain);
// the melos listed in melos.js use music made with ElevenLabs; everything else is calculated here.
// render(id, voice) -> { left, right, sr }, where voice is mono Float32Array at 44.1 kHz.
(() => {
const SR = 44100;
const hz = m => 440 * Math.pow(2, (m - 69) / 12); // MIDI note to frequency
const rng = s => () => ((s = Math.imul(s ^ (s >>> 15), 2246822519) + 0x6d2b79f5 | 0) >>> 0) / 4294967296;

/* ---------- real recordings ---------- */
const bank = {}; let loading;
const loadBank = () => loading || (loading = (async () => {
  const c = new OfflineAudioContext(2, 1, SR);
  await Promise.all(Object.entries(window.STICKER_SAMPLES || {}).map(async ([k, b]) => { bank[k] = await c.decodeAudioData(Uint8Array.from(atob(b), x => x.charCodeAt(0)).buffer); }));
})());
const BASS_CENTS = { 24: 18, 25: 6, 27: 10, 28: 11, 29: 14, 32: 10 }; // how sharp each recorded note is

/* ---------- the DJ: moves a needle over the voice. pos(t) = where the needle is, gate(t) = fader ---------- */
function needle(v, dur, pos, gate = () => 1) {
  const n = Math.floor(dur * SR), o = new Float32Array(n), at = i => v[i] || 0; let last = pos(0) * SR, fader = 0, level = 0;
  for (let i = 0; i < n; i++) {
    const t = i / SR, p = pos(t) * SR, speed = Math.abs(p - last), k = Math.floor(p), f = p - k; last = p;
    const a = at(k - 1), b = at(k), c = at(k + 1), d = at(k + 2), x = b + 0.5 * f * (c - a + f * (2 * a - 5 * b + 4 * c - d + f * (3 * (b - c) + d - a)));
    fader += 0.012 * (gate(t) - fader); level += 0.01 * (Math.min(1.15, Math.sqrt(speed)) - level); // a slow record is a quiet record
    o[i] = x * fader * level * Math.min(1, (n - i) / 200);
  }
  return o;
}
const DJ = {
  baby: (v, [a, b], dur, n) => { const d = Math.min(b - a, 0.26); return needle(v, dur, t => a + d * (0.5 - 0.5 * Math.cos(2 * Math.PI * n * t / dur))); },
  chirp: (v, [a, b], dur, n) => { const d = Math.min(b - a, 0.22); return needle(v, dur, t => a + d * (0.5 - 0.5 * Math.cos(2 * Math.PI * n * t / dur)), t => Math.abs(Math.sin(2 * Math.PI * n * t / dur)) > 0.42 ? 1 : 0); },
  transform: (v, [a, b], dur, cuts) => needle(v, dur, t => a + Math.min(b - a, dur) * t / dur, t => (t / dur * cuts) % 1 < 0.56 ? 1 : 0),
  scribble: (v, [a, b], dur, n) => { const m = Math.min(b - a, 0.2); return needle(v, dur, t => a + m * (0.35 + 0.5 * t / dur) + 0.028 * Math.sin(2 * Math.PI * n * t / dur)); },
  rewind: (v, [a, b], dur) => needle(v, dur, t => b - (b - a) * Math.pow(t / dur, 1.7), t => t < dur * 0.94 ? 1 : 0),
};
function tapeStop(d, t0, dur) { // the whole track slows down and dies
  const a = Math.floor(t0 * SR), n = Math.floor(dur * SR), src = d.slice(a, a + n + 4);
  for (let i = 0; i < d.length - a; i++) { const x = i / n; if (x >= 1) { d[a + i] = 0; continue; } const p = n * (x - x * x / 2), k = Math.floor(p), f = p - k; d[a + i] = (src[k] * (1 - f) + (src[k + 1] || 0) * f) * Math.min(1, Math.sqrt(1 - x) * 1.3); }
}

/* ---------- voice analysis ---------- */
function envelope(v, hop = 441) {
  const n = Math.floor(v.length / hop), e = new Float32Array(n);
  for (let i = 0; i < n; i++) { let s = 0; for (let j = 0; j < hop; j++) { const x = v[i * hop + j]; s += x * x; } e[i] = Math.sqrt(s / hop); }
  return e;
}
function segments(v) {
  const e = envelope(v), sorted = [...e].sort((a, b) => a - b);
  const loud = sorted[Math.floor(sorted.length * 0.95)] || 0, floor = sorted[Math.floor(sorted.length * 0.1)] || 0;
  if (loud < 0.0006) return []; // practically silent: nobody spoke
  const thr = Math.max(loud * 0.09, Math.min(floor * 2.5, loud * 0.3));
  let raw = [], s = -1;
  for (let i = 0; i <= e.length; i++) {
    const on = i < e.length && e[i] > thr;
    if (on && s < 0) s = i;
    if (!on && s >= 0) { raw.push([s, i]); s = -1; }
  }
  const out = [];
  for (const r of raw) { const l = out[out.length - 1]; if (l && r[0] - l[1] < 16) l[1] = r[1]; else out.push([...r]); }
  const end = v.length / SR;
  return out.filter(r => r[1] - r[0] > 8).map(r => [Math.max(0, r[0] / 100 - 0.04), Math.min(end, r[1] / 100 + 0.07)]);
}
function quietest(v, a, b) { // quietest moment between a and b seconds
  const e = envelope(v); let best = Math.floor(a * 100), m = Infinity;
  for (let i = Math.floor(a * 100); i < Math.min(e.length, b * 100); i++) if (e[i] < m) { m = e[i]; best = i; }
  return best / 100;
}
function prepare(raw) {
  let segs = segments(raw);
  if (!segs.length) return null;
  const a = segs[0][0], b = segs[segs.length - 1][1];
  const v = raw.slice(Math.floor(a * SR), Math.floor(b * SR));
  const e = envelope(v), act = [...e].filter(x => x > 0.004);
  const rms = Math.sqrt(act.reduce((s, x) => s + x * x, 0) / Math.max(1, act.length)) || 0.01;
  const g = Math.min(0.16 / rms, 14);
  for (let i = 0; i < v.length; i++) v[i] = Math.tanh(v[i] * g);
  segs = segs.map(s => [s[0] - a, s[1] - a]);
  const dur = v.length / SR, first = segs[0], last = segs[segs.length - 1];
  const hook = [0, first[1] > 1.3 ? quietest(v, 0.45, 1.2) : first[1]];
  const tail = [last[1] - last[0] > 1.4 ? quietest(v, last[1] - 1.3, last[1] - 0.45) : last[0], dur];
  return { v, segs, dur, hook, tail };
}

/* ---------- struck objects: sums of ringing modes [freq, level, seconds to fade] ---------- */
const struck = {};
function modal(key, sec, modes, noise = 0, noiseSec = 0.01) {
  if (struck[key]) return struck[key];
  const n = Math.floor(sec * SR), d = new Float32Array(n), R = rng(key.length * 977 + 5);
  for (const [f, a, t] of modes) { if (f > 19000) continue; const w = 2 * Math.PI * f / SR, r = Math.exp(-6.9 / (t * SR)), c = 2 * r * Math.cos(w), q = r * r; let y1 = 0, y2 = -a * Math.sin(w) / r; for (let i = 0; i < n; i++) { const y = c * y1 - q * y2; d[i] += y; y2 = y1; y1 = y; } }
  if (noise) { let lp = 0; for (let i = 0; i < n; i++) { const e = Math.exp(-i / (noiseSec * SR)); if (e < 1e-4) break; lp += 0.35 * ((R() * 2 - 1) - lp); d[i] += lp * e * noise; } }
  const f = Math.min(n, 2000); for (let i = 0; i < f; i++) d[n - 1 - i] *= i / f;
  return struck[key] = d;
}
const cymbal = (() => { const R = rng(31), m = []; for (let i = 0; i < 70; i++) { const f = 2600 * Math.pow(6, R()); m.push([f, 0.05 + 0.05 * R(), 0.7 + 2.2 * R() * (5000 / (f + 2500))]); } return m; })();

/* ---------- studio: buses and instruments ---------- */
// Long songs are mixed in parts, side by side. The scene always speaks in song time; this moves everything into a part that begins at `from`,
// and works out where a fade, a tone or a recording already is when the part begins.
function shift(ctx, from) {
  const param = p => {
    const set = p.setValueAtTime.bind(p), lin = p.linearRampToValueAtTime.bind(p), exp = p.exponentialRampToValueAtTime.bind(p); let at = 0, val = p.value;
    const ramp = (v, t, go, mid) => { if (t <= from) set(v, 0); else { if (at < from) set(mid((from - at) / (t - at)), 0); go(v, t - from); } at = t; val = v; };
    p.setValueAtTime = (v, t) => { set(v, Math.max(0, t - from)); at = t; val = v; return p; };
    p.linearRampToValueAtTime = (v, t) => { const a = val; ramp(v, t, lin, x => a + (v - a) * x); return p; };
    p.exponentialRampToValueAtTime = (v, t) => { const a = val; ramp(v, t, exp, x => a * Math.pow(v / a, x)); return p; };
  };
  const wrap = (make, params, more) => { const f = ctx[make].bind(ctx); ctx[make] = (...a) => { const n = f(...a); for (const k of params) param(n[k]); if (more) more(n); return n; }; };
  const stops = n => { const stop = n.stop.bind(n); n.stop = t => { if (!n.off) stop(Math.max(0, t - from)); }; };
  wrap('createGain', ['gain']); wrap('createBiquadFilter', ['frequency']);
  wrap('createOscillator', ['frequency', 'detune'], n => { const start = n.start.bind(n); stops(n); n.start = t => { if (t >= from) return start(t - from); const f = n.frequency.value * Math.pow(2, n.detune.value / 1200), k = (from - t) * f; start((Math.ceil(k) - k) / f); }; });
  wrap('createBufferSource', [], n => { const start = n.start.bind(n); stops(n); n.start = (t, off = 0, d) => {
    if (t >= from) return d == null ? start(t - from, off) : start(t - from, off, d);
    const gone = (from - t) * n.playbackRate.value, len = n.buffer.duration; if (d != null && gone >= d || !n.loop && off + gone >= len) return void (n.off = true);
    const o = n.loop ? (off + gone) % len : off + gone; d == null ? start(0, o) : start(0, o, d - gone);
  }; });
}
// Safari (and every browser on an iPhone) can crash when notes come and go while a song is being mixed.
// There, a part is built completely before mixing starts, and every node is kept until it ends.
const SAFARI = /Apple/.test(navigator.vendor || '');
const hold = (ctx, kept) => { for (const make of ['Gain', 'BiquadFilter', 'Oscillator', 'BufferSource', 'StereoPanner', 'WaveShaper', 'DynamicsCompressor', 'Convolver', 'Delay']) { const k = 'create' + make, f = ctx[k].bind(ctx); ctx[k] = () => { const n = f(); kept.push(n); return n; }; } };
const sound = (channels, length) => new AudioBuffer({ numberOfChannels: channels, length: Math.ceil(length), sampleRate: SR });
const shelf = {}, once = (key, make) => shelf[key] || (shelf[key] = make()); // sounds that are calculated once and kept
function studio(dur, P, solo, from = 0, to = dur, Mixer = OfflineAudioContext) {
  const ctx = new Mixer(2, Math.ceil((to - from) * SR), SR); let luck = rng(7); const R = () => luck(), kept = []; if (SAFARI) hold(ctx, kept); if (from) shift(ctx, from);
  const G = (g, to) => { const n = ctx.createGain(); n.gain.value = g; if (to) n.connect(to); return n; };
  const F = (type, f, q, to, gain) => { const n = ctx.createBiquadFilter(); n.type = type; n.frequency.value = f; n.Q.value = q ?? 0.7; if (gain != null) n.gain.value = gain; if (to) n.connect(to); return n; };
  const pool = new Map(), shared = (to, key, make) => { let m = pool.get(to); if (!m) pool.set(to, m = {}); return m[key] || (m[key] = make()); }; // fixed nodes are built once and used by every note
  const pan = (p, to) => shared(to, 'pan' + p.toFixed(2), () => { const n = ctx.createStereoPanner(); n.pan.value = p; n.connect(to); return n; });
  const send = (g, to) => shared(to, 'send' + g, () => G(g, to)), FS = (type, f, q, to, gain) => shared(to, [type, f, q, gain].join(), () => F(type, f, q, to, gain));
  const drive = (k, to, fine = '4x') => { const n = ctx.createWaveShaper(), c = new Float32Array(2049); for (let i = 0; i < 2049; i++) c[i] = Math.tanh((i / 1024 - 1) * k); n.curve = c; n.oversample = fine; n.connect(to); return n; };
  const comp = (thr, ratio, att, rel, to) => { const c = ctx.createDynamicsCompressor(); c.threshold.value = thr; c.ratio.value = ratio; c.attack.value = att; c.release.value = rel; c.knee.value = 8; c.connect(to); return c; };
  const master = G(1, ctx.destination), out = F('highpass', 28, 0.7, comp(-13, 2, 0.02, 0.18, master));
  const brake = G(1, out), music = G(solo === 'voice' ? 0 : 1, brake), duck = G(1, music), hit = G(1, music); // hit is never ducked
  // voice channel: less mud, more presence and air, then evened out
  const vox = F('peaking', 260, 1, F('peaking', 3400, 0.9, F('highshelf', 9000, 0.7, comp(-20, 3, 0.004, 0.12, G(solo === 'music' ? 0 : 0.8, out)), 2.5), 2.5), -3);
  const verb = (sec, decay, to) => {
    const c = ctx.createConvolver(); c.buffer = once('verb' + sec + ',' + decay, () => { const b = sound(2, sec * SR), R = rng(Math.round(sec * 97 + decay * 13)); for (let ch = 0; ch < 2; ch++) { // tail gets darker as it fades, plus a few early wall reflections
      const d = b.getChannelData(ch); let lp = 0;
      for (let i = 0; i < d.length; i++) { const k = i / d.length; lp += (0.75 - 0.6 * k) * ((R() * 2 - 1) * Math.pow(1 - k, decay) - lp); d[i] = lp * Math.min(1, i / (0.02 * SR)); }
      for (let i = 0; i < 8; i++) d[Math.floor((0.007 + 0.055 * R()) * SR)] += (R() > 0.5 ? 1 : -1) * (0.9 - i * 0.08);
    } return b; }); c.connect(to); return c;
  };
  const made = {}, lazyVerb = (name, ...a) => () => made[name] || (made[name] = verb(...a)); // an echo is heavy, so it is built only for songs that use it
  const room = lazyVerb('room', 1.1, 3, duck), hall = lazyVerb('hall', 3.2, 2.6, hit), hallUnder = lazyVerb('under', 3.2, 2.6, duck), tail = to => to === hit ? hall() : hallUnder(), voxHall = lazyVerb('vox', 2.6, 3, vox);
  const nb = once('noise', () => { const b = sound(1, 4 * SR), d = b.getChannelData(0), R = rng(71); for (let i = 0; i < d.length; i++) d[i] = R() * 2 - 1; return b; });
  if (!P.buf) { P.buf = sound(1, P.v.length); P.buf.copyToChannel(P.v, 0); } const vb = P.buf;
  const env = (p, t, pts) => { p.setValueAtTime(pts[0][1], Math.max(0, t + pts[0][0])); for (const [dt, val, exp] of pts.slice(1)) exp ? p.exponentialRampToValueAtTime(Math.max(val, 1e-4), t + dt) : p.linearRampToValueAtTime(val, t + dt); };
  const osc = (type, f, t, d, to, det = 0) => { const o = ctx.createOscillator(); o.type = type; o.frequency.value = f; o.detune.value = det; o.connect(to); o.start(Math.max(0, t)); o.stop(t + d); return o; };
  const noise = (t, d, to) => { const s = ctx.createBufferSource(); s.buffer = nb; s.loop = true; s.connect(to); s.start(Math.max(0, t), R() * 3); s.stop(t + d); return s; };
  const spans = [];

  // Karplus-Strong string, the raw material of the guitars
  let pipes; // the organ's tone
  const buf = (key, d) => once('note ' + key, () => { const b = sound(1, d.length); b.copyToChannel(d, 0); return b; });
  const strike = (key, d, t, g, to, rate = 1, dur) => { const s = ctx.createBufferSource(), a = G(g, to); s.buffer = buf(key, d); s.playbackRate.value = rate; s.connect(a); s.start(Math.max(0, t)); if (dur) { a.gain.setValueAtTime(g, t + dur * 0.55); a.gain.linearRampToValueAtTime(0, t + dur); s.stop(t + dur); } return a; };
  const near = (g, amt = 0.1) => g * (1 - amt + 2 * amt * R()); // small human differences
  function string(f, sec, damp, take = 0, bright = 0.55) {
    const key = ['string', f.toFixed(2), sec, damp, take, bright].join(); if (shelf[key]) return shelf[key]; const R = rng(Math.round(f * 100) + take * 7919);
    const N = Math.round(SR / f), n = Math.floor(sec * SR), b = sound(1, n), d = b.getChannelData(0), line = new Float32Array(N);
    let lp = 0; const raw = new Float32Array(N), pick = Math.max(1, Math.round(N * 0.16)); for (let i = 0; i < N; i++) { lp += bright * ((R() * 2 - 1) - lp); raw[i] = lp; } for (let i = 0; i < N; i++) line[i] = raw[i] - 0.8 * raw[(i + N - pick) % N];
    for (let i = 0, p = 0; i < n; i++) { const q = (p + 1) % N, x = line[p]; d[i] = x; line[p] = damp * 0.5 * (x + line[q]); p = q; }
    b.rate = f / (SR / (N + 0.5)); return shelf[key] = b; // rate corrects the tuning
  }
  const S = {
    ctx, G, F, pan, drive, env, osc, noise, duck, hit, vox, R, get room() { return room(); }, get hall() { return hall(); }, get hallUnder() { return hallUnder(); }, get voxHall() { return voxHall(); },
    smp(name, t, g, to, o = {}) { // play a real recording
      const s = ctx.createBufferSource(), a = G(near(g, o.even ? 0 : 0.06), to); s.buffer = bank[name]; s.playbackRate.value = o.rate || 1; s.connect(a); s.start(Math.max(0, t), o.off || 0);
      if (o.dur) { a.gain.setValueAtTime(a.gain.value, t + o.dur * 0.8); a.gain.linearRampToValueAtTime(0, t + o.dur); s.stop(t + o.dur + 0.01); } if (o.rev) a.connect(G(o.rev, room())); return a;
    },
    any(name, n, ...rest) { return this.smp(name + (1 + Math.floor(R() * n)), ...rest); }, // a different take each time
    bassgtr(t, m, d, g, to, short) { const have = short ? [24, 25, 27, 28] : [24, 25, 27, 28, 29, 32], r = have.reduce((x, y) => Math.abs(y - m) < Math.abs(x - m) ? y : x); return this.smp((short ? 'p' : 'b') + r, t, g, to, { rate: Math.pow(2, (m - r) / 12 - BASS_CENTS[r] / 1200), dur: d }); },
    cut(data, t, g = 1, rev = 0.1) { const b = sound(1, data.length); b.copyToChannel(data, 0); const s = ctx.createBufferSource(), a = G(g, F('highpass', 160, 0.7, F('peaking', 1800, 0.8, vox, 3))); s.buffer = b; s.connect(a); if (rev) a.connect(G(rev, voxHall())); s.start(t); spans.push([t, t + data.length / SR]); },
    silence(a, b) { brake.gain.setValueAtTime(1, a); brake.gain.linearRampToValueAtTime(0, a + 0.012); brake.gain.setValueAtTime(0, b - 0.004); brake.gain.linearRampToValueAtTime(1, b); },
    say(t, a, b, o = {}) {
      const rate = o.rate || 1, d = (b - a) / rate, s = ctx.createBufferSource(), g = G(0, o.to || F('highpass', o.hp || 90, 0.7, vox));
      s.buffer = vb; s.playbackRate.value = rate; s.connect(g);
      if (o.rev) g.connect(G(o.rev, voxHall()));
      const lvl = o.gain ?? 1, f = Math.min(0.012, d / 4);
      env(g.gain, t, [[0, 0], [f, lvl], [d - f, lvl], [d, 0]]);
      s.start(t, a, b - a); if (!o.noDuck) spans.push([t, t + d]); return t + d;
    },
    duckTo(level) { // music drops while the voice is speaking
      const m = []; for (const s of spans.sort((a, b) => a[0] - b[0])) { const l = m[m.length - 1]; if (l && s[0] - l[1] < 0.45) l[1] = Math.max(l[1], s[1]); else m.push([...s]); }
      duck.gain.setValueAtTime(1, 0);
      for (const [a, b] of m) { duck.gain.setValueAtTime(1, Math.max(0, a - 0.1)); duck.gain.linearRampToValueAtTime(level, a + 0.02); duck.gain.setValueAtTime(level, b); duck.gain.linearRampToValueAtTime(1, b + 0.25); }
    },
    kick(t, g = 1, to = duck, click = 0.3) { g = near(g, 0.05); const a = G(0, drive(1.5, to, 'none')); env(a.gain, t, [[0, 0], [0.002, g], [0.09, g * 0.75], [0.36, 0.001, 1]]); const o = osc('sine', 150, t, 0.38, a); env(o.frequency, t, [[0, 210], [0.035, 88, 1], [0.16, 46, 1]]); const c = G(0, F('peaking', 3600, 1.2, F('highpass', 1500, 0.7, to), 5)); env(c.gain, t, [[0, g * click], [0.014, 0.001, 1]]); noise(t, 0.03, c); },
    snare(t, g = 1, to = duck, rev = 0.15) { g = near(g, 0.07); const b = G(1, to); strike('snare', modal('snare', 0.3, [[186, 0.5, 0.2], [331, 0.32, 0.14], [470, 0.14, 0.1], [662, 0.09, 0.07]], 1.4, 0.004), t, g * 0.8, b);
      const w = G(0, F('highpass', 1700, 0.7, F('peaking', 4800, 0.8, b, 4))); env(w.gain, t, [[0, 0], [0.002, g * 0.62], [0.05, g * 0.26, 1], [0.23, 0.001, 1]]); noise(t, 0.25, w); b.connect(G(rev, room())); },
    clap(t, g = 0.4, to = duck) { const f = F('bandpass', 1500, 1.1, to); f.connect(send(0.35, room())); [0, 0.011, 0.023].forEach((x, i) => { const a = G(0, f); env(a.gain, t + x, [[0, g], [i < 2 ? 0.01 : 0.13, 0.001, 1]]); noise(t + x, 0.15, a); }); },
    timp(t, m = 38, g = 0.8, to = hit) { const f = hz(m); const a = strike('timp' + m, modal('timp' + m, 2.2, [[f, 0.4, 1.9], [f * 1.5, 0.42, 1.4], [f * 1.98, 0.24, 1], [f * 2.44, 0.14, 0.7], [f * 0.52, 0.2, 0.3]], 0.9, 0.012), t, near(g), to); a.connect(send(0.35, hall())); },
    taiko(t, g = 0.9, to = hit) { const a = strike('taiko', modal('taiko', 1.6, [[62, 0.8, 1.1], [99, 0.4, 0.6], [142, 0.26, 0.4], [201, 0.16, 0.25], [288, 0.1, 0.16]], 1.6, 0.01), t, near(g), to); a.connect(send(0.55, hall())); },
    hat(t, g = 0.2, d = 0.05, to = duck) { g = near(g, 0.16); const a = G(0, to); env(a.gain, t, [[0, g], [d * 0.4, g * 0.4, 1], [d * 1.5, 0.001, 1]]); const f = F('highpass', 7000, 0.8, pan(0.35, a)); noise(t, d * 1.6, G(0.55, f)); strike('cym', modal('cym', 3, cymbal), t, 1.1, f, 1.22, d * 1.6); },
    crash(t, g = 0.5, d = 2.2, to = hit) { const a = G(0, to); env(a.gain, t, [[0, g * 0.6], [0.012, g], [d, 0.001, 1]]); const f = F('highpass', 2600, 0.5, a), n = G(0, f); env(n.gain, t, [[0, 0.9], [0.4, 0.25, 1], [d, 0.02, 1]]); noise(t, d, n); for (const [p, r] of [[-0.6, 0.94], [0.6, 1.03]]) strike('cym', modal('cym', 3, cymbal), t, 1.2, pan(p, f), r); },
    boom(t, g = 1, to = hit) { const a = G(0, to); env(a.gain, t, [[0, 0], [0.008, g * 0.55], [2.2, 0.001, 1]]); const o = osc('sine', 70, t, 2.3, a); env(o.frequency, t, [[0, 95], [0.35, 38, 1]]); const n = G(0, F('lowpass', 900, 0.7, to)); env(n.gain, t, [[0, g * 1.4], [0.5, 0.001, 1]]); noise(t, 0.55, n); a.connect(send(0.25, hall())); n.connect(send(0.7, hall())); },
    piano(t, m, d, g = 0.2, to = duck) { const f = hz(m), k = 'pno' + m, B = 0.00035, ms = []; for (let h = 1; h < 13; h++) for (const x of [-0.0004, 0.0005]) ms.push([f * h * Math.sqrt(1 + B * h * h) * (1 + x), 0.5 / Math.pow(h, 1.35) * (h % 7 ? 1 : 0.3), 3.6 / Math.pow(h, 0.7) * Math.pow(220 / f, 0.3)]); const a = strike(k, modal(k, 3.2, ms, 0.12, 0.006), t, near(g, 0.12) * 0.8, pan(Math.round(Math.max(-0.5, Math.min(0.5, (m - 60) / 40)) * 8) / 8, FS('lowpass', 4200, 0.5, to)), 1, d); a.connect(send(0.3, tail(to))); },
    epiano(t, m, d, g = 0.15, to = duck) { const a = G(0, pan(m % 2 ? 0.55 : -0.55, to)); env(a.gain, t, [[0, 0], [0.006, g], [d, 0.001, 1]]); const c = osc('sine', hz(m), t, d, a), mg = G(0, c.frequency); env(mg.gain, t, [[0, hz(m) * 1.2], [d * 0.5, 1, 1]]); osc('sine', hz(m) * 2, t, d, mg); },
    bell(t, m, d, g = 0.2, to = hit) { const f = hz(m), k = 'bell' + m; strike(k, modal(k, 2, [[f, 0.7, 1.9], [f * 1.003, 0.35, 1.7], [f * 2.76, 0.3, 0.8], [f * 5.4, 0.13, 0.35], [f * 8.9, 0.06, 0.15]], 0.15, 0.002), t, g, to, 1, d); },
    nylon(t, notes, d, g = 0.3, to = duck) { notes.forEach((m, i) => { const side = pan(Math.min(1, -0.7 + i * 0.45), to); const at = t + i * 0.011, b = string(hz(m), 1.2, 0.992, 0, 0.32), s = ctx.createBufferSource(), a = G(0, FS('peaking', 210, 1.2, side, 4)); s.buffer = b; s.playbackRate.value = b.rate; s.connect(a); env(a.gain, at, [[0, near(g)], [d * 0.7, g * 0.8], [d, 0]]); s.start(at); s.stop(at + d); }); },
    bass(t, m, d, g = 0.5, to = duck) { const a = G(0, drive(3.2, F('peaking', 420, 0.8, F('lowshelf', 75, 0.7, G(0.6, to), -4), 5), 'none')); env(a.gain, t, [[0, 0], [0.008, g], [d * 0.8, g * 0.6], [d, 0]]); osc('sine', hz(m), t, d, a); const h = G(0.4, a); osc('triangle', hz(m) * 2, t, d, h); osc('triangle', hz(m) * 4, t, d, G(0.3, h)); },
    brass(t, notes, d, g = 0.12, to = duck, bright = 3200) { const a = G(0, F('peaking', 1300, 0.9, to, 3)), f = F('lowpass', 400, 0.9, drive(1.5, pan(-0.6, a))), f2 = F('lowpass', 400, 0.9, drive(1.5, pan(0.6, a))); env(a.gain, t, [[0, 0], [0.018, g], [0.07, g * 0.78], [Math.max(0.08, d - 0.05), g * 0.8], [Math.max(0.1, d), 0]]); for (const q of [f, f2]) env(q.frequency, t, [[0, 350], [0.045, bright * 1.25], [Math.max(0.09, d), bright * 0.55]]); a.connect(send(0.4, room())); for (const m of notes) for (const x of [-11, -3, 4, 10]) { const o = osc('sawtooth', hz(m), t, Math.max(0.1, d), G(0.6, x < 0 ? f : f2)); env(o.detune, t, [[0, x - 45], [0.05, x]]); } },
    // four guitar takes, hard left and right: two gain stages, then a speaker cabinet
    amp() { const mk = (p, v) => { const cab = F('lowpass', 4700, 0.8, F('lowpass', 5600, 0.7, F('peaking', 2300 + v, 1.1, F('peaking', 420, 1, F('peaking', 115, 1.1, F('highpass', 75, 0.7, pan(p, G(0.3, hit))), 4), -4), 5))); return F('highpass', 140, 0.7, F('peaking', 850, 0.8, drive(14, F('highpass', 110, 0.7, drive(4, cab))), 5)); }; return [mk(-1, 0), mk(1, 150), mk(-0.75, 320), mk(0.75, -200)]; },
    grit(t, m, d, g = 0.3, to = hit) { const a = G(0, F('lowpass', 900, 0.8, drive(3, to, '2x'))); env(a.gain, t, [[0, 0], [0.004, g], [d * 0.85, g * 0.7], [d, 0]]); osc('sawtooth', hz(m), t, d, a); osc('sine', hz(m), t, d, a); },
    chug(amps, t, m, d, mute, g = 0.5, grit = true) { amps.forEach((amp, i) => { const a = G(0, amp), at = Math.max(0, t + i * 0.004 + R() * 0.007), lvl = near(g, 0.08); env(a.gain, at, [[0, lvl], [Math.max(0.02, d - 0.025), mute ? lvl * 0.3 : lvl * 0.9], [d, 0]]); for (const iv of mute ? [0, 7] : [0, 7, 12]) { const s = ctx.createBufferSource(); s.buffer = string(hz(m + iv), mute ? 0.4 : 3, mute ? 0.955 : 0.9988, i); s.playbackRate.value = s.buffer.rate * (1 + (i - 1.5) * 0.0011); s.connect(a); s.start(at); s.stop(at + d); } }); if (grit) this.grit(t, m, d, mute ? 0.13 : 0.17); },
    riser(t, d, g = 0.25, to = hit) { const a = G(0, to), f = F('bandpass', 400, 1.6, a); env(a.gain, t, [[0, 0.0005], [d, g, 1], [d + 0.02, 0]]); env(f.frequency, t, [[0, 300], [d, 6500, 1]]); noise(t, d + 0.03, f); },
    cello(t, m, d, g = 0.09, to = duck) { const a = G(0, F('peaking', 240, 1.5, F('lowpass', 1500, 0.6, to), 5)); env(a.gain, t, [[0, 0], [d * 0.3, g], [d * 0.75, g], [d, 0]]); a.connect(send(0.35, tail(to))); for (const x of [-6, 5]) { const o = osc('sawtooth', hz(m), t, d, pan(x / 9, a), x); osc('sine', 4.9 + x * 0.04, t, d, G(9, o.detune)); } },
    crackle(d, g = 0.05, to = hit) { const s = ctx.createBufferSource(); s.buffer = once('crackle', () => { const n = sound(1, 23 * SR), x = n.getChannelData(0), R = rng(5); for (let i = 0; i < x.length; i++) x[i] = (R() * 2 - 1) * 0.02 + (R() < 0.0003 ? (R() * 2 - 1) * (0.3 + 0.7 * R()) : 0); return n; }); s.loop = true; s.connect(G(g, F('bandpass', 2600, 0.4, to))); s.start(0); s.stop(d); },
    organ(t, notes, d, g = 0.1, to = duck) { // church organ: stacked pipes, slow air, big room
      const wave = pipes = pipes || ctx.createPeriodicWave(new Float32Array(17), Float32Array.from([0, 1, 0.8, 0.42, 0.6, 0.12, 0.34, 0.05, 0.36, 0, 0.1, 0, 0.16, 0, 0, 0, 0.13])), a = G(0, F('lowpass', 5200, 0.5, to)); env(a.gain, t, [[0, 0], [0.05, g], [Math.max(0.06, d - 0.08), g], [d, 0]]); a.connect(send(0.55, tail(to)));
      notes.forEach((m, i) => { for (const [x, p] of [[-4, -0.5], [4, 0.5]]) { const o = ctx.createOscillator(); o.setPeriodicWave(wave); o.frequency.value = hz(m); o.detune.value = x + i; o.connect(pan(p, a)); o.start(Math.max(0, t)); o.stop(t + d); } });
    },
    choir(t, notes, d, g = 0.1, to = duck) { // "aah": buzzing voices shaped by three mouth resonances
      const mouth = shared(to, 'mouth', () => { const i = G(1), o = G(1, to); o.connect(send(0.8, tail(to))); for (const [f, q, k] of [[720, 5, 1], [1180, 6, 0.7], [2750, 7, 0.32]]) i.connect(F('bandpass', f, q, G(k * 2.2, o))); return i; }), a = G(0, mouth); env(a.gain, t, [[0, 0], [Math.min(0.35, d * 0.3), g], [d * 0.8, g], [d, 0]]);
      notes.forEach((m, i) => { for (const x of [-13, 2, 12]) { const o = osc('sawtooth', hz(m), t, d, pan(x / 16, a), x); osc('sine', 4.7 + i * 0.23 + x * 0.02, t, d, G(13, o.detune)); } });
    },
    strings(t, notes, d, g = 0.05, to = duck, bright = 2600) { const a = G(0, F('lowpass', bright, 0.5, to)); env(a.gain, t, [[0, 0], [Math.min(0.25, d * 0.3), g], [d * 0.85, g], [d, 0]]); a.connect(send(0.4, tail(to))); for (const m of notes) for (const x of [-10, -3, 4, 11]) { const o = osc('sawtooth', hz(m), t, d, pan(x / 13, a), x); osc('sine', 5.1 + x * 0.03, t, d, G(6, o.detune)); } },
    lead(seq, p, g = 0.12, to = hit) { // singing distorted lead guitar
      const s = seq[0][0], l = seq[seq.length - 1], z = l[0] + l[2], out2 = G(g, pan(p, to)), cab = F('highpass', 220, 0.7, F('peaking', 1700, 0.9, F('lowpass', 4400, 0.8, out2), 4)), a = G(0, F('lowpass', 2600, 0.7, drive(7, cab))), o = osc('sawtooth', hz(seq[0][1]), s, z - s, a), o2 = osc('square', hz(seq[0][1]), s, z - s, G(0.35, a), 5), v = G(0, o.detune); v.connect(o2.detune); osc('sine', 5.8, s, z - s, v); out2.connect(send(0.5, hall()));
      a.gain.setValueAtTime(0, s); v.gain.setValueAtTime(0, s); seq.forEach(([t, m, d], i) => { for (const x of [o, o2]) { x.frequency.setValueAtTime(i ? hz(seq[i - 1][1]) : hz(m) * 0.94, t); x.frequency.exponentialRampToValueAtTime(hz(m), t + 0.045); } a.gain.linearRampToValueAtTime(0.75, t + 0.02); a.gain.setValueAtTime(0.75, t + d * 0.85); a.gain.linearRampToValueAtTime(i === seq.length - 1 ? 0 : 0.4, t + d - 0.005); v.gain.setValueAtTime(0, t + 0.01); v.gain.linearRampToValueAtTime(24, t + Math.max(0.15, d * 0.6)); });
    },
    mallet(t, m, g = 0.3, to = duck, p = 0) { const f = hz(m), k = 'mal' + m; const a = strike(k, modal(k, 1.6, [[f, 0.8, 1.3], [f * 3.93, 0.26, 0.3], [f * 9.3, 0.08, 0.08]], 0.2, 0.003), t, near(g), pan(p, to)); a.connect(send(0.35, hall())); },
    pluck(t, m, d, g = 0.3, to = duck, p = 0) { const b = string(hz(m), 0.6, 0.975, 0, 0.4), s = ctx.createBufferSource(), a = G(0, pan(p, FS('peaking', 900, 0.8, to, 3))); s.buffer = b; s.playbackRate.value = b.rate; s.connect(a); env(a.gain, t, [[0, near(g)], [d * 0.7, g * 0.5], [d, 0]]); a.connect(send(0.12, hall())); s.start(t); s.stop(t + d); },
    snap(t, g = 0.3, to = duck, p = 0) { const q = pan(p, to), f = FS('bandpass', 2300, 2.2, q), h = FS('highpass', 5200, 0.7, q); f.connect(send(0.5, room())); const a = G(0, f), c = G(0, h); env(a.gain, t, [[0, g * 2.4], [0.05, 0.001, 1]]); env(c.gain, t, [[0, g * 0.5], [0.012, 0.001, 1]]); noise(t, 0.06, a); noise(t, 0.02, c); },
    tick(t, m, d, g, to, bright) { const a = G(0, FS('lowpass', Math.round(bright / 100) * 100, 1, to)); env(a.gain, t, [[0, 0], [0.006, g], [d, 0]]); osc('sawtooth', hz(m), t, d, a, -5); osc('sawtooth', hz(m), t, d, a, 6); }, // light and cheap repeated string note
    grains(t, d, rate, make, g, to, keep) { // many tiny random sounds: crackling wood, a clapping crowd
      const fill = () => { const n = Math.floor(d * SR), b = sound(2, n), l = b.getChannelData(0), r = b.getChannelData(1);
      for (let x = 0; x < d;) { const e = rate(x / d); x += -Math.log(1 - R() * 0.999) / Math.max(0.5, e); const { amp, f, ms } = make(R), i0 = Math.floor(x * SR), len = Math.floor(ms * 6 * SR / 1000), p = R(), w = 2 * Math.PI * f / SR; let y1 = 0, y2 = 0; const q = Math.exp(-1 / (ms * SR / 1000)), c = 2 * q * Math.cos(w), q2 = q * q; for (let i = 0; i < len && i0 + i < n; i++) { const y = (i < 40 ? (R() * 2 - 1) : (R() * 2 - 1) * 0.12) + c * y1 - q2 * y2; y2 = y1; y1 = y; l[i0 + i] += y * amp * (1 - p); r[i0 + i] += y * amp * p; } } return b; };
      const s = ctx.createBufferSource(), a = G(g, to); s.buffer = keep ? once(keep, fill) : fill(); s.loop = !!keep; s.connect(a); s.start(t); return a;
    },
    fire(d, g = 1, to = hit) { // fireplace: low breathing flames plus dry snapping wood
      const bed = G(0, to), low = F('lowpass', 190, 0.6, G(1.5, bed)), hiss = F('bandpass', 1500, 0.4, G(0.07, bed)); env(bed.gain, 0.35, [[0, 0], [0.5, 0.2 * g], [d - 2, 0.2 * g], [d - 0.36, 0]]); noise(0.3, d - 0.3, low); noise(0.3, d - 0.3, hiss); osc('sine', 0.37, 0, d, G(0.05 * g, bed.gain)); osc('sine', 1.3, 0, d, G(0.03 * g, bed.gain));
      const c = this.grains(0.6, 21, () => 11, R => { const big = R() < 0.07; return { amp: (big ? 0.5 : 0.05 + 0.16 * R() ** 2), f: big ? 900 + 900 * R() : 1800 + 5200 * R(), ms: big ? 5 : 0.6 + 1.6 * R() }; }, 0.22 * g, to, 'fire'); c.gain.setValueAtTime(0.22 * g, d - 2); c.gain.linearRampToValueAtTime(0, d - 0.05);
    },
    match(t, to = hit) { const f = F('bandpass', 3800, 0.8, to), a = G(0, f); env(a.gain, t, [[0, 0], [0.02, 0.35], [0.16, 0.22], [0.2, 0.9], [0.34, 0.3], [0.8, 0.001, 1]]); env(f.frequency, t, [[0, 5200], [0.18, 4200], [0.3, 1500], [0.8, 500]]); noise(t, 0.85, a); }, // strike, then the flame catches
    echo(time, feedback, to) { const d = ctx.createDelay(2), k = G(feedback, d), f = F('lowpass', 2200, 0.5, k); d.delayTime.value = time; d.connect(f); d.connect(to); return d; },
    horn(t, d = 0.7, g = 0.2, to = hit) { const a = G(0, to), f = F('bandpass', 1500, 0.9, a), n = F('peaking', 900, 2, f, 8); env(a.gain, t, [[0, 0], [0.03, g], [d - 0.12, g], [d, 0]]); for (const x of [0, 14]) { const o = osc('sawtooth', 480, t, d, n, x); env(o.frequency, t, [[0, 360], [0.1, 590], [d - 0.15, 640], [d, 420]]); osc('sine', 27, t, d, G(38, o.detune)); } a.connect(send(0.25, room())); }, // paper party horn
    cheer(t, d, g = 0.5, to = hit) { // applause with a few "woo!"s
      this.grains(t, d, x => 170 * Math.min(1, x * 9) * (x > 0.55 ? Math.max(0.03, 1 - (x - 0.55) / 0.45) : 1), R => ({ amp: 0.05 + 0.1 * R(), f: 750 + 1700 * R(), ms: 2 + 5 * R() }), 0.2 * g, to);
      for (let i = 0; i < 6; i++) { const s = t + 0.1 + R() * d * 0.35, l = 0.6 + R() * 0.35, base = 330 + 260 * R(), p = pan(Math.round((R() * 1.6 - 0.8) * 4) / 4, to), a = G(0, p); env(a.gain, s, [[0, 0], [0.12, 0.05 * g], [l * 0.7, 0.045 * g], [l, 0]]); a.connect(send(0.6, room())); const m = F('bandpass', 650, 1.6, a), o = osc('sawtooth', base, s, l, m); env(o.frequency, s, [[0, base], [l * 0.45, base * 1.75], [l, base * 1.15]]); }
    },
    violin(seq, g = 0.12, to = duck) { // seq: [time, midi, dur], one bowed line with slides and vibrato
      const body = F('peaking', 285, 3, F('peaking', 470, 2.5, F('peaking', 760, 2, F('peaking', 1180, 2, F('peaking', 2750, 1.1, F('lowpass', 6200, 0.6, F('highpass', 200, 0.7, to)), 6), 3), -4), 5), 5), trem = G(1, body), a = G(0, trem); trem.connect(send(0.5, hall()));
      const t0 = seq[0][0], l = seq[seq.length - 1], t1 = l[0] + l[2], o = osc('sawtooth', hz(seq[0][1]), t0, t1 - t0 + 0.1, a), vib = G(0, o.detune); osc('sine', 5.5, t0, t1 - t0 + 0.1, vib); osc('sine', 5.5, t0, t1 - t0 + 0.1, G(0.09, trem.gain)); osc('sine', 0.83, t0, t1 - t0 + 0.1, G(5, o.detune)); /* unsteady hand */ const bow = F('bandpass', 3100, 0.7, G(0.09, a)); noise(t0, t1 - t0 + 0.1, bow);
      a.gain.setValueAtTime(0, t0); vib.gain.setValueAtTime(0, t0); o.frequency.setValueAtTime(hz(seq[0][1]), t0);
      seq.forEach(([t, m, d], i) => { if (i) { o.frequency.setValueAtTime(hz(seq[i - 1][1]), t - 0.03); o.frequency.exponentialRampToValueAtTime(hz(m), t + 0.07); } a.gain.linearRampToValueAtTime(g, t + 0.14); a.gain.setValueAtTime(g, t + d * 0.7); a.gain.linearRampToValueAtTime(i === seq.length - 1 ? 0 : g * 0.45, t + d - 0.03); vib.gain.linearRampToValueAtTime(4, t + 0.1); vib.gain.linearRampToValueAtTime(26, t + d * 0.6); });
    },
  };
  // notes wait in a queue and are created just before they sound, so a long song costs no more per second than a short one
  const queue = [], lazy = !!ctx.suspend && !SAFARI; let live = false;
  let count = 0; const lucky = (i, f) => { const was = luck; luck = rng(977 + i * 7919); const r = f(); luck = was; return r; };
  S.at = (t, f) => { if (live) return f(); const i = count++; if (t >= from && t < to) queue.push([t, () => lucky(i, f)]); };
  for (const [names, k] of [['kick snare clap timp taiko hat crash boom piano epiano bell nylon bass brass riser cello organ choir strings mallet pluck snap tick cheer', 0], ['smp bassgtr:0 chug', 1], ['any', 2]]) for (const x of names.split(' ')) {
    const [name, pos] = x.split(':'), f = S[name], i = pos ? +pos : k; S[name] = (...a) => live ? f.apply(S, a) : S.at(a[i], () => f.apply(S, a));
  }
  const tidy = () => { for (const c of Object.values(made)) { c.disconnect(); c.buffer = sound(2, 128); } for (const k of kept) k.disconnect(); kept.length = 0; }; // otherwise Safari keeps about 15 MB for every echo
  S.render = async step => { // step(share done) returns false to give up
    const W = 1.5, soon = 0.15; let n = 0; queue.sort((a, b) => a[0] - b[0]);
    const flush = until => { live = true; while (n < queue.length && queue[n][0] < until) { queue[n][1](); queue[n++] = null; } live = false; };
    if (!lazy) { flush(Infinity); const b = await ctx.startRendering(); tidy(); if (step && step(to - from) === false) throw new Error('stopped'); return b; }
    flush(from + W + soon);
    return new Promise((ok, no) => {
      for (let x = W; x < to - from - 0.1; x += W) ctx.suspend(x).then(() => { if (step && step(W) === false) { no(new Error('stopped')); master.disconnect(); queue.length = n = 0; return ctx.resume(); } flush(from + x + W + soon); ctx.resume(); }).catch(no);
      ctx.startRendering().then(b => { tidy(); ok(b); }, no);
    });
  };
  return S;
}

/* ---------- little instruments and noises shared by the everyday melos ---------- */
function trumpeter(S) { let wave; return (t, m, d, g, p = 0, to = S.hit) => S.at(t, () => { // brass gets brighter when it is blown harder; the lips slide up into each note
  wave = wave || S.ctx.createPeriodicWave(new Float32Array(15), Float32Array.from([0, 1, 1.15, 1.2, 1, 0.8, 0.62, 0.45, 0.34, 0.24, 0.17, 0.12, 0.08, 0.05, 0.03]));
  const o1 = S.G(1, S.pan(p, to)), a = S.G(0, S.F('peaking', 1250, 1, S.F('peaking', 2700, 1.2, S.F('highpass', 180, 0.7, o1), 4), 4)), f = S.F('lowpass', 600, 0.6, a); o1.connect(S.G(0.4, S.hall));
  S.env(a.gain, t, [[0, 0], [0.02, g], [0.07, g * 0.72], [Math.max(0.08, d * 0.82), g * 0.82], [Math.max(0.1, d), 0]]); S.env(f.frequency, t, [[0, 500], [0.03, 6800], [0.1, 3800], [Math.max(0.12, d), 2300]]);
  for (const x of [-6, 5]) { const o = S.ctx.createOscillator(); o.setPeriodicWave(wave); o.frequency.value = hz(m); o.connect(f); o.start(t); o.stop(t + Math.max(0.12, d) + 0.02); S.env(o.detune, t, [[0, x - 55], [0.045, x + 4], [0.1, x]]); if (d > 0.5) { const v = S.G(0, o.detune); S.env(v.gain, t, [[0, 0], [0.25, 0], [d * 0.8, 10]]); S.osc('sine', 5.4, t, d, v); } }
  const c = S.G(0, S.F('bandpass', 2400, 1, o1)); S.env(c.gain, t, [[0, g * 0.5], [0.03, 0.001, 1]]); S.noise(t, 0.04, c);
}); }
function tools(S) {
  const kept = new Map(), memo = (to, key, make) => { let m = kept.get(to); if (!m) kept.set(to, m = {}); return m[key] || (m[key] = make()); }, waves = {}; // fixed filters are built once
  const wave = (key, list) => waves[key] || (waves[key] = S.ctx.createPeriodicWave(new Float32Array(list.length), Float32Array.from(list)));
  const ringing = (t, d, w, f, det, to) => { const o = S.ctx.createOscillator(); o.setPeriodicWave(w); o.frequency.value = f; o.detune.value = det; o.connect(to); o.start(Math.max(0, t)); o.stop(t + d); return o; };
  const T = {
    vol: (to, g) => memo(to, 'g' + g, () => S.G(g, to)), low: (to, f) => memo(to, 'l' + f, () => S.F('lowpass', f, 0.7, to)),
    pauses(P, v0, min, every, f) { let last = -99; for (let i = 1; i < P.segs.length; i++) { const a = v0 + P.segs[i - 1][1], z = v0 + P.segs[i][0]; if (z - a > min && a - last > every) { f(a, z); last = a; } } }, // an answer when the speaker takes a breath
    note: (t, m, d, g, to, o = {}) => S.at(t, () => { const a = S.G(0, o.lp ? T.low(to, o.lp) : to); S.env(a.gain, t, [[0, 0], [0.012, g], [d * 0.75, g * 0.7], [d, 0]]); S.osc(o.type || 'sine', hz(m), t, d, a); }),
    kazoo: (t, m, d, g, to) => S.at(t, () => { // a hum through a paper membrane
      const body = memo(to, 'kazoo', () => { const i = S.G(1); for (const [f, q, k] of [[620, 2, 0.7], [1250, 2.2, 1], [2900, 1.6, 0.55]]) i.connect(S.F('bandpass', f, q, S.G(k, to))); return i; }), a = S.G(0, body), buzz = S.drive(5, a, '2x'); S.env(a.gain, t, [[0, 0], [0.03, g], [d * 0.8, g * 0.9], [d, 0]]);
      for (const x of [0, 7]) { const o = S.osc('sawtooth', hz(m), t, d, S.G(0.5, buzz), x); S.env(o.frequency, t, [[0, hz(m - 1.5)], [0.06, hz(m)]]); S.osc('sine', 6.2, t, d, S.G(16, o.detune)); }
    }),
    whistle: (t, m, d, g, to) => S.at(t, () => { const a = S.G(0, to); S.env(a.gain, t, [[0, 0], [Math.min(0.04, d * 0.3), g], [d * 0.8, g * 0.85], [d, 0]]); a.connect(memo(to, 'air', () => S.G(0.3, S.hall))); const o = S.osc('sine', hz(m), t, d, a); S.env(o.detune, t, [[0, -140], [0.06, 0]]); S.osc('sine', 5.6, t, d, S.G(17, o.detune)); S.osc('sine', hz(m) * 2, t, d, S.G(0.035, a)); S.noise(t, d, S.F('bandpass', hz(m), 5, S.G(0.22, a))); }),
    clarinet: (t, m, d, g, to) => S.at(t, () => { const f = S.F('lowpass', 2300, 0.6, to), a = S.G(0, f); S.env(a.gain, t, [[0, 0], [0.018, g], [d * 0.8, g * 0.8], [d, 0]]); a.connect(memo(to, 'cl', () => S.G(0.18, S.hall))); const o = ringing(t, d, wave('cl', [0, 1, 0.04, 0.62, 0.05, 0.36, 0.05, 0.16, 0.03, 0.09, 0, 0.05]), hz(m), 0, a); S.env(o.detune, t, [[0, -40], [0.03, 0]]); S.noise(t, d, S.F('bandpass', 2400, 0.8, S.G(0.03, a))); }),
    accordion: (t, notes, d, g, to) => S.at(t, () => { const a = S.G(0, memo(to, 'reeds', () => S.F('highpass', 220, 0.7, S.F('lowpass', 3400, 0.6, to)))); S.env(a.gain, t, [[0, 0], [0.06, g], [d * 0.6, g * 1.1], [d, 0]]); a.connect(memo(to, 'ac', () => S.G(0.25, S.hall))); for (const m of notes) for (const x of [-13, 0, 14]) ringing(t, d, wave('reed', [0, 1, 0.7, 0.85, 0.45, 0.5, 0.3, 0.3, 0.2, 0.18, 0.12, 0.1, 0.07]), hz(m), x, S.pan(x / 30, a)); }),
    hammond: (t, notes, d, g, to, up) => S.at(t, () => { // drawbar organ through a turning speaker
      const a = S.G(0, S.F('lowpass', 3600, 0.5, to)), turn = S.G(1, a); S.env(a.gain, t, [[0, 0], [0.03, g], [Math.max(0.05, d - 0.07), g], [d, 0]]); a.connect(memo(to, 'ham', () => S.G(0.2, S.hall))); S.osc('sine', 6.4, t, d, S.G(0.2, turn.gain));
      for (const m of notes) { const o = ringing(t, d, wave('ham', [0, 0.7, 1, 0.75, 0.42, 0, 0.3, 0, 0.26]), hz(m - 12), 0, turn); S.osc('sine', 6.4, t, d, S.G(7, o.detune)); if (up) S.env(o.frequency, t, [[0, hz(m - 17)], [0.28, hz(m - 12), 1]]); }
      const c = S.G(0, S.F('bandpass', 2600, 1, to)); S.env(c.gain, t, [[0, g * 0.8], [0.012, 0.001, 1]]); S.noise(t, 0.02, c); // key click
    }),
    ding: (t, m, d, g, p = 0) => S.at(t, () => { const o = S.pan(p, S.hit), f = hz(m); for (const [x, l, k] of [[1, 1, 1], [2.01, 0.42, 0.7], [3.02, 0.2, 0.45], [5.43, 0.1, 0.2]]) { if (f * x > 17000) continue; const a = S.G(0, o); S.env(a.gain, t, [[0, 0], [0.003, g * l], [d * k, 0.0005, 1]]); if (x === 1) a.connect(memo(S.hit, 'dg', () => S.G(0.2, S.hall))); S.osc('sine', f * x, t, d * k, a); } }),
    knock: (t, g) => S.at(t, () => { for (const [f, l, d] of [[150, 1, 0.13], [262, 0.7, 0.09], [430, 0.4, 0.06], [780, 0.2, 0.035]]) { const a = S.G(0, S.hit); S.env(a.gain, t, [[0, 0], [0.002, g * l * 0.6], [d, 0.0005, 1]]); if (l > 0.6) a.connect(memo(S.hit, 'kn', () => S.G(0.5, S.room))); const o = S.osc('sine', f, t, d, a); S.env(o.frequency, t, [[0, f * 1.25], [0.02, f]]); } const c = S.G(0, S.F('bandpass', 1300, 0.8, S.hit)); S.env(c.gain, t, [[0, g * 0.9], [0.02, 0.001, 1]]); S.noise(t, 0.03, c); }), // knuckles on a wooden door
    clink: (t, g, p = 0) => S.at(t, () => { const o = S.pan(Math.round(p * 4) / 4, S.hit); for (const [f, l, d] of [[2310, 0.7, 0.55], [2390, 0.6, 0.6], [4120, 0.6, 0.35], [6480, 0.4, 0.2], [8900, 0.2, 0.1]]) { const a = S.G(0, o); S.env(a.gain, t, [[0, 0], [0.001, g * l], [d, 0.0005, 1]]); S.osc('sine', f, t, d, a); } }), // two glasses
    pop: (t, g) => S.at(t, () => { const a = S.G(0, S.hit); S.env(a.gain, t, [[0, 0], [0.003, g], [0.075, 0.001, 1]]); a.connect(S.G(0.5, S.room)); const o = S.osc('sine', 300, t, 0.08, a); S.env(o.frequency, t, [[0, 260], [0.05, 1150, 1]]); const n = S.G(0, S.F('bandpass', 1500, 0.6, S.hit)); S.env(n.gain, t, [[0, g * 1.2], [0.05, 0.001, 1]]); S.noise(t, 0.06, n); }), // the cork
    fizz: (t, d, g) => S.at(t, () => { const a = S.G(0, S.hit); S.env(a.gain, t, [[0, 0], [0.05, g], [d, 0.001, 1]]); S.noise(t, d, S.F('highpass', 5200, 0.6, a)); }),
    hiss: (t, d, f, g) => S.at(t, () => { const a = S.G(0, S.hit); S.env(a.gain, t, [[0, 0], [0.12, g], [d * 0.6, g * 0.7], [d, 0]]); S.noise(t, d, S.F('bandpass', f, 0.5, a)); }), // a breath
    psst: (t, g, p) => S.at(t, () => { const o = S.pan(p, S.hit), n = (at, d, f, q, pts) => { const a = S.G(0, o); S.env(a.gain, at, pts); S.noise(at, d, S.F('bandpass', f, q, a)); }; n(t, 0.03, 1400, 0.8, [[0, g * 0.9], [0.025, 0.001, 1]]); n(t + 0.035, 0.24, 6400, 0.9, [[0, 0], [0.03, g], [0.17, g * 0.75], [0.23, 0]]); n(t + 0.285, 0.05, 4200, 0.8, [[0, g * 1.1], [0.045, 0.001, 1]]); }),
    clock: (t, tick, g, to) => S.at(t, () => { const f = tick ? 2600 : 1900, a = S.G(0, S.F('bandpass', f, 3.5, S.pan(-0.2, to))), b = S.G(0, S.pan(-0.2, to)); S.env(a.gain, t, [[0, g * 3], [0.022, 0.001, 1]]); S.noise(t, 0.03, a); S.env(b.gain, t, [[0, 0], [0.001, g * 0.6], [0.03, 0.001, 1]]); S.osc('sine', f, t, 0.035, b); }),
    bongo: (t, m, g, to) => S.at(t, () => { const f = hz(m), a = S.G(0, S.pan(m > 60 ? 0.3 : 0.1, to)); S.env(a.gain, t, [[0, 0], [0.002, g * 1.6], [0.05, g * 0.6, 1], [0.2, 0.001, 1]]); const o = S.osc('sine', f, t, 0.21, a); S.env(o.frequency, t, [[0, f * 1.35], [0.025, f, 1]]); S.osc('sine', f * 1.83, t, 0.08, S.G(0.35, a)); const c = S.G(0, S.F('bandpass', 1900, 1, a)); S.env(c.gain, t, [[0, 0.8], [0.01, 0.001, 1]]); S.noise(t, 0.02, c); }),
    beep: (t, d, g) => S.at(t, () => { const f = S.F('peaking', 1300, 1.2, S.F('lowpass', 3800, 0.7, S.pan(0.4, S.hit)), 7), a = S.G(0, f); S.env(a.gain, t, [[0, 0], [0.012, g], [Math.max(0.02, d - 0.02), g], [d, 0]]); a.connect(memo(S.hit, 'bp', () => S.G(0.2, S.room))); for (const h of [415, 523]) { S.osc('sawtooth', h, t, d, S.G(0.6, a)); S.osc('square', h * 1.003, t, d, S.G(0.3, a)); } }), // a taxi
    skid: (t, d, g) => S.at(t, () => { const a = S.G(0, S.hit); S.env(a.gain, t, [[0, 0], [0.05, g], [d * 0.75, g * 0.8], [d, 0]]); a.connect(S.G(0.2, S.room)); for (const [f, k] of [[1080, 0.35], [1390, 0.25], [2150, 0.12]]) { const o = S.osc('sawtooth', f, t, d, S.G(k, S.F('bandpass', f * 1.2, 1.5, a))); S.env(o.frequency, t, [[0, f * 1.05], [d * 0.4, f * 0.97], [d, f * 0.74]]); S.osc('sine', 31, t, d, S.G(70, o.detune)); } const n = S.F('bandpass', 1500, 2.2, a); S.noise(t, d, n); S.env(n.frequency, t, [[0, 1700], [d, 1050]]); }), // tyres
    rooster: (t, g) => S.at(t, () => { // cock-a-doodle-doo: four cries through a small beak
      const o1 = S.G(1, S.hit), mouth = S.G(1); o1.connect(S.G(0.35, S.hall)); for (const [f, q, k] of [[1050, 2.2, 1], [2150, 2.6, 0.8], [3500, 3, 0.35]]) mouth.connect(S.F('bandpass', f, q, S.G(k, o1)));
      for (const [x, d, l, ps] of [[0, 0.13, 0.7, [560, 760, 690]], [0.17, 0.1, 0.75, [740, 800, 740]], [0.31, 0.2, 0.9, [800, 980, 900]], [0.55, 0.78, 1, [900, 1060, 1010, 640]]]) { const s = t + x, a = S.G(0, mouth), rough = S.G(1, a); S.env(a.gain, s, [[0, 0], [0.025, g * l], [d * 0.75, g * l * 0.8], [d, 0]]); S.osc('sawtooth', 74, s, d, S.G(0.33, rough.gain)); const o = S.osc('sawtooth', ps[0], s, d, rough); S.env(o.frequency, s, ps.map((p, i) => [d * i / (ps.length - 1), p])); S.osc('sine', 11, s, d, S.G(28, o.detune)); }
    }),
    bird: (t, f, n, g, p) => S.at(t, () => { const o = S.pan(p, S.hit); for (let k = 0; k < n; k++) { const s = t + k * 0.105, a = S.G(0, o), up = k % 2 ? 0.82 : 1.22; S.env(a.gain, s, [[0, 0], [0.015, g], [0.055, g * 0.7], [0.08, 0]]); const q = S.osc('sine', f, s, 0.085, a); S.env(q.frequency, s, [[0, f], [0.04, f * up], [0.08, f * (k % 2 ? 1.1 : 0.9)]]); if (!k) a.connect(memo(S.hit, 'bd', () => S.G(0.3, S.hall))); } }),
    cricket: (t, f, g, p) => S.at(t, () => { const a = S.G(0, S.pan(p, S.hit)); for (let k = 0; k < 4; k++) { const s = k * 0.043; a.gain.setValueAtTime(0, t + s); a.gain.linearRampToValueAtTime(g * (0.7 + k * 0.1), t + s + 0.012); a.gain.linearRampToValueAtTime(0, t + s + 0.033); } S.osc('sine', f, t, 0.18, a); S.osc('sine', f * 1.012, t, 0.18, S.G(0.6, a)); }),
    owl: (t, g) => S.at(t, () => { for (const [x, d, l] of [[0, 0.32, 0.8], [0.55, 0.14, 0.6], [0.74, 0.5, 1]]) { const s = t + x, a = S.G(0, S.pan(-0.4, S.hit)); S.env(a.gain, s, [[0, 0], [0.06, g * l], [d * 0.7, g * l * 0.8], [d, 0]]); a.connect(memo(S.hit, 'ow', () => S.G(0.7, S.hall))); const o = S.osc('sine', 392, s, d, a); S.env(o.frequency, s, [[0, 360], [0.07, 396], [d, 365]]); S.osc('sine', 784, s, d, S.G(0.08, a)); S.noise(s, d, S.F('bandpass', 420, 3, S.G(0.2, a))); } }),
    ooh: (t, d, g) => S.at(t, () => { // a crowd that has just heard something
      const o1 = S.G(1, S.hit), mouth = S.G(1); o1.connect(S.G(0.35, S.room)); for (const [f, q, k] of [[420, 3.2, 1.5], [860, 4, 0.8], [2500, 5, 0.12]]) mouth.connect(S.F('bandpass', f, q, S.G(k, o1)));
      for (let i = 0; i < 11; i++) { const base = [120, 135, 150, 165, 190, 215, 235, 255, 280, 310, 340][i], late = 0.12 * S.R(), l = d - late, a = S.G(0, S.pan(Math.round((S.R() * 1.6 - 0.8) * 4) / 4, mouth)); S.env(a.gain, t + late, [[0, 0], [l * 0.25, g * 0.5], [l * 0.6, g * 0.42], [l, 0]]); const o = S.osc('sawtooth', base, t + late, l, a), top = 1.3 + 0.25 * S.R(); S.env(o.frequency, t + late, [[0, base], [l * 0.38, base * top], [l, base * 0.86]]); S.osc('sine', 4.5 + S.R() * 1.5, t + late, l, S.G(14, o.detune)); }
    }),
    toll: (t, m, d, g) => S.at(t, () => { const f = hz(m); for (const [x, l, k] of [[0.5, 0.5, 1], [1, 0.8, 0.8], [1.19, 0.5, 0.6], [1.5, 0.3, 0.45], [2, 0.6, 0.5], [2.74, 0.25, 0.25], [4.1, 0.15, 0.12]]) { const a = S.G(0, S.hit); S.env(a.gain, t, [[0, 0], [0.004, g * l], [d * k, 0.0005, 1]]); if (x < 2) a.connect(memo(S.hit, 'tl', () => S.G(0.3, S.hall))); S.osc('sine', f * x, t, d * k, a); } }), // the big clock at midnight
    rocket: (t, d, g, p = 0) => S.at(t, () => { const a = S.G(0, S.pan(p, S.hit)); S.env(a.gain, t, [[0, 0], [d * 0.2, g * 0.5], [d * 0.85, g], [d, 0]]); a.connect(memo(S.hit, 'rk', () => S.G(0.3, S.hall))); const o = S.osc('sine', 700, t, d, a), n = S.F('bandpass', 1500, 2, S.G(1.2, a)); S.env(o.frequency, t, [[0, 750], [d * 0.7, 2300], [d, 2700]]); S.osc('sine', 13, t, d, S.G(45, o.detune)); S.noise(t, d, n); S.env(n.frequency, t, [[0, 900], [d, 3600]]); }),
    burst: (t, g, p = 0) => S.at(t, () => { // a firework opens, then crackles
      const o1 = S.pan(p, S.hit), a = S.G(0, o1), n = S.G(0, S.F('lowpass', 1300, 0.6, o1)); S.env(a.gain, t, [[0, 0], [0.004, g], [0.4, 0.001, 1]]); const o = S.osc('sine', 120, t, 0.42, a); S.env(o.frequency, t, [[0, 125], [0.2, 48, 1]]); S.env(n.gain, t, [[0, g * 1.3], [0.35, 0.001, 1]]); n.connect(memo(S.hit, 'bs', () => S.G(0.5, S.hall))); S.noise(t, 0.4, n);
      const c = S.G(0, S.F('highpass', 3200, 0.7, o1)); let x = 0.13; while (x < 0.95) { const l = g * (1 - x) * (0.5 + 0.7 * S.R()); c.gain.setValueAtTime(0, t + x); c.gain.linearRampToValueAtTime(l, t + x + 0.002); c.gain.linearRampToValueAtTime(0, t + x + 0.014); x += 0.02 + 0.045 * S.R(); } S.noise(t, 1, c);
    }),
    slide: (t, m1, m2, d, g) => S.at(t, () => { const a = S.G(0, S.pan(0.3, S.hit)); S.env(a.gain, t, [[0, 0], [0.03, g], [d * 0.85, g], [d, 0]]); a.connect(memo(S.hit, 'sl', () => S.G(0.2, S.room))); const o = S.osc('triangle', hz(m1), t, d, a); S.env(o.frequency, t, [[0, hz(m1)], [d, hz(m2), 1]]); S.osc('sine', 7, t, d, S.G(25, o.detune)); S.noise(t, d, S.F('bandpass', 2500, 1, S.G(0.06, a))); }), // slide whistle
    boing: (t, g) => S.at(t, () => { const a = S.G(0, S.F('peaking', 900, 1, S.pan(-0.3, S.hit), 5)); S.env(a.gain, t, [[0, 0], [0.004, g], [0.75, 0.001, 1]]); a.connect(memo(S.hit, 'bg', () => S.G(0.2, S.room))); const o = S.osc('triangle', 150, t, 0.76, a), v = S.G(0, o.detune), w = S.osc('sine', 15, t, 0.76, v); S.env(o.frequency, t, [[0, 135], [0.7, 260]]); S.env(v.gain, t, [[0, 700], [0.75, 60]]); S.env(w.frequency, t, [[0, 13], [0.75, 24]]); }), // a spring
    waah: (t, m, d, g, last) => S.at(t, () => { // a trombone that is sorry for you
      const a = S.G(0, S.hit), f = S.F('lowpass', 400, 3, a), o = ringing(t, d, wave('tb', [0, 1, 1.1, 1, 0.85, 0.65, 0.5, 0.36, 0.26, 0.18, 0.12, 0.08]), hz(m), 0, f); S.env(a.gain, t, [[0, 0], [0.03, g], [d * 0.8, g * 0.85], [d, 0]]); a.connect(memo(S.hit, 'wh', () => S.G(0.25, S.room))); S.env(f.frequency, t, [[0, 350], [Math.min(0.13, d * 0.4), 2300], [d, 420]]); S.env(o.detune, t, [[0, -70], [0.06, 0], [d * 0.55, 0], [d, last ? -190 : -40]]); if (last) { const v = S.G(0, o.detune); S.env(v.gain, t, [[0, 0], [0.2, 45], [d, 70]]); S.osc('sine', 5.5, t, d, v); }
    }),
    haha: (t, d, g) => S.at(t, () => { // the studio audience
      const o1 = S.G(1, S.hit), mouth = S.G(1); o1.connect(S.G(0.35, S.room)); for (const [f, q, k] of [[760, 3, 1.3], [1250, 4, 0.9], [2700, 5, 0.25]]) mouth.connect(S.F('bandpass', f, q, S.G(k, o1)));
      for (let i = 0; i < 12; i++) { const base = [115, 130, 145, 160, 185, 205, 225, 250, 275, 300, 330, 360][i], late = i < 3 ? 0.02 * i : 0.3 * S.R(), step = 0.155 + 0.06 * S.R(), n = Math.floor((d - late) / step), to = S.pan(Math.round((S.R() * 1.6 - 0.8) * 4) / 4, mouth), a = S.G(0, to), h = S.G(0, to), l = n * step, o = S.osc('sawtooth', base, t + late, l, a); S.noise(t + late, l, h);
        for (let k = 0; k < n; k++) { const s = t + late + k * step, q = g * (0.5 + 0.2 * S.R()) * Math.min(1, 1.25 * (1 - k / n) + 0.1), p = base * (1.45 - 0.4 * k / n + 0.12 * S.R()); for (const [y, v] of [[0, 0], [0.025, 0.5], [0.05, 0.1], [step - 0.01, 0]]) h.gain[y ? 'linearRampToValueAtTime' : 'setValueAtTime'](v * q, s + y); for (const [y, v] of [[0, 0], [0.03, 0], [0.055, 1], [step * 0.65, 0.6], [step - 0.01, 0]]) a.gain[y ? 'linearRampToValueAtTime' : 'setValueAtTime'](v * q, s + y); o.frequency.setValueAtTime(p * 1.08, s); o.frequency.linearRampToValueAtTime(p * 0.88, s + step - 0.01); } }
    }),
    wet: (to, g) => memo(to, 'wet' + g, () => S.G(g, to === S.hit ? S.hall : S.hallUnder)),
    twang: to => memo(to, 'twang', () => { const i = S.F('peaking', 1900, 0.8, S.F('highshelf', 3200, 0.7, to, 4), 4); i.connect(T.wet(to, 0.45)); return i; }), // a guitar amp with a spring in it
    puff: (t, d, g, f, q, to, pts, f2) => S.at(t, () => { const a = S.G(0, to), n = S.F('bandpass', f, q, a); S.env(a.gain, t, pts || [[0, 0], [0.004, g], [d, 0.001, 1]]); if (f2) S.env(n.frequency, t, [[0, f], [d, f2, 1]]); S.noise(t, d + 0.01, n); }), // any short burst of air
    wind: (d, g) => { const a = S.G(0, S.hit), f = S.F('bandpass', 480, 2.2, a), h = S.F('bandpass', 1150, 7, S.G(0.5, a)); S.env(a.gain, 0, [[0, 0], [0.5, g], [d - 1.4, g], [d - 0.05, 0]]); S.noise(0, d, f); S.noise(0, d, h); S.osc('sine', 0.27, 0, d, S.G(210, f.frequency)); S.osc('sine', 0.41, 0, d, S.G(330, h.frequency)); S.osc('sine', 0.33, 0, d, S.G(g * 0.4, a.gain)); },
    rain: (d, g) => { const a = S.G(0, S.hit); S.env(a.gain, 0, [[0, 0], [0.4, 1], [d - 1.6, 1], [d - 0.1, 0]]); S.grains(0, 19, () => 75, q => ({ amp: 0.03 + 0.16 * q() ** 3, f: 1500 + 4500 * q(), ms: 0.4 + 1.3 * q() }), 0.3 * g, a, 'rain'); S.noise(0, d, S.F('bandpass', 700, 0.35, S.G(0.022 * g, a))); },
    boot: (t, g) => { T.knock(t, g); T.puff(t + 0.07, 0.09, g * 0.12, 900, 0.7, S.hit); [0.05, 0.085, 0.13, 0.16].forEach((x, i) => T.ding(t + x, 100 + [0, 5, 3, 7][i], 0.22, g * 0.05, 0.2)); }, // a boot with a spur
    shot: (t, g) => { T.puff(t, 0.5, g * 2, 900, 0.3, S.hit); S.at(t, () => { const a = S.G(0, S.hit); S.env(a.gain, t, [[0, 0], [0.002, g * 1.1], [0.16, 0.001, 1]]); a.connect(S.G(0.9, S.hall)); const o = S.osc('sine', 160, t, 0.17, a); S.env(o.frequency, t, [[0, 260], [0.12, 55, 1]]); const n = S.G(0, S.G(0.8, S.hall)); S.env(n.gain, t, [[0, g * 1.6], [0.12, 0.001, 1]]); S.noise(t, 0.13, n); }); S.at(t + 0.16, () => { const a = S.G(0, S.pan(0.7, S.hit)); S.env(a.gain, t + 0.16, [[0, 0], [0.02, g * 0.12], [0.55, 0.001, 1]]); const o = S.osc('sine', 3200, t + 0.16, 0.56, a); S.env(o.frequency, t + 0.16, [[0, 3600], [0.5, 1500, 1]]); }); }, // and the ricochet
    elephant: (t, d, g, p = 0.4) => S.at(t, () => { const o1 = S.pan(p, S.hit), m = S.G(1); o1.connect(S.G(0.5, S.hall)); for (const [f, q, k] of [[700, 1.6, 1], [1600, 2, 0.8], [3000, 2, 0.35]]) m.connect(S.F('bandpass', f, q, S.G(k, o1))); const a = S.G(0, m), rough = S.G(1, a), o = S.osc('sawtooth', 340, t, d, S.drive(3, rough, 'none')); S.env(a.gain, t, [[0, 0], [0.06, g], [d * 0.7, g * 0.9], [d, 0]]); S.osc('sawtooth', 58, t, d, S.G(0.45, rough.gain)); S.env(o.frequency, t, [[0, 300], [d * 0.25, 620], [d * 0.6, 690], [d, 390]]); S.osc('sine', 9, t, d, S.G(40, o.detune)); }),
    monkey: (t, n, g, p = -0.5) => { for (let k = 0; k < n; k++) { const s = t + k * 0.17; S.at(s, () => { const a = S.G(0, S.F('bandpass', 700 + k * 90, 1.6, S.pan(p, S.hit))), o = S.osc('triangle', 330, s, 0.14, a); S.env(a.gain, s, [[0, 0], [0.03, g], [0.08, g * 0.7], [0.13, 0]]); S.env(o.frequency, s, [[0, 300 + k * 30], [0.05, 520 + k * 60], [0.13, 340 + k * 40]]); S.osc('square', 330 + k * 40, s, 0.13, S.G(0.25, a)); }); } },
    steam: (t, d, g) => S.at(t, () => { const a = S.G(0, S.hit); S.env(a.gain, t, [[0, 0], [0.09, g], [d * 0.8, g], [d, 0]]); a.connect(S.G(0.5, S.hall)); for (const [f, k] of [[466, 0.6], [587, 0.5], [698, 0.45], [932, 0.2]]) { const o = S.osc('triangle', f, t, d, S.G(k, a)); S.env(o.frequency, t, [[0, f * 0.86], [0.12, f], [d * 0.8, f], [d, f * 0.9]]); } S.noise(t, d, S.F('bandpass', 2600, 0.6, S.G(0.55, a))); }), // the factory whistle
    ref: (t, d, g) => S.at(t, () => { const a = S.G(0, S.hit), pea = S.G(0.6, a); S.env(a.gain, t, [[0, 0], [0.012, g], [d - 0.03, g], [d, 0]]); a.connect(S.G(0.3, S.hall)); S.osc('square', 34, t, d, S.G(0.4, pea.gain)); S.osc('sine', 2790, t, d, pea); S.osc('sine', 3060, t, d, S.G(0.6, pea)); S.noise(t, d, S.F('bandpass', 2900, 2, S.G(0.5, pea))); }), // a whistle with a pea in it
    roar: (t, d, g) => S.at(t, () => { const a = S.G(0, S.hit); S.env(a.gain, t, [[0, 0], [0.35, g], [d * 0.6, g * 0.8], [d, 0]]); S.noise(t, d, S.F('bandpass', 620, 0.8, a)); S.noise(t, d, S.F('bandpass', 1150, 1.2, S.G(0.6, a))); S.osc('sine', 3.1, t, d, S.G(g * 0.2, a.gain)); }), // a full stadium
    chip: (t, m, d, g, to, type = 'square', m2) => S.at(t, () => { const a = S.G(0, to), o = S.osc(type, hz(m), t, d, a); S.env(a.gain, t, [[0, g], [d * 0.7, g * 0.65], [d, 0]]); if (m2) S.env(o.frequency, t, [[0, hz(m)], [d, hz(m2), 1]]); }),
    sax: (t, m, d, g, to) => S.at(t, () => { const i = memo(to, 'sax', () => { const o = S.G(1, to), x = S.G(1); o.connect(T.wet(to, 0.5)); for (const [f, q, k] of [[480, 1.3, 1.1], [1050, 1.8, 1], [2400, 1.5, 0.55]]) x.connect(S.F('bandpass', f, q, S.G(k, o))); return x; }), a = S.G(0, i), o = ringing(t, d, wave('sax', [0, 1, 0.9, 0.78, 0.7, 0.52, 0.42, 0.3, 0.24, 0.18, 0.14, 0.1, 0.08]), hz(m), 0, a); S.env(a.gain, t, [[0, 0], [Math.min(0.06, d * 0.3), g * 0.75], [Math.min(0.17, d * 0.5), g], [d * 0.78, g * 0.85], [d, 0]]); S.env(o.detune, t, [[0, -150], [Math.min(0.1, d * 0.4), 0]]); if (d > 0.45) { const v = S.G(0, o.detune); S.env(v.gain, t, [[0, 0], [0.25, 0], [d * 0.8, 28]]); S.osc('sine', 5.1, t, d, v); } S.noise(t, d, S.F('bandpass', 2600, 0.7, S.G(0.1, a))); }),
    thunder: (t, d, g) => S.at(t, () => { const a = S.G(0, S.hit), f = S.F('lowpass', 900, 0.5, a), pts = [[0, 0], [0.015, g * 1.4]]; let x = 0.12; while (x < d - 0.3) { pts.push([x, g * (1 - x / d) * (0.35 + 0.9 * S.R())]); x += 0.09 + 0.16 * S.R(); } pts.push([d, 0]); S.env(a.gain, t, pts); a.connect(S.G(0.5, S.hall)); S.env(f.frequency, t, [[0, 2600], [0.25, 500, 1], [d, 110, 1]]); S.noise(t, d, f); }),
    creak: (t, d, g) => S.at(t, () => { const o1 = S.pan(-0.3, S.hit), a = S.G(0, S.F('bandpass', 950, 4, o1)), b = S.G(1, a), o = S.osc('sawtooth', 34, t, d, b); a.connect(S.F('bandpass', 1900, 6, S.G(0.6, o1))); o1.connect(S.G(0.5, S.hall)); S.env(a.gain, t, [[0, 0], [0.1, g], [d * 0.5, g * 0.5], [d * 0.8, g], [d, 0]]); S.env(o.frequency, t, [[0, 28], [d * 0.35, 62], [d * 0.6, 40], [d, 95]]); }), // an old door
    ghost: (t, m, d, g, to = S.hit, p = 0.3) => S.at(t, () => { const a = S.G(0, S.pan(p, to)); S.env(a.gain, t, [[0, 0], [d * 0.25, g], [d * 0.7, g * 0.9], [d, 0]]); a.connect(T.wet(to, 0.8)); const o = S.osc('sine', hz(m), t, d, a), o2 = S.osc('triangle', hz(m), t, d, S.G(0.18, a)); for (const q of [o, o2]) { S.env(q.detune, t, [[0, -180], [d * 0.25, 0], [d * 0.75, 0], [d, -90]]); S.osc('sine', 6, t, d, S.G(32, q.detune)); } }), // a singing saw
    evil: (t, n, g) => { for (let k = 0; k < n; k++) { const s = t + k * 0.24; S.at(s, () => { const o1 = S.G(1, S.hit), m = S.G(1); o1.connect(S.G(0.6, S.hall)); for (const [f, q, v] of [[640, 4, 1.4], [1080, 5, 0.9], [2500, 5, 0.2]]) m.connect(S.F('bandpass', f, q, S.G(v, o1))); const a = S.G(0, m); S.env(a.gain, s, [[0, 0], [0.035, g], [0.12, g * 0.7], [0.19, 0]]); for (const x of [-15, 0, 12]) { const o = S.osc('sawtooth', 118 - k * 4, s, 0.2, a, x); S.env(o.frequency, s, [[0, 150 - k * 5], [0.19, 98 - k * 4]]); } T.puff(s, 0.04, g * 0.3, 900, 0.7, m); }); } }, // mwa-ha-ha
    giggle: (t, n, g, p = 0.2) => { for (let k = 0; k < n; k++) { const s = t + k * 0.145; S.at(s, () => { const o1 = S.pan(p, S.hit), m = S.G(1); for (const [f, q, v] of [[1050, 3, 1.3], [1900, 4, 0.8], [3600, 5, 0.3]]) m.connect(S.F('bandpass', f, q, S.G(v, o1))); const a = S.G(0, m), h = 430 + 70 * Math.sin(k * 1.7) - k * 8, o = S.osc('sawtooth', h, s, 0.12, a); S.env(a.gain, s, [[0, 0], [0.03, g * (0.75 + 0.25 * Math.cos(k * 2))], [0.08, g * 0.5], [0.115, 0]]); S.env(o.frequency, s, [[0, h * 1.18], [0.11, h * 0.86]]); T.puff(s, 0.03, g * 0.25, 1800, 0.7, m); }); } }, // a very small person laughs
    squeak: (t, g) => { T.chip(t, 86, 0.09, g, T.low(S.hit, 3400), 'triangle', 95); T.chip(t + 0.14, 95, 0.13, g, T.low(S.hit, 3400), 'triangle', 84); }, // rubber duck
    rattle: (t, n, g) => { for (let k = 0; k < n; k++) { T.puff(t + k * 0.105, 0.06, g * (k % 2 ? 0.7 : 1), 5200, 1, S.pan(k % 2 ? 0.25 : -0.25, S.hit)); } },
    heart: (t, g) => { for (const [x, k, f] of [[0, 1, 62], [0.2, 0.7, 72]]) S.at(t + x, () => { const a = S.G(0, S.hit); S.env(a.gain, t + x, [[0, 0], [0.012, g * k], [0.17, 0.001, 1]]); const o = S.osc('sine', f, t + x, 0.18, a); S.env(o.frequency, t + x, [[0, f * 1.7], [0.05, f, 1]]); S.osc('triangle', f * 2.02, t + x, 0.1, S.G(0.35, a)); }); },
    radio: (t, d, g) => { T.puff(t, d, g, 1900, 0.5, S.hit, [[0, 0], [0.01, g], [d - 0.03, g * 0.8], [d, 0]]); T.puff(t, 0.012, g * 2, 2600, 0.6, S.hit); T.puff(t + d, 0.014, g * 2, 2200, 0.6, S.hit); }, // the push-to-talk click
    kaching: (t, g) => { T.puff(t, 0.03, g * 1.6, 1700, 0.8, S.hit); T.knock(t + 0.05, g * 0.5); [96, 100.3].forEach(m => T.ding(t + 0.13, m, 1.1, g * 0.5, 0.2)); T.puff(t + 0.16, 0.2, g * 0.35, 700, 0.8, S.hit); T.knock(t + 0.33, g * 0.35); },
    coins: (t, n, g) => { for (let k = 0; k < n; k++) { const x = k * 0.075 + 0.03 * ((k * 7) % 3); [[101, 1], [106.4, 0.6]].forEach(([m, v]) => T.ding(t + x, m + ((k * 5) % 7) * 0.7, 0.3, g * v * (0.6 + 0.4 * ((k * 3) % 4) / 3), ((k % 5) - 2) * 0.25)); } },
    wah: (t, m, d, g, to, up = 1) => S.at(t, () => { const f = memo(to, 'wah', () => S.F('bandpass', 700, 3.5, S.G(2.4, to))); S.env(f.frequency, t, up ? [[0, 500], [d * 0.6, 2300], [d, 1200]] : [[0, 2300], [d, 500]]); m.forEach((n, i) => S.pluck(t + i * 0.006, n, d, g, f)); }), // funk guitar: one pedal, moved for every note
  };
  return T;
}

const steady = (b, v0, unit, tail, duck) => P => { const out = v0 + Math.ceil((P.dur + 0.1) / (unit * b)) * unit * b; return { b, v0, out, dur: out + tail(b), duck }; }; // the music comes back on a whole bar after the voice
const each = (from, to, beats, b, f) => { for (let t = from, i = 0; t < to - 0.02; t += beats * b, i++) f(t, i, (x, g) => { if (t + x * b < to - 0.02) g(t + x * b); }, Math.min(beats * b, to - t)); }; // bar by bar; nothing starts after the end
const clear = S => S.F('peaking', 3000, 0.8, S.vox, 2.5);

/* ---------- the stickers: plan() sets timing, play() writes the scene ---------- */
const SCENES = {
  metal: { // symphonic metal: organ and choir carry the voice, the band answers in the pause and at the end
    plan(P) {
      const b = 60 / 144, v0 = 5 * b, up = t => Math.ceil(t / b - 0.02) * b, parts = [], brks = [], n = P.dur < 38 ? 1 : Math.round(P.dur / 22), at = [];
      if (P.dur > 2.2) for (let k = 0; k < n; k++) { // one break for a short message, then about one every 22 seconds
        const want = n === 1 ? 0.55 : (k + 1) / (n + 1); let cut = 0, best = n === 1 ? 0.35 : 0.4 / n; for (let i = 1; i < P.segs.length; i++) { const far = Math.abs(P.segs[i][0] / P.dur - want); if (far < best) { best = far; cut = i; } } if (cut && !at.includes(cut)) at.push(cut); }
      let t = v0, s = 0; for (const c of at) { const e = P.segs[c - 1][1]; parts.push([t, s, e]); const k = up(t + e - s + 0.04); brks.push(k); t = k + 4 * b; s = P.segs[c][0]; } parts.push([t, s, P.dur]);
      const l = parts[parts.length - 1], drop = up(l[0] + l[2] - l[1] + 0.06), end = drop + 12 * b; return { b, v0, parts, brks, brk: brks.length === 1 ? brks[0] : null, keep: brks.map(k => [k - 0.6, k + 5 * b]), drop, end, dur: end + 3.6, duck: 0.3 };
    },
    play(S, P, L) {
      const { b, brks, drop, end } = L, A = S.amp(), kit = S.G(1, S.drive(1.3, S.hit)), low = S.F('highpass', 34, 0.7, S.F('peaking', 900, 0.8, S.drive(2.4, S.F('lowpass', 3800, 0.7, S.G(0.42, S.hit))), 5));
      const C = { cm: [36, [60, 63, 67, 72]], ab: [32, [60, 63, 68, 72]], eb: [39, [58, 63, 67, 70]], bb: [34, [58, 62, 65, 70]], fm: [41, [60, 65, 68, 72]], g: [31, [59, 62, 67, 71]] }, verse = ['cm', 'ab', 'eb', 'bb'];
      const loud = (x, g) => { S.hit.gain.setValueAtTime(S.hit.now || 1, x - 0.02); S.hit.gain.linearRampToValueAtTime(g, x); S.hit.now = g; }; for (const k of brks) { loud(k, 0.62); loud(k + 4 * b, 1); } loud(drop, 0.66);
      // signature: a bell, a rising organ run, one huge chord
      S.bell(0.02, 60, 2.6, 0.26); [60, 62, 63, 67].forEach((m, i) => S.organ(0.02 + i * b / 2, [m, m + 12], b / 2 + 0.05, 0.12, S.hit)); S.organ(2 * b, [36, 48, 60, 63, 67, 72, 79], 2.6 * b, 0.1, S.hit); S.choir(2 * b, [60, 67, 72, 75], 2.6 * b, 0.13, S.hit); S.boom(2 * b, 0.35);
      // under the voice: organ, choir and a glittering piano
      const bed = (from, to, strong) => { for (let t = from, i = 0; t < to - 0.05; t += 4 * b, i++) { const [r, ch] = C[verse[i % 4]], d = Math.min(4 * b, to - t); S.organ(t, [r, r + 12, ...ch.slice(0, 3)], d + 0.06, 0.05); S.choir(t, ch.slice(1), d + 0.12, strong ? 0.1 : 0.07); S.strings(t, [r + 12, ch[1]], d + 0.06, 0.03);
        for (let x = 0; x < 8; x++) if (x * b / 2 < d - 0.02) S.piano(t + x * b / 2, ch[[0, 1, 2, 3, 2, 3, 1, 2][x]] + 12, 0.9, 0.11);
        if (strong) for (let x = 0; x < 8; x++) if (x * b / 2 < d - 0.02) S.any('mk', 3, t + x * b / 2, x % 2 ? 0.1 : 0.17, S.duck); } };
      bed(L.v0, brks[0] || drop, false); brks.forEach((k, i) => bed(k + 4 * b, brks[i + 1] || drop, true));
      // the band: power chords with a gallop, twin lead guitars in harmony
      const band = (t, name, beats, mel) => { const [r] = C[name], h = b / 4, br = r > 34 ? r - 12 : r; S.chug(A, t, r, b * 0.95, false, 0.5, false); S.bassgtr(t, br, b * 0.95, 0.8, low); for (let x = 1; x < beats; x++) for (const g of [0, 2, 3]) { const at = t + x * b + g * h; S.chug(A, at, r, h * (g ? 0.95 : 1.9), true, 0.5, false); S.bassgtr(at, br, h * (g ? 0.95 : 1.9), 0.7, low); } S.strings(t, C[name][1].map(m => m + 12), beats * b, 0.032, S.hit, 4200); S.choir(t, C[name][1], beats * b, 0.085, S.hit); S.organ(t, [r, r + 12, ...C[name][1]], beats * b, 0.026, S.hit); };
      const drums = (t, beats) => { for (let x = 0; x < beats; x++) { for (const g of [0, 1, 2, 3]) S.any('mk', 3, t + (x + g / 4) * b, g % 2 ? 0.46 : 0.58, kit); if (x % 2) S.any('ms', 3, t + x * b, 0.72, kit, { rev: 0.35 }); S.any('mh', 3, t + x * b, 0.26, S.pan(0.4, kit)); } S.any('cr', 2, t, 0.45, kit); };
      const solos = [['cm', 'ab', [72, 75, 80, 79], [67, 72, 75, 75]], ['eb', 'bb', [79, 82, 77, 74], [75, 79, 74, 70]]]; // the breaks take turns
      brks.forEach((k, i) => { const [c1, c2, hi, lo] = solos[i % 2], line = q => q.map((m, j) => [k + [0, 1, 2, 3.5][j] * b, m, [1, 1, 1.5, 0.6][j] * b]); band(k, c1, 2); band(k + 2 * b, c2, 2); drums(k, 4); S.lead(line(hi), -0.3, 0.12); S.lead(line(lo), 0.3, 0.1); });
      ['cm', 'ab', 'eb', 'bb', 'fm', 'g'].forEach((n, i) => band(drop + i * 2 * b, n, 2)); drums(drop, 12); S.any('cr', 2, drop + 8 * b, 0.4, kit);
      const mel = [[0, 79, 75, 1.5], [1.5, 77, 74, 0.5], [2, 75, 72, 1], [3, 72, 68, 1], [4, 79, 75, 1.5], [5.5, 80, 77, 0.5], [6, 77, 74, 1], [7, 74, 70, 1], [8, 80, 77, 1], [9, 77, 72, 0.5], [9.5, 75, 72, 0.5], [10, 74, 71, 1], [11, 71, 67, 1], [12, 79, 75, 5]];
      S.lead(mel.map(([x, m, , d]) => [drop + x * b, m, d * b]), -0.35, 0.15); S.lead(mel.map(([x, , m, d]) => [drop + x * b, m, d * b]), 0.35, 0.12);
      S.chug(A, end, 36, 3, false, 0.55, false); S.bassgtr(end, 24, 1.9, 0.85, low); S.any('mk', 3, end, 0.7, kit); S.any('ms', 3, end, 0.75, kit, { rev: 0.6 }); S.any('cr', 2, end, 0.55, kit); S.organ(end, [36, 48, 60, 63, 67, 72, 79], 2.9, 0.05, S.hit); S.choir(end, [60, 67, 72, 75], 3, 0.11, S.hit); S.bell(end, 60, 3, 0.22);
      // the voice stays the person's own; only a thin edge of amp grit joins it after the band has entered
      const grit = S.F('highpass', 700, 0.7, S.drive(5, S.F('lowpass', 5200, 0.7, S.G(0.16, S.vox))));
      L.parts.forEach(([t, a, e], i) => { S.say(t, a, e, { rev: 0.12, gain: 1.45 }); if (i) S.say(t, a, e, { to: grit, noDuck: true }); });
      const far = S.F('highpass', 300, 0.7, S.G(0.5, S.voxHall)); S.say(drop + 0.02, ...P.tail, { to: far, noDuck: true }); // last words dissolve into the hall
    },
  },
  trailer: {
    plan(P) {
      const most = Math.max(4, Math.round(P.dur / 11)), even = P.dur > 38 ? 0.08 : 0; let g = P.segs.map(s => [...s]); while (g.length > most) { let k = 1, m = Infinity; for (let i = 1; i < g.length; i++) { const x = g[i][0] - g[i - 1][1] + even * (g[i][1] - g[i - 1][0]); if (x < m) { m = x; k = i; } } g[k - 1][1] = g[k][1]; g.splice(k, 1); }
      let t = 2.05; const lines = g.map(s => { const x = [t, s[0], s[1]]; t += (s[1] - s[0]) / 0.95 + 1.15; return x; });
      const last = t - 1.15; return { lines, last, dur: last + 6.6, duck: 0.42 };
    },
    play(S, P, L) {
      const dr = S.G(0, S.F('lowpass', 210, 1, S.duck)); S.env(dr.gain, 0, [[0, 0], [1, 0.3], [L.last, 0.42], [L.last + 0.35, 0]]); for (const [m, d] of [[26, 0], [33, 5], [38, -7]]) S.osc('sawtooth', hz(m), 0, L.last + 0.5, dr, d);
      for (let t = 1.85, i = 0; t < L.last - 0.2; t += 0.25, i++) S.tick(t, i % 4 === 3 ? 41 : 38, 0.11, 0.06 + 0.1 * t / L.last, S.duck, 500 + 900 * t / L.last); // ticking low strings
      L.lines.forEach(([t, a, b], i) => { S.say(t, a, b, { rate: 0.95, rev: 0.3, to: S.F('lowshelf', 190, 0.7, S.vox, 4) }); if (i < L.lines.length - 1) { S.boom(t + (b - a) / 0.95 + 0.18, 0.85); } });
      S.riser(Math.max(0, L.last - 1.4), 1.75, 0.3);
      const T = L.last + 0.75; // the dramatic pause sits right before this
      const braam = (t, m, d, g) => { const a = S.G(0, S.hit), f = S.F('lowpass', 300, 2, S.drive(2.2, a)), i = S.G(0.24, f); S.env(a.gain, t, [[0, 0], [0.03, g], [d * 0.6, g * 0.6], [d, 0.001, 1]]); S.env(f.frequency, t, [[0, 250], [0.12, 3600], [d, 320]]); a.connect(S.G(0.35, S.hall)); for (const n of [m, m + 7, m + 12, m + 24]) for (const x of [-14, 0, 13]) S.osc('sawtooth', hz(n), t, d, i, x); };
      // signature: two brass slams, the second one lower
      S.boom(0.03, 0.8); S.taiko(0.03, 0.9); braam(0.03, 38, 0.75, 0.3); S.boom(0.68, 1); S.taiko(0.68, 1); braam(0.68, 31, 1.5, 0.36);
      [1.05, 0.7, 0.35].forEach((x, i) => S.taiko(T - x - 0.55, 0.35 + i * 0.2)); S.taiko(T, 1); S.taiko(T + 1.75, 1); S.boom(T, 0.9); braam(T, 26, 1.7, 0.42); S.boom(T + 1.75, 1); braam(T + 1.75, 25, 3.6, 0.46); S.crash(T + 1.75, 0.12, 3);
    },
  },
  news: {
    plan: P => { const v0 = 2.75, e = v0 + P.dur, out = Math.ceil((e + 0.12) / 0.5) * 0.5; return { v0, out, dur: out + 3.4, duck: 0.32 }; },
    play(S, P, L) {
      const q = 0.125, Dm = [50, 57, 62, 65];
      const sting = t => { for (const [x, n, d] of [[0, Dm, 0.2], [0.375, Dm, 0.12], [0.5, [50, 58, 62, 67], 0.3], [1, [48, 55, 64, 67], 0.2], [1.375, [48, 55, 64, 67], 0.12], [1.5, [50, 57, 66, 69], 0.85]]) S.brass(t + x, n, d, 0.05, S.hit, 4200); for (const x of [0, 0.5, 1, 1.25, 1.5]) { S.timp(t + x, x === 1 || x === 1.25 ? 36 : 38, 0.62); if (x === 1.5) S.boom(t + x, 0.35); } S.crash(t + 1.5, 0.13, 1.8); };
      sting(0.05);
      for (let t = 0.05, i = 0; t < L.out; t += q, i++) { S.tick(t, [62, 69][i % 2], 0.08, i % 4 ? 0.07 : 0.12, S.duck, 2600); if (i % 2 === 0) S.hat(t, 0.08, 0.03); if (t > 2 && i % 8 === 0) S.kick(t, 0.45); }
      for (let t = 2.05, i = 0; t < L.out; t += 2, i++) S.brass(t, [[38, 45], [36, 43], [34, 41], [33, 40]][i % 4], Math.min(1.95, L.out - t), 0.08, S.duck, 700);
      for (let i = 0; i < 3; i++) S.bell(2.12 + i * 0.16, 93, 0.12, 0.1);
      S.say(L.v0, 0, P.dur, { to: S.F('highpass', 170, 0.7, S.F('peaking', 3000, 0.9, S.vox, 4)) });
      sting(L.out);
    },
  },
  violin: {
    plan: P => { const dur = 2.5 + P.dur + 5, joins = []; for (let t = 2.45 + 9.6; t < dur - 9; t += 9.6) joins.push(t); return { v0: 2.5, joins, out: dur - 5, dur, duck: 0.19 }; },
    play(S, P, L) {
      const c = 2.4, chords = [[45, 52, 57, 60], [41, 48, 57, 60], [48, 55, 60, 64], [40, 52, 56, 59]], mel = [[[0, 76, 1.5], [1.5, 74, 0.45], [1.95, 72, 0.45]], [[0, 72, 1.2], [1.2, 69, 1.2]], [[0, 79, 1.4], [1.4, 76, 1]], [[0, 75, 0.8], [0.8, 76, 0.8], [1.6, 71, 0.8]]], end = L.dur - 2.6, seq = [];
      for (let t = 2.45, i = 0; t < end; t += c, i++) { chords[i % 4].forEach((m, k) => { S.piano(t + k * 0.3, m, 2.6, 0.13); if (k) S.piano(t + 1.2 + k * 0.3, m, 2, 0.08); }); for (const [x, m, d] of mel[i % 4]) if (t + x + d < end) seq.push([t + x, m, d]); }
      for (let t = 2.45, i = 0; t < end; t += c, i++) S.cello(t, [45, 41, 48, 40][i % 4], c + 0.25);
      seq.unshift([0.03, 69, 0.42], [0.45, 81, 0.75], [1.2, 80, 0.3], [1.5, 76, 0.55], [2.05, 72, 0.4]); // signature: a lonely sob
      const l = seq[seq.length - 1], e = l[0] + l[2]; S.cello(e, 45, L.dur - e - 0.5); seq.push([e, 69, L.dur - e - 0.9]); { const lines = [[]]; for (const n of seq) { if (L.joins.some(j => Math.abs(j - n[0]) < 0.01)) lines.push([]); lines[lines.length - 1].push(n); } lines.forEach(q => S.violin(q, 0.13)); } [45, 52, 57, 60].forEach((m, k) => S.piano(e + k * 0.12, m, 2.4, 0.14));
      const r = S.G(0, S.F('highpass', 900, 0.5, S.F('lowpass', 7000, 0.5, S.duck))); S.env(r.gain, 0, [[0, 0], [1, 0.022], [L.dur - 1.2, 0.022], [L.dur, 0]]); S.noise(0, L.dur, r);
      S.say(L.v0, 0, P.dur, { rev: 0.12 });
    },
  },
  hold: {
    plan: P => { const v0 = 2.9, cut = v0 + P.dur + 2.6; return { v0, cut, dur: cut + 2.1, duck: 0.08 }; },
    play(S, P, L) {
      const line = S.F('highpass', 320, 0.8, S.F('lowpass', 3300, 0.9, S.drive(1.7, S.duck))), b = 0.5; // music down a phone line
      S.bell(0.05, 88, 1, 0.22); S.bell(0.42, 84, 1.3, 0.22);
      const ch = [[48, 64, 67, 71, 74], [45, 64, 67, 72, 76], [50, 65, 69, 72, 76], [43, 65, 69, 71, 76]], tune = [[[0, 79], [0.75, 76], [1.5, 79], [2.5, 83], [3, 81]], [[0, 79], [1, 76], [2, 72], [3, 74]], [[0, 77], [0.75, 74], [1.5, 77], [2.5, 81], [3, 79]], [[0, 77], [1, 74], [2, 71], [3, 74]]];
      const until = (t, d) => Math.min(d, L.cut - t);
      for (let t = 0.9, i = 0; t < L.cut; t += 4 * b, i++) {
        const c = ch[i % 4], put = (x, f) => { const at = t + x * b; if (at < L.cut - 0.08) f(at); };
        for (const x of [0, 1.5, 3]) put(x, at => S.nylon(at, c.slice(1), until(at, 0.62), 0.3, line));
        for (const [x, m] of [[0, c[0]], [1.5, c[0]], [2, c[0] + 7], [3.5, c[0] + 7]]) put(x, at => S.bass(at, m + 12, until(at, 0.4), 0.16, line));
        for (const [x, m] of tune[i % 4]) put(x, at => S.at(at, () => { const d = until(at, 0.7), a = S.G(0, line); S.env(a.gain, at, [[0, 0], [0.03, 0.15], [d * 0.7, 0.11], [d, 0]]); const o = S.osc('sine', hz(m), at, d, a); S.osc('sine', hz(m) * 2, at, d, S.G(0.16, a)); S.noise(at, d, S.F('bandpass', hz(m) * 2, 3, S.G(0.05, a))); S.osc('sine', 5.5, at, d, S.G(6, o.detune)); }));
        for (let x = 0; x < 4; x += 0.5) put(x, at => S.hat(at, x % 1 ? 0.1 : 0.05, 0.05, line)); for (const x of [0, 1.5, 3]) put(x, at => S.bell(at, 98, 0.05, 0.05, line));
      }
      S.say(L.v0, 0, P.dur);
      for (let i = 0; i < 3; i++) { const t = L.cut + 0.18 + i * 0.6, a = S.G(0, S.hit); S.env(a.gain, t, [[0, 0], [0.01, 0.13], [0.33, 0.13], [0.35, 0]]); S.osc('sine', 480, t, 0.4, a); S.osc('sine', 620, t, 0.4, a); } // ...and the line goes dead
    },
  },
  hiphop: {
    plan(P) {
      const b = 60 / 90, bar = 4 * b, lines = [], fills = [], most = Math.max(10, Math.round(P.dur / 7)), every = Math.max(2, Math.ceil(P.segs.length / most)), up = (t, g) => Math.ceil(t / g - 0.02) * g; let t = bar;
      P.segs.forEach(([a, e], i) => {
        lines.push([t, a, e]); const done = t + e - a, next = P.segs[i + 1]; if (!next) { t = done; return; }
        if (i % every === 0 && fills.length < most) { const f = up(done, b / 4); fills.push([f, [Math.max(a, e - 0.42), e]]); t = up(f + b, b / 2); } // the DJ answers this line
        else t = up(Math.max(done + 0.02, done + next[0] - e - b / 4), b / 2);
      });
      const out = up(t + b, bar), end = out + bar, stop = end + b * 1.25; return { b, bar, lines, fills, said: t, out, end, stop, dur: stop + 1.15, duck: 0.36 };
    },
    play(S, P, L) {
      const { b, bar, out, end } = L, V = P.v, H = P.hook, T = P.tail, brk = out - b;
      const keys = S.F('lowpass', 2600, 0.7, S.duck), dull = S.F('lowpass', 620, 0.9, S.duck), band = S.G(1, S.hit), kit = S.G(1, S.drive(1.5, S.G(0.6, band))), bass = S.F('peaking', 750, 0.8, S.F('lowpass', 2600, 0.7, S.drive(1.8, S.G(0.36, band))), 5);
      const dip = (a, z) => { band.gain.setValueAtTime(1, a - 0.03); band.gain.linearRampToValueAtTime(0.62, a + 0.03); band.gain.setValueAtTime(0.62, z - 0.03); band.gain.linearRampToValueAtTime(1, z + 0.03); }; dip(bar, L.said); // the band leans back while you talk
      const ch = [[57, 60, 64, 67], [53, 57, 60, 64], [50, 57, 60, 65], [52, 56, 59, 62]], bs = [33, 29, 26, 28], swing = b * 0.055;
      for (let t = 0, i = 0; t < end - 0.01; t += bar, i++) {
        const k = i % 4, intro = i === 0, live = x => t + x * b < brk - 0.01 || t + x * b >= out - 0.01, on = (x, f) => { if (live(x)) f(t + x * b); };
        for (const [x, d] of [[0, 2.3], [2.5, 1.4]]) on(x, at => ch[k].forEach(m => S.epiano(at, m, d * b, intro ? 0.3 : 0.19, intro ? dull : keys)));
        for (let x = 0; x < 4; x += 0.5) on(x, at => S.any('hh', 3, at + (x % 1 ? swing : 0), (x % 1 ? 0.2 : 0.32) * (intro ? 0.6 : 1), S.pan(0.3, kit)));
        if (intro) { for (const [x, g] of [[3.25, 0.3], [3.5, 0.45], [3.75, 0.65]]) S.any('hs', 3, t + x * b, g, kit); continue; } // the beat waits, then drops
        for (const [x, g] of i % 2 ? [[0, 0.95], [1.75, 0.5], [2.5, 0.85]] : [[0, 0.95], [0.75, 0.6], [2.5, 0.85], [3.75, 0.45]]) on(x, at => S.any('hk', 3, at, g, kit));
        for (const x of [1, 3]) on(x, at => { S.any('hs', 3, at + 0.007, 0.72, kit, { rev: 0.18 }); S.clap(at, 0.16); });
        for (const x of [1.75, 2.25]) on(x, at => S.any('hs', 3, at + swing, 0.09, kit)); if (i % 2 === 0) on(3.5, at => S.smp('ho1', at + swing, 0.26, S.pan(0.3, kit), { dur: 0.3 }));
        for (const [x, d, m] of [[0, 0.7, 0], [0.75, 0.9, 0], [2.5, 0.8, 0], [3.5, 0.45, i % 2 ? 7 : -1]]) on(x, at => S.bassgtr(at, bs[k] + m, d * b, 0.75, bass));
      }
      S.crackle(L.dur, 0.35); S.any('cr', 2, bar, 0.16, kit); S.any('cr', 2, out, 0.22, kit);
      const word = (t, w, len, g = 1) => S.say(t, w[0], w[0] + Math.min(w[1] - w[0], len), { gain: g, rev: 0.1 });
      // intro: the first word goes on the turntable
      { const a = S.G(0, S.F('lowpass', 420, 0.8, S.hit)); S.env(a.gain, 0.02, [[0, 0], [0.004, 0.9], [0.09, 0.001, 1]]); S.noise(0.02, 0.1, a); [57, 60, 64, 67, 72].forEach((m, i) => { const g = S.G(0, S.pan(i / 2.5 - 0.8, S.F('lowpass', 2400, 0.7, S.hit))); S.env(g.gain, 0.12, [[0, 0], [0.02, 0.085], [0.7, 0.05], [0.95, 0]]); const o = S.osc('triangle', hz(m), 0.12, 0.97, g); S.env(o.detune, 0.12, [[0, -1500], [0.42, 0]]); }); } // signature: needle drop, a chord spinning up to speed
      word(1.5 * b, H, 0.15, 0.85); word(1.75 * b, H, 0.15, 0.85); S.cut(DJ.baby(V, H, b, 2), 2 * b, 1.15); S.cut(DJ.chirp(V, H, b * 0.5, 2), 3 * b, 1.2); S.cut(DJ.transform(V, H, b * 0.5, 4), 3.5 * b, 1.1);
      // verse, with a scratch answering the lines
      for (const [t, a, e] of L.lines) S.say(t, a, e, { rev: 0.05 });
      L.fills.forEach(([t, w], i) => { if (i % 2) { S.cut(DJ.scribble(V, w, b * 0.5, 7), t, 1.15); S.cut(DJ.baby(V, w, b * 0.5, 1), t + b * 0.5, 1.15); } else { S.cut(DJ.transform(V, w, b * 0.5, 4), t, 1.1); S.cut(DJ.chirp(V, w, b * 0.5, 2), t + b * 0.5, 1.2); } });
      for (let t = Math.ceil(L.said / (b / 2)) * (b / 2), g = 0.4; t < brk - b * 0.4; t += b / 2, g *= 0.6) word(t, T, b * 0.42, g); // echo until the break
      // break: the band stops, the record spins back, then everything lands again
      S.silence(brk, out); const l = L.lines[L.lines.length - 1]; S.cut(DJ.rewind(V, [Math.max(l[1], l[2] - 1.5), l[2]], b * 0.94), brk, 1.15, 0.2);
      word(out, T, 1.4 * b); word(out + 1.5 * b, T, 0.15, 0.85); word(out + 1.75 * b, T, 0.15, 0.85); S.cut(DJ.baby(V, H, b, 2), out + 2 * b, 1.15); S.cut(DJ.transform(V, H, b, 6), out + 3 * b, 1.1);
      S.any('hk', 3, end, 1, kit); S.any('hs', 3, end, 0.4, kit); S.bassgtr(end, 33, 1.7, 0.8, bass); S.any('cr', 2, end, 0.24, kit); ch[0].forEach(m => S.epiano(end, m, 2.2, 0.2, keys)); word(end, H, b * 1.8);
    },
    post(L, d) { tapeStop(d, L.stop, 1); },
  },
  casefilm: { // the music behind an award case video: friendly pulse that keeps growing and never fights the voice
    plan(P) { const b = 60 / 110, v0 = 4 * b, out = Math.ceil((v0 + P.dur + 0.12) / (2 * b)) * 2 * b; return { b, v0, out, dur: out + 4 * b + 2.4, duck: 0.4 }; },
    play(S, P, L) {
      const { b, v0, out } = L, end = out + 4 * b, ch = [[32, [56, 60, 63, 68]], [27, [55, 58, 63, 67]], [29, [56, 60, 65, 68]], [25, [56, 61, 65, 68]]], soft = S.G(1, S.duck), bass = S.F('peaking', 600, 0.8, S.F('lowpass', 1800, 0.7, S.G(0.42, S.duck)), 4);
      // signature: four bright mallet notes and a finger snap
      const logo = (t, to) => { [[0, 75], [0.5, 80], [1, 82], [1.5, 87]].forEach(([x, m], i) => S.mallet(t + x * b, m, 0.6, to, i / 3 - 0.5)); S.snap(t + 2.5 * b, 0.6, to); S.snap(t + 3 * b, 0.75, to); };
      logo(0.02, S.hit); S.strings(0.02, [56, 63, 68, 72], 4 * b, 0.022, S.hit);
      const bar = 4 * b, bars = Math.ceil((out - v0) / bar);
      for (let i = 0; i <= bars; i++) for (let x = 0; x < 8; x++) {
        const at = v0 + i * bar + x * b / 2; if (at > out - 0.02) break; const [r, c] = ch[i % 4], lift = Math.floor(i / 4) % 2, big = i >= 2;
        S.pluck(at, c[[0, 2, 1, 2, 3, 2, 1, 2][x]] + (lift ? 12 : 0), 0.22, x % 4 ? 0.3 : 0.42, soft, x % 2 ? 0.45 : -0.45);
        if (x === 0 || x === 4) c.forEach(m => S.piano(at, m, x ? 1 : 1.4, x ? 0.06 : 0.09, soft));
        if (i >= 1) { if (x % 2 === 0) S.any('hk', 3, at, 0.3, soft); if (x === 0 || x === 3 || x === 6) S.bassgtr(at, r, b * (x ? 0.8 : 1.3), 0.7, bass); }
        if (big) { if (x === 2 || x === 6) { S.snap(at, 0.3, soft, 0.2); S.clap(at, 0.1, soft); } S.any('hh', 3, at + (x % 2 ? 0.012 : 0), x % 2 ? 0.2 : 0.12, S.pan(-0.3, soft)); }
        if (i >= 3 && x === 0) S.strings(at, [c[1] + 12, c[3]], Math.min(bar, out - at), 0.03, soft);
        if (i % 4 === 3 && x > 4) S.mallet(at, [0, 0, 0, 0, 0, 80, 77, 75][x], 0.2, soft, 0.3);
      }
      S.say(v0, 0, P.dur, { rev: 0.03 });
      // the idea lands: the signature returns over the full band, then one clean last chord
      logo(out, S.hit); for (const [x, k] of [[0, 3], [2, 1]]) { const [r, c] = ch[k]; S.bassgtr(out + x * b, r, 1.9 * b, 0.6, bass); S.strings(out + x * b, [...c, c[1] + 12], 2 * b, 0.028, S.hit, 3800); c.forEach(m => S.piano(out + x * b, m, 1.6, 0.13, S.hit)); }
      for (let x = 0; x < 4; x++) S.any('hk', 3, out + x * b, 0.42, S.hit); for (const x of [1, 3]) S.any('hs', 3, out + x * b, 0.3, S.hit, { rev: 0.2 }); S.any('cr', 2, out, 0.13, S.hit);
      [44, 56, 60, 63, 68, 72].forEach(m => S.piano(end, m, 2.3, 0.15, S.hit)); S.bassgtr(end, 32, 1.8, 0.7, bass); S.mallet(end, 92, 0.32, S.hit); S.strings(end, [56, 63, 72, 80], 2.2, 0.026, S.hit); S.any('hk', 3, end, 0.4, S.hit);
    },
  },
  romantic: { // chill-out by the fireplace
    plan(P) { const b = 60 / 75, v0 = 3 * b, out = v0 + Math.ceil((P.dur + 0.15) / (2 * b)) * 2 * b; return { b, v0, out, dur: out + 4 * b + 4.2, duck: 0.4 }; },
    play(S, P, L) {
      const { b, v0, out, dur } = L, end = out + 4 * b, ch = [[25, [56, 60, 63, 65]], [29, [56, 60, 63, 67]], [32, [55, 60, 63, 67]], [27, [55, 58, 61, 65]]]; // Dbmaj9, Fm9, Abmaj7, Eb9
      const wet = S.echo(b * 0.75, 0.38, S.G(0.3, S.duck)), warm = S.F('lowpass', 2100, 0.6, S.duck), gtr = S.G(1, S.duck), solo = S.G(1, S.hit), bass = S.F('peaking', 520, 0.8, S.F('lowpass', 1300, 0.7, S.G(0.4, S.duck)), 5), brush = S.F('lowpass', 6500, 0.6, S.duck); warm.connect(wet); gtr.connect(wet); solo.connect(S.G(0.45, S.hall)); gtr.connect(S.G(0.25, S.hallUnder));
      // signature: a match is struck, the fire catches, three soft guitar notes
      S.match(0.03); S.fire(dur, 1); [[0.85, 68], [1.2, 72], [1.55, 75]].forEach(([t, m]) => S.nylon(t, [m], 1.5, 0.5, solo)); S.nylon(1.55, [49, 56], 1.6, 0.32, solo); S.strings(0.9, [61, 65, 68, 72], 1.7, 0.02, S.hit, 1500);
      const bars = Math.ceil((out - v0) / (4 * b));
      for (let i = 0; i <= bars; i++) { const t = v0 + i * 4 * b, [r, c] = ch[i % 4], on = (x, f) => { const at = t + x * b; if (at < out - 0.02) f(at); };
        if (t < out - 0.02) S.strings(t, [c[0], c[2], c[3] + 12], Math.min(4 * b, out - t) + 0.3, 0.02, S.duck, 1400);
        on(0, at => c.forEach((m, k) => S.epiano(at + k * 0.025, m, 2.6 * b, 0.13, warm))); on(2.5, at => c.slice(1).forEach(m => S.epiano(at, m, 1.4 * b, 0.08, warm)));
        [[0.5, 1], [1, 2], [1.5, 3], [2.25, 2], [3, 1], [3.5, 3]].forEach(([x, k]) => on(x, at => S.nylon(at, [c[k] + 12], 1.1, 0.2, gtr)));
        for (const [x, d] of [[0, 1.6], [1.75, 0.6], [2.5, 1.3]]) on(x, at => S.bassgtr(at, r, d * b, 0.7, bass));
        if (i) { on(0, at => S.any('hk', 3, at, 0.34, S.duck)); on(2.5, at => S.any('hk', 3, at, 0.24, S.duck)); on(2, at => S.any('hs', 3, at, 0.13, brush, { rev: 0.3 })); for (let x = 0; x < 4; x += 0.5) on(x + (x % 1 ? 0.06 : 0), at => S.any('hh', 3, at, x % 1 ? 0.13 : 0.08, S.pan(0.3, brush))); }
      }
      // the guitar answers in the pauses
      const lick = [80, 77, 75, 72]; let k = 0; for (let i = 1; i < P.segs.length; i++) { const from = P.segs[i - 1][1], gap = P.segs[i][0] - from; if (gap > 0.42) { const n = Math.min(4, Math.floor(gap / 0.17)); for (let j = 0; j < n; j++) S.nylon(v0 + from + 0.03 + j * 0.16, [lick[(j + k) % 4]], 0.7, 0.36, solo); k++; } }
      S.say(v0, 0, P.dur, { rev: 0.07, to: S.F('lowshelf', 200, 0.7, S.vox, 2) });
      // ending: a short guitar melody, one last chord, and only the fire remains
      [[0, 80], [0.75, 79], [1.25, 75], [2, 77], [2.75, 72], [3.25, 75]].forEach(([x, m]) => S.nylon(out + x * b, [m], 1.4, 0.46, solo)); for (const [x, j] of [[0, 1], [2, 3]]) { const [r, c] = ch[j]; S.strings(out + x * b, [c[0], c[2], c[3] + 12], 2 * b + 0.2, 0.024, S.hit, 1700); c.forEach((m, i) => S.epiano(out + x * b + i * 0.025, m, 2 * b, 0.13, warm)); S.bassgtr(out + x * b, r, 1.8 * b, 0.75, bass); S.any('hk', 3, out + x * b, 0.3, S.hit); }
      [49, 56, 60, 63, 68, 72].forEach((m, i) => S.nylon(end + i * 0.075, [m], 2.6, 0.36, solo)); ch[0][1].forEach(m => S.epiano(end, m, 2.8, 0.12, warm)); S.bassgtr(end, 25, 1.9, 0.8, bass); S.strings(end, [56, 60, 65, 75], 2.6, 0.02, S.hit, 1500);
    },
  },
  party: { // happy disco
    plan(P) { const b = 0.5, v0 = 4 * b, out = v0 + Math.ceil((P.dur + 0.1) / (4 * b)) * 4 * b; return { b, v0, out, dur: out + 8 * b + 2.6, duck: 0.36 }; },
    play(S, P, L) {
      const { b, v0, out, dur } = L, end = out + 8 * b, ch = [[29, [56, 60, 63, 65]], [25, [56, 60, 61, 65]], [32, [56, 60, 63, 68]], [27, [55, 58, 63, 67]]]; // Fm7, Db, Ab, Eb
      // signature: strings swoop up into a party horn, then a drum fill
      const sw = S.G(0, S.F('lowpass', 5200, 0.5, S.hit)); S.env(sw.gain, 0.02, [[0, 0], [0.5, 0.1], [0.72, 0.13], [0.82, 0]]); sw.connect(S.G(0.4, S.hall)); for (const [m, x] of [[56, -9], [56, 8], [63, -5], [68, 6]]) { const o = S.osc('sawtooth', hz(m), 0.02, 0.85, sw, x); S.env(o.frequency, 0.02, [[0, hz(m)], [0.72, hz(m + 24), 1]]); }
      S.horn(0.8, 0.72, 0.26); S.any('hk', 3, 0.8, 0.7, S.hit); S.any('cr', 2, 0.8, 0.22, S.hit); [1.5, 1.625, 1.75, 1.875].forEach((t, i) => S.any('hs', 3, t, 0.3 + i * 0.09, S.hit));
      const groove = (from, to, bus, g, full) => { const bass = S.F('peaking', 700, 0.8, S.F('lowpass', 2600, 0.7, S.drive(1.6, S.G(0.34 * g, bus))), 5), keys = S.G(g, bus);
        for (let i = 0, t = from; t < to - 0.02; t += b, i++) { const [r, c] = ch[Math.floor(i / 4) % 4], q = i % 4;
          S.any('hk', 3, t, 0.62 * g, bus); if (q % 2) { S.any('hs', 3, t, 0.3 * g, bus); S.clap(t, 0.26 * g, bus); } S.smp('ho1', t + b / 2, 0.22 * g, S.pan(0.3, bus), { dur: 0.2 }); for (const x of [0, 0.25, 0.75]) S.any('hh', 3, t + x * b, 0.13 * g, S.pan(0.3, bus));
          S.bassgtr(t, r, b * 0.45, 0.8, bass); S.bassgtr(t + b / 2, r + 12, b * 0.4, 0.6, bass); c.forEach(m => S.piano(t + b / 2, m, 0.32, 0.17, keys)); if (q === 3) c.forEach(m => S.piano(t + b * 0.75, m, 0.25, 0.12, keys));
          if (q === 0) S.strings(t, full ? [c[1] + 12, c[3] + 12] : [c[3] + 12], 4 * b, 0.022 * g, bus, 3600); } };
      groove(v0, out, S.duck, 0.85, false);
      const stab = (t, g = 1) => { S.strings(t, [68, 72, 75, 80], 0.2, 0.05 * g, S.hit, 5200); S.brass(t, [56, 63, 68], 0.18, 0.05 * g, S.hit, 4200); }; // "woo!" in the pauses
      let last = -9; for (let i = 1; i < P.segs.length; i++) { const from = v0 + P.segs[i - 1][1], to = v0 + P.segs[i][0], at = Math.ceil(from / (b / 2)) * (b / 2); if (to - at > 0.2 && at - last > 1.5) { stab(at, 0.8); last = at; } }
      S.say(v0, 0, P.dur, { rev: 0.04, to: S.F('peaking', 3000, 0.8, S.vox, 2) });
      // finale: the whole dance floor
      groove(out, end, S.hit, 0.9, true); S.any('cr', 2, out, 0.26, S.hit); stab(out, 1.2); S.cheer(out + 0.2, dur - out - 0.5, 1.1);
      const mel = [[0, 80], [0.75, 80], [1.5, 82], [2, 84], [3, 80], [3.5, 77], [4, 80], [4.75, 80], [5.5, 82], [6, 87], [7, 84], [7.5, 82]]; mel.forEach(([x, m], i) => { const d = ((mel[i + 1] || [8])[0] - x) * b * 0.92; S.strings(out + x * b, [m, m - 12], d, 0.045, S.hit, 5200); });
      stab(end, 1.5); [44, 56, 60, 63, 68, 80].forEach(m => S.piano(end, m, 1.6, 0.17, S.hit)); S.any('hk', 3, end, 0.8, S.hit); S.any('hs', 3, end, 0.5, S.hit, { rev: 0.4 }); S.any('cr', 2, end, 0.32, S.hit); S.horn(end + 0.35, 0.8, 0.16);
    },
  },
  royal: { // the king is coming: trumpets announce the speaker, then a medieval court plays under the voice
    plan(P) { const e = 0.238, bar = 6 * e, v0 = 2 * bar, out = v0 + Math.ceil((P.dur + 0.1) / bar) * bar; return { e, bar, v0, out, dur: out + 8 * e + 3.6, duck: 0.38 }; },
    play(S, P, L) {
      const { e, bar, v0, out } = L, b = 2 * e, trumpet = trumpeter(S);
      const drum = (t, g) => S.any('ms', 3, t, g, S.hit, { rate: 0.74, rev: 0.3 });
      const fanfare = (t, big) => { // pam, pa-pa-pa pam, pa-pam!
        const hold = big ? 3.4 : 1.75; [[0, 69, 62, 0.85], [1, 69, 62, 0.28], [1.33, 69, 62, 0.28], [1.67, 69, 62, 0.28], [2, 74, 66, 0.6], [2.67, 69, 66, 0.28], [3, 78, 69, 0.9], [4, 81, 74, hold]].forEach(([x, hi, lo, d]) => { trumpet(t + x * b, hi, d * b, 0.24, -0.35); trumpet(t + x * b + 0.008, lo, d * b, 0.19, 0.35); if (x >= 3) trumpet(t + x * b + 0.012, x > 3 ? 78 : 66, d * b, 0.13, 0); });
        for (const x of [0, 1, 1.33, 1.67, 2, 2.67]) drum(t + x * b, x % 1 ? 0.2 : 0.32); for (let k = 0; k < 8; k++) drum(t + (3 + k / 8) * b, 0.09 + k * 0.03); drum(t + 4 * b, 0.42); // rope drum with a roll
        for (const x of [0, 2, 3, 4]) S.timp(t + x * b, x === 3 ? 45 : 38, x === 4 ? 0.55 : 0.32); S.brass(t + 4 * b, [38, 50, 57], hold * b, 0.045, S.hit, 1800); S.crash(t + 4 * b, big ? 0.16 : 0.09, 2);
      };
      fanfare(0.03, false);
      // the court: a drone, a lute, a recorder, a small drum and a jingle, in an old dance rhythm of six
      const D = [38, [62, 66, 69, 74]], C = [36, [60, 64, 67, 72]], Gm = [43, [59, 62, 67, 71]], form = [D, D, C, D, D, Gm, C, D];
      const tune = [[[0, 81, 2], [2, 79, 1], [3, 78, 2], [5, 76, 1]], [[0, 74, 2], [2, 76, 1], [3, 78, 3]], [[0, 79, 2], [2, 76, 1], [3, 72, 2], [5, 76, 1]], [[0, 74, 5]], [[0, 78, 2], [2, 79, 1], [3, 81, 2], [5, 78, 1]], [[0, 79, 2], [2, 78, 1], [3, 74, 3]], [[0, 76, 1], [1, 74, 1], [2, 72, 1], [3, 76, 2], [5, 72, 1]], [[0, 74, 5]]];
      const recorder = (t, m, d) => S.at(t, () => { const a = S.G(0, S.pan(0.3, S.duck)); S.env(a.gain, t, [[0, 0], [0.035, 0.085], [d * 0.8, 0.07], [d, 0]]); a.connect(S.G(0.4, S.hallUnder)); const o = S.osc('sine', hz(m), t, d, a); S.env(o.detune, t, [[0, -30], [0.05, 0]]); S.osc('sine', hz(m) * 3, t, d, S.G(0.09, a)); S.osc('sine', hz(m) * 2, t, d, S.G(0.1, a)); S.osc('sine', 5, t, d, S.G(7, o.detune)); S.noise(t, d, S.F('bandpass', hz(m) * 2, 2, S.G(0.08, a))); });
      const lute = S.G(1, S.duck); lute.connect(S.G(0.2, S.hallUnder));
      for (let t = v0, i = 0; t < out - 0.05; t += bar, i++) {
        const [r, c] = form[i % 8]; S.cello(t, r, bar + 0.35, 0.045); S.cello(t, 45, bar + 0.35, 0.035); S.organ(t, [50, 57], bar + 0.05, 0.016);
        S.pluck(t, r + 12, 1.1, 0.5, lute, -0.1); [0, 2, 3, 1, 2, 3].forEach((k, x) => S.pluck(t + x * e, c[k], 0.55, x % 3 ? 0.3 : 0.42, lute, -0.35));
        for (const [x, m, d] of tune[i % 8]) recorder(t + x * e, m, d * e * 0.94);
        S.taiko(t, 0.2, S.duck); S.taiko(t + 3 * e, 0.12, S.duck); S.taiko(t + 5 * e, 0.08, S.duck); for (const x of [0, 2, 3, 5]) S.any('hh', 3, t + x * e, x % 3 ? 0.1 : 0.17, S.pan(0.45, S.duck), { rate: 1.25 });
      }
      let last = -9; for (let i = 1; i < P.segs.length; i++) { const a = v0 + P.segs[i - 1][1], z = v0 + P.segs[i][0], at = v0 + Math.ceil((a + 0.05 - v0) / e) * e; if (z - at > 3 * e && at - last > 6) { trumpet(at, 69, e * 0.85, 0.08, -0.35); trumpet(at + e, 74, e * 1.7, 0.09, -0.35); trumpet(at + e, 66, e * 1.7, 0.07, 0.35); last = at; } } // a short salute in a long pause
      S.say(v0, 0, P.dur, { rev: 0.13, to: S.F('peaking', 2800, 0.8, S.vox, 2) }); // speaking in a big stone hall
      fanfare(out, true); const end = out + 4 * b; S.organ(end, [38, 50, 57, 62, 66, 69], 2.2, 0.03, S.hit); for (const [x, m] of [[0, 62], [0.55, 57], [1.1, 62]]) S.bell(end + x, m, 2.4, 0.2);
    },
  },
  warning: { // a computer alert (our own sound), then the message, almost alone
    plan: P => { const v0 = 1.75, out = v0 + P.dur + 0.4; return { v0, out, dur: out + 2.1, duck: 0.6 }; },
    play(S, P, L) {
      const tone = (t, m, d, g) => S.at(t, () => { const a = S.G(0, S.hit); S.env(a.gain, t, [[0, 0], [0.004, g], [d, 0.001, 1]]); a.connect(S.G(0.12, S.hall)); const c = S.osc('sine', hz(m), t, d, a), k = S.G(0, c.frequency); S.env(k.gain, t, [[0, hz(m) * 1.6], [0.14, hz(m) * 0.08, 1]]); S.osc('sine', hz(m) * 2, t, d, k); S.osc('triangle', hz(m), t, d, S.G(0.25, a)); });
      const alert = (t, g = 1) => { tone(t, 76, 0.22, 0.2 * g); tone(t, 71, 0.22, 0.16 * g); for (const [m, q] of [[72, 0.2], [67, 0.17], [60, 0.2], [48, 0.16]]) tone(t + 0.13, m, 1.1, q * g); };
      alert(0.03); alert(0.8);
      const pad = [[36, 43, 60, 63, 67], [32, 39, 60, 63, 68], [29, 41, 60, 63, 68], [31, 43, 59, 62, 67]]; for (let t = 1.2, i = 0; t < L.out + 0.3; t += 3.9, i++) S.strings(t, pad[i % 4], Math.min(4.5, L.out + 1.6 - t), 0.016, S.duck, 620);
      S.say(L.v0, 0, P.dur, { to: S.F('peaking', 3000, 0.8, S.vox, 2.5) });
      alert(L.out, 0.9);
    },
  },
  asmr: { // an old record, rain on the window, and a voice very close to the ear
    plan(P) { const b = 60 / 64, v0 = 3.3, out = v0 + Math.ceil((P.dur + 0.2) / (2 * b)) * 2 * b; return { b, v0, out, dur: out + 5.4, duck: 0.36 }; },
    play(S, P, L) {
      const { b, v0, out, dur } = L, R = rng(1977), warm = S.F('lowpass', 1250, 0.6, S.duck), box = S.G(1, S.F('lowpass', 3000, 0.5, S.duck)); box.connect(S.G(0.35, S.hallUnder));
      const tap = (t, k, g, p) => S.at(t, () => { const o = S.pan(p, S.hit), a = S.G(0, o), f = 340 + 60 * (k % 3), c = S.G(0, S.F('bandpass', 1500 + 260 * (k % 4), 2.5, o)); S.env(a.gain, t, [[0, 0], [0.002, g], [0.07, 0.001, 1]]); S.osc('sine', f, t, 0.08, a); S.osc('sine', f * 2.7, t, 0.08, S.G(0.4, a)); S.env(c.gain, t, [[0, g * 1.6], [0.018, 0.001, 1]]); S.noise(t, 0.03, c); }); // fingertips on wood
      const brush = (t, d, g, p) => S.at(t, () => { const f = S.F('bandpass', 2600, 0.7, S.pan(p, S.hit)), a = S.G(0, f); S.env(a.gain, t, [[0, 0], [d * 0.45, g], [d, 0]]); S.env(f.frequency, t, [[0, 1900], [d * 0.5, 4200], [d, 2300]]); S.noise(t, d, a); }); // a soft brush over the microphone
      // the record: needle down, dust, and one worn spot that comes round every 1.8 seconds
      { const a = S.G(0, S.F('lowpass', 380, 0.8, S.hit)); S.env(a.gain, 0.03, [[0, 0], [0.004, 0.7], [0.1, 0.001, 1]]); S.noise(0.03, 0.11, a); }
      const dust = S.G(0, S.hit); S.env(dust.gain, 0, [[0, 0], [0.06, 0], [0.12, 1], [dur - 0.9, 1], [dur - 0.5, 0]]); S.crackle(dur, 2.8, dust); S.noise(0, dur, S.F('lowpass', 75, 0.7, S.G(0.12, dust)));
      for (let t = 0.7; t < dur - 1; t += 1.8) for (const x of [0, 0.045]) S.at(t + x, () => { const a = S.G(0, S.F('bandpass', 1900, 0.8, S.pan(-0.15, S.hit))); S.env(a.gain, t + x, [[0, x ? 0.22 : 0.38], [0.006, 0.001, 1]]); S.noise(t + x, 0.01, a); });
      { const a = S.G(0, S.hit); S.env(a.gain, 0, [[0, 0], [0.3, 0], [2, 1], [dur - 2, 1], [dur - 0.2, 0]]); S.grains(0, 19, () => 75, q => ({ amp: 0.03 + 0.16 * q() ** 3, f: 1500 + 4500 * q(), ms: 0.4 + 1.3 * q() }), 0.26, a, 'rain'); S.noise(0, dur, S.F('bandpass', 700, 0.35, S.G(0.018, a))); }
      // signature: taps that walk from ear to ear, one brush stroke
      [0.75, 1, 1.25, 1.5].forEach((t, i) => tap(t, i, 0.6, i * 0.6 - 0.9)); brush(1.75, 0.9, 0.3, -0.6); brush(2.45, 0.85, 0.26, 0.6);
      // slow, soft keys and a music box far away
      const ch = [[41, [57, 60, 64, 67]], [40, [55, 59, 62, 67]], [38, [53, 57, 60, 64]], [36, [52, 55, 59, 64]]], hum = (t, m, d) => S.at(t, () => { const a = S.G(0, S.duck); S.env(a.gain, t, [[0, 0], [0.12, 0.12], [d * 0.7, 0.09], [d, 0]]); S.osc('sine', hz(m), t, d, a); });
      const chord = (t, [r, c], d) => { c.forEach((m, k) => S.epiano(t + k * 0.05, m, Math.min(d, 4.3), 0.15, warm)); S.strings(t, [c[0], c[2]], Math.min(d + 0.3, 4.4), 0.016, S.duck, 800); hum(t, r, d); };
      chord(1.6, ch[3], 1.8);
      for (let t = v0, i = 0; t < out - 0.05; t += 4 * b, i++) {
        const d = Math.min(4 * b, out - t), on = (x, f) => { if (x * b < d - 0.1) f(t + x * b); }; chord(t, ch[i % 4], d); on(2, at => ch[i % 4][1].slice(1).forEach((m, k) => S.epiano(at + k * 0.05, m, 1.8, 0.07, warm)));
        [[1.5, 3], [2.5, 1], [3.25, 2]].forEach(([x, k]) => on(x, at => S.mallet(at, ch[i % 4][1][k] + 24, 0.055, box, 0.4)));
        const side = i % 2 ? 0.75 : -0.75, n = 2 + Math.floor(R() * 3), s = 0.4 + R(); for (let k = 0; k < n; k++) on(s + k * 0.22, at => tap(at, k + i, 0.17, side)); on(2.6, at => brush(at, 1, 0.09, -side));
      }
      const ear = S.ctx.createStereoPanner(); ear.connect(S.vox); S.osc('sine', 0.24, 0, dur, S.G(0.22, ear.pan)); // the speaker leans gently from one ear to the other
      S.say(v0, 0, P.dur, { gain: 1.1, to: S.F('lowshelf', 190, 0.7, S.F('highshelf', 6500, 0.7, ear, 4), 4) });
      chord(out, ch[0], 1.6); chord(out + 1.7, ch[3], 3); S.mallet(out + 2.1, 88, 0.07, box, 0.4); S.mallet(out + 2.6, 91, 0.06, box, 0.4); [0, 0.24, 0.48].forEach((x, i) => tap(out + 0.7 + x, i, 0.32, 0.8 - i * 0.8)); brush(out + 2.9, 1.1, 0.2, 0);
    },
  },
  birthday: { // a kitchen band: kazoo, ukulele and a glockenspiel play the birthday song (its tune is in the public domain)
    plan(P) { const b = 0.36, v0 = 7 * b, out = v0 + Math.ceil((P.dur + 0.1) / (3 * b)) * 3 * b; return { b, v0, out, dur: out + 7 * b + 2.6, duck: 0.36 }; },
    play(S, P, L) {
      const { b, v0, out, dur } = L, T = tools(S), C = [36, [67, 72, 76]], G = [31, [67, 71, 74]], F = [29, [69, 72, 77]], C7 = [36, [67, 70, 76]], form = [C, G, G, C, C7, F, C, G];
      const bar = (t, [r, c], bus, g) => { S.bassgtr(t, r, b * 0.95, 0.85 * g, T.vol(bus, 0.5)); T.note(t, r + 12, b * 0.8, 0.1 * g, bus, { type: 'triangle', lp: 500 }); for (const x of [1, 2]) { c.forEach((m, k) => S.pluck(t + x * b + k * 0.012, m, 0.3, 0.3 * g, bus, -0.35)); S.clap(t + x * b, 0.09 * g, bus); } S.any('hh', 3, t + b, 0.12 * g, bus); S.any('hh', 3, t + 2 * b, 0.12 * g, bus); };
      const sing = (t, line, g, bus) => line.forEach(([x, m, d]) => { T.kazoo(t + x * b, m, d * b * 0.93, g, bus); S.mallet(t + x * b, m + 12, 0.12, bus, 0.3); });
      sing(0.03, [[0, 67, 0.75], [0.75, 67, 0.25], [1, 69, 1], [2, 67, 1], [3, 72, 1], [4, 71, 2]], 0.2, S.hit); bar(0.03 + b, C, S.hit, 0.8); bar(0.03 + 4 * b, G, S.hit, 0.8); S.horn(5.1 * b, 0.62, 0.15);
      const tinkle = [[76, 79, 84], [74, 79, 83], [71, 74, 79], [72, 76, 79], [76, 82, 84], [77, 81, 84], [79, 76, 72], [74, 71, 79]];
      for (let t = v0, i = 0; t < out - 0.02; t += 3 * b, i++) { bar(t, form[i % 8], S.duck, 0.9); tinkle[i % 8].forEach((m, k) => S.mallet(t + k * b, m, 0.13, S.duck, 0.4)); }
      T.pauses(P, v0, 0.5, 3.5, (a, z) => S.horn(a + 0.05, Math.min(0.5, z - a - 0.05), 0.07));
      S.say(v0, 0, P.dur, { rev: 0.04, to: S.F('peaking', 3000, 0.8, S.vox, 2) });
      // everybody joins the last line, then the candles are blown out
      const e = out + b; bar(e, C, S.hit, 1); bar(e + 3 * b, C, S.hit, 1); const last = [[0, 77, 0.75], [0.75, 77, 0.25], [1, 76, 1], [2, 72, 1], [3, 74, 1], [4, 72, 2.6]]; sing(out, last, 0.2, S.hit);
      const tp = trumpeter(S); last.forEach(([x, m, d]) => { tp(out + x * b, m, d * b * 0.92, 0.09, -0.4); tp(out + x * b, { 77: 69, 76: 67, 72: 64, 74: 67 }[m], d * b * 0.92, 0.06, 0.4); }); const z = out + 4 * b; [48, 60, 64, 67, 72].forEach(m => S.piano(z, m, 1.6, 0.17, S.hit)); S.bassgtr(z, 24, 1.4, 0.8, S.G(0.6, S.hit)); S.any('cr', 2, z, 0.22, S.hit);
      S.cheer(z + 0.1, dur - z - 0.5, 1.1); T.hiss(z + 0.75, 0.7, 900, 0.16); S.horn(z + 0.5, 0.7, 0.12);
    },
  },
  invite: { // the doorbell rings, and there is a cocktail party behind the door
    plan(P) { const b = 60 / 128, v0 = 1.05 + 3 * b, out = v0 + Math.ceil((P.dur + 0.1) / (2 * b)) * 2 * b; return { b, v0, out, dur: out + 8 * b + 2.4, duck: 0.4 }; },
    play(S, P, L) {
      const { b, v0, out } = L, T = tools(S), ch = [[31, 38, [58, 62, 65, 69]], [36, 31, [58, 62, 64, 69]], [29, 36, [57, 60, 64, 67]], [26, 33, [54, 60, 63, 69]]], gtr = S.G(1, S.duck); gtr.connect(S.G(0.2, S.hallUnder)); // Gm9, C13, Fmaj9, D7
      T.ding(0.03, 76, 1.4, 0.36); T.ding(0.48, 72, 1.6, 0.36);
      const groove = (from, to, bus, g, g0) => { for (let t = from, i = 0; t < to - 0.02; t += 4 * b, i++) { const [r, f, c] = ch[i % 4], on = (x, fn) => { if (t + x * b < to - 0.02) fn(t + x * b); };
        for (const [x, d] of [[0, 0.9], [1.5, 0.4], [2.5, 0.4], [3, 0.8]]) on(x, at => S.nylon(at, c, d * b + 0.12, 0.17 * g, g0)); for (const [x, m, d] of [[0, r, 1.4], [1.5, f, 0.45], [2, f, 1.4], [3.5, r, 0.45]]) on(x, at => S.bassgtr(at, m, d * b, 0.62 * g, T.low(bus, 1400)));
        for (let x = 0; x < 4; x += 0.5) on(x, at => S.any('hh', 3, at, (x % 1 ? 0.17 : 0.1) * g, S.pan(0.4, bus), { rate: 1.2 })); for (const x of i % 2 ? [1, 2.5] : [0, 1.5, 3]) on(x, at => S.snap(at, 0.11 * g, bus, -0.35)); } };
      groove(1.05, v0, S.hit, 0.9, S.hit); T.clink(1.35, 0.13, 0.5); T.clink(1.75, 0.09, -0.6);
      groove(v0, out, S.duck, 1, gtr);
      for (let t = v0, i = 0; t < out - 2 * b; t += 4 * b, i++) { const c = ch[i % 4][2]; [[0.5, 3], [1, 2], [2.5, 1]].forEach(([x, k]) => S.mallet(t + x * b, c[k] + 12, 0.1, S.duck, 0.5)); if (i % 3 === 1) T.clink(t + 1.3 * b, 0.035, i % 2 ? 0.7 : -0.7); }
      const reply = [77, 76, 74, 72, 69]; T.pauses(P, v0, 0.4, 1.5, (a, z) => { const n = Math.min(5, Math.floor((z - a) / (b / 2))); for (let k = 0; k < n; k++) T.whistle(a + 0.03 + k * b / 2, reply[k], b * 0.46, 0.07, S.hit); });
      S.say(v0, 0, P.dur, { rev: 0.05, to: S.F('peaking', 3000, 0.8, S.vox, 2) });
      groove(out, out + 8 * b, S.hit, 1, S.hit); const tune = [[0, 77, 1.4], [1.5, 74, 0.5], [2, 70, 1], [3, 74, 0.9], [4, 76, 1.4], [5.5, 72, 0.5], [6, 69, 1], [7, 72, 0.9]]; tune.forEach(([x, m, d]) => { T.whistle(out + x * b, m, d * b * 0.95, 0.12, S.hit); S.mallet(out + x * b, m, 0.15, S.hit, 0.4); });
      const e = out + 8 * b; S.nylon(e, [53, 57, 60, 64, 67], 1.9, 0.3, S.hit); S.bassgtr(e, 29, 1.6, 0.8, S.hit); S.mallet(e, 79, 0.16, S.hit, 0.3); T.clink(e + 0.1, 0.16, 0.3); T.ding(e + 0.55, 76, 1.2, 0.16); T.ding(e + 0.95, 72, 1.3, 0.16);
    },
  },
  morning: { // a rooster, birds, a guitar on the porch and somebody whistling
    plan(P) { const b = 60 / 108, v0 = 1.45 + 2 * b, out = v0 + Math.ceil((P.dur + 0.1) / (2 * b)) * 2 * b; return { b, v0, out, dur: out + 8 * b + 2.4, duck: 0.4 }; },
    play(S, P, L) {
      const { b, v0, out, dur } = L, T = tools(S), ch = [[36, [60, 64, 67, 72]], [31, [59, 62, 67, 71]], [33, [60, 64, 69, 72]], [29, [60, 65, 69, 72]]], gtr = S.G(1, S.duck), G1 = S.G(1, S.hit); gtr.connect(S.G(0.14, S.hallUnder)); // C G Am F
      T.rooster(0.04, 0.34);
      const strum = (t, i, to, bus, g) => { const [r, c] = ch[i % 4], on = (x, f) => { if (t + x * b < to - 0.02) f(t + x * b); }; S.bassgtr(t, r, b * 1.8, 0.6 * g, T.low(bus, 1500)); on(2, at => S.bassgtr(at, r, b * 1.6, 0.5 * g, T.low(bus, 1500)));
        [0, 2, 1, 3, 2, 1, 3, 2].forEach((k, j) => on(j / 2, at => S.nylon(at, [c[k]], 0.9, (j % 2 ? 0.26 : 0.36) * g, bus))); on(1, at => { c.forEach((m, k) => S.pluck(at + k * 0.012, m, 0.5, 0.17 * g, bus, 0.3)); S.clap(at, 0.09 * g, bus); }); on(3, at => { c.forEach((m, k) => S.pluck(at + k * 0.012, m, 0.5, 0.17 * g, bus, 0.3)); S.clap(at, 0.09 * g, bus); }); for (let x = 0; x < 4; x += 0.5) on(x, at => S.any('hh', 3, at, (x % 1 ? 0.13 : 0.08) * g, S.pan(-0.4, bus), { rate: 1.3 })); };
      [60, 64, 67, 72, 76].forEach((m, k) => S.nylon(1.45 + k * 0.03, [m], 1.3, 0.4, G1)); S.bassgtr(1.45, 36, 1, 0.6, G1); [67, 71].forEach((m, k) => S.nylon(1.45 + (1 + k / 2) * b, [m], 0.6, 0.4, G1));
      const R = rng(404); for (let t = 0.9; t < dur - 1; t += 0.9 + 1.7 * R()) T.bird(t, 2900 + 1900 * R(), 2 + Math.floor(3 * R()), (t < v0 || t > out ? 0.07 : 0.022) * (0.7 + 0.6 * R()), Math.round((R() * 1.6 - 0.8) * 4) / 4);
      for (let t = v0, i = 0; t < out - 0.02; t += 4 * b, i++) { strum(t, i, out, gtr, 1); for (const [x, k] of [[1.5, 3], [2.5, 2]]) if (t + x * b < out) S.mallet(t + x * b, ch[i % 4][1][k] + 12, 0.08, S.duck, 0.5); }
      const reply = [76, 79, 81, 79, 76]; T.pauses(P, v0, 0.4, 1.2, (a, z) => { const n = Math.min(5, Math.floor((z - a) / 0.17)); for (let k = 0; k < n; k++) T.whistle(a + 0.03 + k * 0.17, reply[k], 0.16, 0.08, S.hit); });
      S.say(v0, 0, P.dur, { rev: 0.04, to: S.F('peaking', 3000, 0.8, S.vox, 2) });
      strum(out, 0, dur, G1, 1); strum(out + 4 * b, 3, out + 6 * b, G1, 1); strum(out + 6 * b, 1, out + 8 * b, G1, 1); [[0, 79, 0.9], [1, 76, 0.45], [1.5, 79, 0.45], [2, 84, 1.4], [3.5, 83, 0.45], [4, 81, 0.9], [5, 77, 0.45], [5.5, 81, 0.45], [6, 79, 0.95], [7, 74, 0.95], [8, 76, 2.2]].forEach(([x, m, d]) => T.whistle(out + x * b, m, d * b, 0.13, S.hit));
      const e = out + 8 * b; [48, 60, 64, 67, 72, 76].forEach((m, k) => S.nylon(e + k * 0.03, [m], 2, 0.4, G1)); S.bassgtr(e, 36, 1.6, 0.7, G1); for (let k = 0; k < 9; k++) T.ding(e + 0.75 + k * 0.045, 96, 0.5, 0.05, 0.4); // a bicycle bell goes by
    },
  },
  night: { // crickets, an owl, and Brahms' lullaby on a harp and a celesta
    plan(P) { const b = 0.78, v0 = 3.12, out = v0 + Math.ceil((P.dur + 0.2) / (3 * b)) * 3 * b; return { b, v0, out, dur: out + 6 * b + 3, duck: 0.42 }; },
    play(S, P, L) {
      const { b, v0, out, dur } = L, T = tools(S), F = [41, [53, 60, 65, 69]], C7 = [36, [52, 58, 64, 67]], form = [F, F, F, C7, C7, C7, C7, F];
      const tune = [[[0, 72, 1.5], [1.5, 69, 0.5], [2, 69, 1]], [[0, 72, 2], [2, 69, 0.5], [2.5, 72, 0.5]], [[0, 77, 1], [1, 76, 1.5], [2.5, 74, 0.5]], [[0, 74, 1], [1, 72, 1], [2, 67, 0.5], [2.5, 69, 0.5]], [[0, 70, 1], [1, 67, 1], [2, 67, 0.5], [2.5, 69, 0.5]], [[0, 70, 2], [2, 67, 0.5], [2.5, 70, 0.5]], [[0, 76, 0.5], [0.5, 74, 0.5], [1, 72, 1], [2, 76, 1]], [[0, 77, 2], [2, 69, 0.5], [2.5, 69, 0.5]]];
      const harp = S.G(1, S.duck), H = S.G(1, S.hit), cel = S.F('lowpass', 3600, 0.5, S.duck); harp.connect(S.G(0.4, S.hallUnder)); H.connect(S.G(0.4, S.hall));
      const R = rng(88); for (let t = 0.05; t < dur - 1.2; t += 0.62 + 0.1 * R()) T.cricket(t, 4300, t < v0 || t > out ? 0.05 : 0.02, -0.6); for (let t = 0.4; t < dur - 1.2; t += 0.87 + 0.2 * R()) T.cricket(t, 4900, t < v0 || t > out ? 0.03 : 0.012, 0.7);
      T.owl(0.35, 0.17); [53, 57, 60, 65, 69, 72, 77, 81].forEach((m, k) => S.nylon(1.75 + k * 0.085, [m], 1.7, 0.15, H)); [69, 69].forEach((m, k) => S.mallet(v0 + (k - 2) * b / 2, m + 12, 0.16, S.hit, 0.2));
      const part = (t, i, bus, c, g) => { const [r, n] = form[i % 8]; S.nylon(t, [r], 2.2, 0.36 * g, bus); [1, 2, 3, 2, 1].forEach((k, j) => S.nylon(t + (j + 1) * b / 2, [n[k]], 1.2, 0.2 * g, bus)); S.strings(t, [n[0], n[1], n[3]], 3 * b + 0.4, 0.014 * g, bus === H ? S.hit : S.duck, 900); for (const [x, m, d] of tune[i % 8]) S.mallet(t + x * b, m + 12, 0.17 * g, c, 0.2); };
      for (let t = v0, i = 0; t < out - 0.02; t += 3 * b, i++) part(t, i, harp, cel, 1);
      S.say(v0, 0, P.dur, { rev: 0.08, to: S.F('lowshelf', 200, 0.7, S.vox, 2.5) });
      part(out, 6, H, S.F('lowpass', 4200, 0.5, S.hit), 1.1); const e = out + 3 * b; S.mallet(e, 89, 0.2, S.hit, 0.2); [41, 53, 60, 65, 69, 72, 77, 81].forEach((m, k) => S.nylon(e + k * 0.11, [m], 2.4, 0.2, H)); S.strings(e, [53, 60, 69], 3.6, 0.018, S.hit, 900); T.owl(e + 1.5, 0.13);
    },
  },
  thanks: { // gospel: a choir says amen, an organ warms up, everybody claps
    plan(P) { const b = 60 / 92, v0 = 4 * b, out = v0 + Math.ceil((P.dur + 0.1) / (2 * b)) * 2 * b; return { b, v0, out, dur: out + 8 * b + 2.8, duck: 0.36 }; },
    play(S, P, L) {
      const { b, v0, out, dur } = L, T = tools(S), sw = 0.17 * b, C = [36, [60, 64, 67, 72]], F = [29, [60, 65, 69, 72]], G = [31, [59, 65, 67, 74]], A = [33, [61, 64, 67, 73]], D = [26, [60, 66, 69, 72]], form = [C, F, C, A, D, G, C, G];
      S.choir(0.03, [53, 60, 65, 69, 72], 1.9 * b, 0.075, S.hit); S.choir(2 * b, [48, 60, 64, 67, 72], 1.9 * b, 0.085, S.hit); T.hammond(0.03, [53, 65, 69, 72], 1.95 * b, 0.05, S.hit, true); T.hammond(2 * b, [48, 64, 67, 72], 1.95 * b, 0.05, S.hit); [48, 60, 64, 67, 72].forEach(m => S.piano(2 * b, m, 1.2, 0.14, S.hit)); S.bassgtr(0.03, 29, 1.8 * b, 0.7, S.hit); S.bassgtr(2 * b, 36, 1.8 * b, 0.7, S.hit); for (const x of [1, 3]) S.clap(x * b, 0.32, S.hit); for (let k = 0; k < 8; k++) S.any('hh', 3, (3 + k / 8) * b, 0.06 + k * 0.03, S.hit, { rate: 1.35 });
      const bar = (t, [r, c], to, bus, g) => { const on = (x, f) => { if (t + x * b < to - 0.02) f(t + x * b); }; T.hammond(t, [c[0], c[1], c[3]], Math.min(4 * b, to - t), 0.026 * g, bus); on(0, at => S.bassgtr(at, r, 1.4 * b, 0.7 * g, bus)); on(1.5, at => S.bassgtr(at + sw, r, 0.4 * b, 0.5 * g, bus)); on(2, at => S.bassgtr(at, r + 7 > 38 ? r - 5 : r + 7, 1.3 * b, 0.6 * g, bus)); on(3.5, at => S.bassgtr(at + sw, r + 2, 0.4 * b, 0.5 * g, bus));
        for (const x of [0, 1.5, 2.5]) on(x, at => c.forEach(m => S.piano(at + (x % 1 ? sw : 0), m, 0.55, 0.12 * g, bus))); on(3, at => [c[2] + 12, c[3] + 12].forEach((m, k) => S.piano(at + k * 0.09, m, 0.5, 0.11 * g, bus))); for (const x of [1, 3]) on(x, at => { S.clap(at, 0.2 * g, bus); S.any('hs', 3, at, 0.12 * g, bus); }); for (const x of [0, 2]) on(x, at => S.any('hk', 3, at, 0.4 * g, bus)); for (let x = 0; x < 4; x += 0.5) on(x, at => S.any('hh', 3, at + (x % 1 ? sw : 0), (x % 1 ? 0.17 : 0.1) * g, S.pan(0.35, bus), { rate: 1.35 })); };
      for (let t = v0, i = 0; t < out - 0.02; t += 4 * b, i++) bar(t, form[i % 8], out, S.duck, 0.9);
      T.pauses(P, v0, 0.45, 2, (a, z) => S.choir(a + 0.02, [64, 67, 72], Math.min(0.9, z - a), 0.055, S.hit));
      S.say(v0, 0, P.dur, { rev: 0.09, to: S.F('peaking', 3000, 0.8, S.vox, 2) });
      bar(out, C, dur, S.hit, 1); bar(out + 4 * b, F, out + 6 * b, S.hit, 1); bar(out + 6 * b, G, out + 8 * b, S.hit, 1); [[0, [60, 64, 67, 72], 3.6], [4, [60, 65, 69, 77], 1.9], [6, [59, 65, 67, 79], 1.9]].forEach(([x, n, d]) => S.choir(out + x * b, n, d * b, 0.085, S.hit));
      const e = out + 8 * b; S.choir(e, [48, 60, 64, 67, 72, 76], 2.3, 0.1, S.hit); T.hammond(e, [48, 60, 64, 67, 72], 2.2, 0.05, S.hit, true); [36, 48, 60, 64, 67, 72].forEach(m => S.piano(e, m, 2, 0.16, S.hit)); S.bassgtr(e, 24, 1.8, 0.8, S.hit); S.any('cr', 2, e, 0.24, S.hit); S.cheer(e + 0.15, 2.1, 0.7);
    },
  },
  sorry: { // somebody knocks at the door with a guitar and a guilty heart
    plan(P) { const b = 60 / 82, v0 = 0.95 + 3 * b, out = v0 + Math.ceil((P.dur + 0.15) / (2 * b)) * 2 * b; return { b, v0, out, dur: out + 6 * b + 3, duck: 0.42 }; },
    play(S, P, L) {
      const { b, v0, out } = L, T = tools(S), ch = [[33, [57, 60, 64, 69]], [31, [55, 59, 62, 67]], [29, [57, 60, 65, 69]], [28, [56, 59, 64, 68]]], gtr = S.G(1, S.duck), H = S.G(1, S.hit); gtr.connect(S.G(0.25, S.hallUnder)); H.connect(S.G(0.28, S.hall)); // Am G F E
      [0.04, 0.27, 0.5].forEach((t, i) => T.knock(t, 1.25 - i * 0.15));
      [[0, 76], [0.5, 74], [1, 72], [1.5, 71], [2, 68]].forEach(([x, m]) => S.nylon(0.95 + x * b, [m], 1.1, 0.5, H)); S.nylon(0.95, [45, 52, 57], 1.5, 0.34, H); S.nylon(0.95 + 2 * b, [40, 52, 56, 59], 1.3, 0.34, H); S.strings(0.95, [57, 64], 3 * b, 0.018, S.hit, 1300);
      for (let t = v0, i = 0; t < out - 0.02; t += 4 * b, i++) { const [r, c] = ch[i % 4], on = (x, f) => { if (t + x * b < out - 0.02) f(t + x * b); };
        on(0, at => S.bassgtr(at, r, 1.5 * b, 0.62, T.low(S.duck, 1200))); on(2, at => S.bassgtr(at, r + (r > 30 ? -5 : 7), 0.9 * b, 0.5, T.low(S.duck, 1200))); on(3, at => S.bassgtr(at, r, 0.9 * b, 0.5, T.low(S.duck, 1200)));
        [0, 1, 2, 3, 2, 1, 2, 3].forEach((k, j) => on(j / 2, at => S.nylon(at, [c[k]], 0.95, j % 4 ? 0.25 : 0.34, gtr))); on(0, at => S.strings(at, [c[0], c[2]], Math.min(4 * b, out - at) + 0.3, 0.015, S.duck, 1300));
        for (const [x, m, g] of [[0, 62, 0.2], [0.5, 67, 0.1], [1, 67, 0.12], [1.5, 62, 0.1], [2, 62, 0.17], [2.5, 67, 0.1], [3, 55, 0.18], [3.5, 57, 0.13]]) on(x, at => T.bongo(at, m, g, S.duck)); }
      const weep = [76, 74, 72, 71, 69]; T.pauses(P, v0, 0.4, 1.2, (a, z) => { const n = Math.min(4, Math.floor((z - a) / 0.2)); for (let k = 0; k < n; k++) T.accordion(a + 0.02 + k * 0.2, [weep[k]], 0.22, 0.05, S.hit); });
      S.say(v0, 0, P.dur, { rev: 0.08, to: S.F('lowshelf', 200, 0.7, S.vox, 1.5) });
      [[0, 76, 1.4], [1.5, 77, 0.45], [2, 76, 0.9], [3, 74, 0.9], [4, 72, 0.95], [5, 71, 0.95]].forEach(([x, m, d]) => T.accordion(out + x * b, [m, { 76: 72, 77: 74, 74: 69, 72: 69, 71: 68 }[m]], d * b, 0.055, S.hit)); [[0, ch[0]], [2, ch[2]], [4, ch[3]]].forEach(([x, [r, c]]) => { S.bassgtr(out + x * b, r, 1.8 * b, 0.7, S.hit); c.forEach((m, k) => S.nylon(out + (x + k / 2) * b, [m], 1.1, 0.34, H)); S.strings(out + x * b, [c[0], c[2]], 2 * b + 0.2, 0.02, S.hit, 1400); });
      const e = out + 6 * b; [45, 52, 57, 61, 64, 69].forEach((m, k) => S.nylon(e + k * 0.05, [m], 2.4, 0.42, H)); S.strings(e, [57, 61, 64, 69], 2.6, 0.02, S.hit, 1500); S.bassgtr(e, 33, 1.8, 0.7, S.hit); T.knock(e + 1.35, 0.34); T.knock(e + 1.58, 0.28); // the last chord turns to major: forgiven?
    },
  },
  congrats: { // champagne and a big band
    plan(P) { const b = 0.366, v0 = 0.85 + 6 * b, out = v0 + Math.ceil((P.dur + 0.1) / (4 * b)) * 4 * b; return { b, v0, out, dur: out + 8 * b + 2.8, duck: 0.36 }; },
    play(S, P, L) {
      const { b, v0, out, dur } = L, T = tools(S), tp = trumpeter(S), sw = 0.167 * b, ch = [[34, 38, [58, 62, 65, 67]], [31, 35, [59, 62, 65, 67]], [36, 39, [58, 60, 63, 67]], [29, 33, [57, 60, 63, 67]]]; // Bb6 G7 Cm7 F7
      for (let k = 0; k < 15; k++) S.any('ms', 3, 0.03 + k * 0.053, 0.08 + k * 0.022, S.hit, { rate: 1.1 }); T.pop(0.84, 0.55); T.fizz(0.9, 1.9, 0.12);
      const hitAll = (t, d, g, top = 82) => { ({ 82: [82, 77, 74, 70], 79: [79, 74, 70, 67], 77: [77, 74, 70, 65] })[top].forEach((m, i) => tp(t + i * 0.004, m, d, g * 0.13, i % 2 ? 0.45 : -0.45)); S.brass(t, [46, 53, 58, 62], d, 0.05 * g, S.hit, 2600); S.any('hk', 3, t, 0.6 * g, S.hit); };
      hitAll(0.85, 0.14, 0.9, 77); hitAll(0.85 + 1.5 * b, 0.14, 0.9, 79); hitAll(0.85 + 3 * b, 2 * b, 1.1, 82); S.any('cr', 2, 0.85 + 3 * b, 0.24, S.hit); S.bassgtr(0.85, 34, b, 0.8, S.hit); S.bassgtr(0.85 + 3 * b, 34, 2 * b, 0.8, S.hit);
      const swing = (from, to, bus, g) => { for (let t = from, i = 0; t < to - 0.02; t += 2 * b, i++) { const [r, q, c] = ch[i % 4], nx = ch[(i + 1) % 4][0]; S.bassgtr(t, r, b * 0.95, 0.72 * g, bus); S.bassgtr(t + b, i % 2 ? nx + 1 : q, b * 0.9, 0.62 * g, bus);
        S.any('hh', 3, t, 0.17 * g, S.pan(0.35, bus)); S.any('hh', 3, t + b, 0.24 * g, S.pan(0.35, bus)); S.any('hh', 3, t + 1.5 * b + sw, 0.13 * g, S.pan(0.35, bus)); S.snap(t + b, 0.17 * g, bus, -0.3); S.any('hk', 3, t, 0.2 * g, bus); c.forEach(m => S.piano(t + (i % 2 ? 0.5 * b + sw : b), m, 0.22, 0.1 * g, bus)); } };
      swing(v0, out, S.duck, 1);
      T.pauses(P, v0, 0.35, 1.2, (a, z) => { const t = a + 0.02; [74, 70, 65].forEach((m, i) => tp(t, m, 0.11, 0.07, i % 2 ? 0.45 : -0.45)); if (z - a > 0.55) [77, 74, 70].forEach((m, i) => tp(t + b * 0.5 + sw, m, 0.13, 0.08, i % 2 ? 0.45 : -0.45)); });
      S.say(v0, 0, P.dur, { rev: 0.05, to: S.F('peaking', 3000, 0.8, S.vox, 2) });
      swing(out, out + 7 * b, S.hit, 1.1); [[0, 77, 0.8], [1, 74, 0.4], [1.5, 77, 0.9], [2.5, 79, 0.9], [3.5, 77, 0.4], [4, 82, 0.9], [5, 79, 0.4], [5.5, 77, 0.4], [6, 75, 0.4], [6.5, 77, 0.4]].forEach(([x, m, d]) => { const t = out + x * b + (x % 1 ? sw : 0); tp(t, m, d * b, 0.12, -0.3); tp(t, { 77: 74, 74: 70, 79: 74, 82: 77, 75: 72 }[m], d * b, 0.08, 0.3); });
      const e = out + 7 * b; hitAll(e, 0.13, 1, 77); hitAll(e + b, 1.3, 1.2, 82); S.any('cr', 2, e + b, 0.28, S.hit); [34, 46, 58, 62, 65, 70].forEach(m => S.piano(e + b, m, 1.4, 0.14, S.hit)); S.cheer(out + 2 * b, dur - out - 2 * b - 0.4, 1.1); T.pop(e + b + 0.55, 0.4);
    },
  },
  late: { // the clock is ticking, the bass is running, a taxi is hooting
    plan(P) { const b = 60 / 148, v0 = 0.62 + 5 * b, out = v0 + Math.ceil((P.dur + 0.1) / (4 * b)) * 4 * b; return { b, v0, out, dur: out + 4 * b + 2.6, duck: 0.4 }; },
    play(S, P, L) {
      const { b, v0, out } = L, T = tools(S), tp = trumpeter(S), low = S.F('lowpass', 1800, 0.7, S.duck), riff = [[[0, 28], [0.75, 28], [1.5, 31], [2.5, 34], [3, 33], [3.5, 31]], [[0, 28], [0.75, 28], [1.5, 26], [2.5, 27], [3, 28]], [[0, 33], [0.75, 33], [1.5, 36], [2.5, 39], [3, 38], [3.5, 36]], [[0, 28], [0.75, 28], [1.5, 31], [2.5, 30], [3, 29], [3.5, 27]]];
      for (let k = 0; k < 13; k++) T.ding(0.03 + k * 0.043, 91, 0.3, 0.26, k % 2 ? 0.2 : -0.2); // the alarm clock
      const drums = (t, to, bus, g) => { for (let x = 0; x < 4; x += 0.5) { const at = t + x * b; if (at > to - 0.02) break; S.any('hh', 3, at, (x % 1 ? 0.1 : 0.17) * g, S.pan(0.35, bus)); T.clock(at, x % 1 ? 0 : 1, (x % 1 ? 0.09 : 0.15) * g, bus); const k = { 0: [55, 0.2], 0.5: [67, 0.1], 1: [67, 0.17], 1.5: [62, 0.13], 2.5: [55, 0.18], 3: [67, 0.16], 3.5: [62, 0.15] }[x]; if (k) T.bongo(at, k[0], k[1] * g, bus); if (x % 2 === 1) S.any('hs', 3, at, 0.14 * g, bus); if (x === 0 || x === 2.5) S.any('hk', 3, at, 0.36 * g, bus); } };
      drums(0.62 + b, v0, S.hit, 1); riff[0].slice(0, 6).forEach(([x, m]) => S.bassgtr(0.62 + (1 + x) * b, m, b * 0.42, 0.85, S.hit)); T.beep(0.62 + 0.05, 0.1, 0.13); T.beep(0.62 + 0.21, 0.22, 0.13);
      for (let t = v0, i = 0; t < out - 0.02; t += 4 * b, i++) { drums(t, out, S.duck, 1); riff[i % 4].forEach(([x, m]) => S.bassgtr(t + x * b, m, b * 0.45, 0.8, low)); const up = i % 4 === 2 ? 5 : 0; [[1, 71], [1.5, 70], [3, 67]].forEach(([x, m]) => S.pluck(t + x * b, m + up, 0.22, 0.24, S.duck, -0.45)); S.strings(t, [52 + up, 59 + up], 4 * b + 0.2, 0.012, S.duck, 1100); }
      let n = 0; T.pauses(P, v0, 0.35, 1.2, (a, z) => { if (n++ % 2) T.beep(a + 0.03, Math.min(0.2, z - a), 0.07); else [[76, -0.4], [71, 0.4], [67, 0]].forEach(([m, p]) => { tp(a + 0.02, m, 0.09, 0.07, p); if (z - a > 0.5) tp(a + 0.02 + b * 0.75, m + 1, 0.12, 0.08, p); }); });
      S.say(v0, 0, P.dur, { rev: 0.03, to: S.F('peaking', 3000, 0.8, S.vox, 2.5) });
      drums(out, out + 4 * b, S.hit, 1.1); riff[0].forEach(([x, m]) => S.bassgtr(out + x * b, m, b * 0.45, 0.9, S.hit)); [[0, 76], [0.75, 76], [1.5, 79], [2.5, 82], [3, 81], [3.5, 79]].forEach(([x, m]) => { tp(out + x * b, m, b * 0.4, 0.11, -0.35); tp(out + x * b, m - 5, b * 0.4, 0.08, 0.35); });
      const e = out + 4 * b; [76, 71, 67, 64].forEach((m, i) => tp(e, m, 0.3, 0.11, i % 2 ? 0.4 : -0.4)); S.brass(e, [40, 52, 59], 0.35, 0.07, S.hit, 2400); S.bassgtr(e, 28, 0.5, 0.9, S.hit); S.any('cr', 2, e, 0.2, S.hit); T.skid(e + 0.32, 0.85, 0.16); T.knock(e + 1.3, 0.9); // brakes, and a car door
    },
  },
  gossip: { // psst! tiptoes, finger snaps, and a crowd that can't believe it
    plan(P) { const b = 60 / 112, v0 = 0.85 + 3 * b, out = v0 + Math.ceil((P.dur + 0.1) / (2 * b)) * 2 * b; return { b, v0, out, dur: out + 4 * b + 2.6, duck: 0.45 }; },
    play(S, P, L) {
      const { b, v0, out } = L, T = tools(S), sw = 0.167 * b, walk = [[36, 39, 42, 43], [36, 39, 38, 37], [41, 44, 47, 48], [43, 41, 39, 38]], up = [[63, 67], [63, 67], [60, 68], [62, 65]];
      T.psst(0.03, 0.55, -0.5); T.psst(0.42, 0.55, 0.5);
      const steps = (t, i, to, bus, g) => walk[i % 4].forEach((m, x) => { const at = t + x * b; if (at > to - 0.02) return; S.pluck(at, m, 0.4, 0.62 * g, bus, -0.1); S.bassgtr(at, m - 12, 0.3, 0.42 * g, bus); if (x % 2) { S.snap(at, 0.3 * g, bus, 0.3); up[i % 4].forEach(n => S.pluck(at, n, 0.2, 0.26 * g, bus, 0.4)); } S.any('hh', 3, at + 0.5 * b + sw, 0.07 * g, S.pan(-0.4, bus)); });
      walk[0].slice(1).forEach((m, x) => { const at = 0.85 + x * b; S.pluck(at, m, 0.4, 0.62, S.hit, -0.1); S.bassgtr(at, m - 12, 0.3, 0.42, S.hit); if (x !== 1) S.snap(at, 0.3, S.hit, 0.3); }); [[0, 75], [0.5, 74], [1, 72], [1.5, 78]].forEach(([x, m]) => T.clarinet(0.85 + x * b + (x % 1 ? sw : 0), m, b * 0.32, 0.12, S.hit));
      for (let t = v0, i = 0; t < out - 0.02; t += 4 * b, i++) { steps(t, i, out, S.duck, 1); if (i % 2) [[2.5, 75], [3, 74], [3.5, 72]].forEach(([x, m]) => { if (t + x * b < out) S.mallet(t + x * b + (x % 1 ? sw : 0), m, 0.12, S.duck, -0.4); }); }
      let n = 0; T.pauses(P, v0, 0.4, 1.2, (a, z) => { if (z - a > 0.6 && n++ % 2 === 0) T.ooh(a + 0.02, Math.min(1, z - a), 0.12); else [72, 75, 78].forEach((m, k) => { if (0.14 * (k + 1) < z - a) T.clarinet(a + 0.02 + k * 0.14, m, 0.1, 0.09, S.hit); }); });
      S.say(v0, 0, P.dur, { rev: 0.03, gain: 1.05, to: S.F('highshelf', 6000, 0.7, S.vox, 2.5) });
      T.ooh(out, 1.5, 0.3); steps(out, 0, out + 2 * b, S.hit, 0.9); [[2, 79], [2.5, 78], [3, 75], [3.5, 74]].forEach(([x, m]) => T.clarinet(out + x * b + (x % 1 ? sw : 0), m, b * 0.34, 0.13, S.hit)); S.pluck(out + 2 * b, 43, 0.4, 0.6, S.hit); S.pluck(out + 3 * b, 41, 0.4, 0.6, S.hit); S.snap(out + 3 * b, 0.3, S.hit, 0.3);
      const e = out + 4 * b; T.clarinet(e, 72, 0.16, 0.15, S.hit); for (const m of [36, 48, 60, 63, 67]) S.pluck(e, m, 0.5, 0.5, S.hit); S.bassgtr(e, 24, 0.5, 0.7, S.hit); T.psst(e + 0.75, 0.3, 0); // and don't tell anyone
    },
  },
  luck: { // ringside bell, then the training scene of an old sports film
    plan(P) { const b = 60 / 116, v0 = 0.98 + 4 * b, out = v0 + Math.ceil((P.dur + 0.1) / (4 * b)) * 4 * b; return { b, v0, out, dur: out + 8 * b + 2.8, duck: 0.36 }; },
    play(S, P, L) {
      const { b, v0, out, dur } = L, T = tools(S), ch = [[38, [62, 66, 69, 74]], [33, [61, 64, 69, 73]], [35, [62, 66, 71, 74]], [31, [62, 67, 71, 74]]], syn = S.F('lowpass', 1500, 1.2, S.duck), syn2 = S.F('lowpass', 2400, 1.2, S.hit); // D A Bm G
      [0.03, 0.31, 0.59].forEach(t => { T.ding(t, 81, 1.5, 0.36); T.ding(t, 88.4, 0.9, 0.22); T.ding(t, 93.7, 0.4, 0.15); }); S.cheer(0.35, 2.6, 0.45);
      const drive = (from, to, bus, k, g) => { for (let t = from, i = 0; t < to - 0.02; t += 4 * b, i++) { const [r, c] = ch[i % 4], on = (x, f) => { if (t + x * b < to - 0.02) f(t + x * b); }; for (let x = 0; x < 4; x += 0.5) on(x, at => S.tick(at, r, b * 0.4, 0.17 * g, k, 1100)); for (let x = 0; x < 4; x += 0.25) on(x, at => S.tick(at, c[[0, 2, 3, 2][(x * 4) % 4]] + 12, b * 0.2, 0.035 * g, bus, 3000)); on(0, at => S.strings(at, [c[0], c[1], c[2]], Math.min(4 * b, to - at) + 0.2, 0.017 * g, bus, 2000));
        for (const x of [0, 2, 2.5]) on(x, at => S.any('hk', 3, at, 0.55 * g, bus)); for (const x of [1, 3]) on(x, at => { S.any('hs', 3, at, 0.3 * g, bus, { rev: 0.5 }); S.clap(at, 0.16 * g, bus); }); for (let x = 0; x < 4; x += 0.5) on(x, at => S.any('hh', 3, at, 0.13 * g, S.pan(0.3, bus))); } };
      for (let x = 0; x < 4; x += 0.5) S.tick(0.98 + x * b, 38, b * 0.4, 0.2, syn2, 1300); S.riser(0.98 + b, 3 * b, 0.09); S.strings(0.98, [62, 66, 69], 4 * b, 0.022, S.hit, 1700); for (let k = 0; k < 4; k++) S.any('hs', 3, 0.98 + (3 + k / 4) * b, 0.2 + k * 0.08, S.hit); S.any('hk', 3, 0.98, 0.7, S.hit);
      drive(v0, out, S.duck, syn, 1);
      T.pauses(P, v0, 0.4, 1.4, (a, z) => { S.brass(a + 0.02, [62, 69, 74], 0.13, 0.05, S.hit, 3600); S.brass(a + 0.02 + b / 2, [64, 69, 76], Math.min(0.4, z - a), 0.055, S.hit, 3600); });
      S.say(v0, 0, P.dur, { rev: 0.06, to: S.F('peaking', 3000, 0.8, S.vox, 2.5) });
      drive(out, out + 8 * b, S.hit, syn2, 1); S.any('cr', 2, out, 0.26, S.hit); const mel = [[0, 74, 1.4], [1.5, 76, 0.5], [2, 78, 1.9], [4, 76, 1.4], [5.5, 74, 0.5], [6, 73, 0.9], [7, 76, 0.9], [8, 78, 2.6]]; S.lead(mel.map(([x, m, d]) => [out + x * b, m, d * b]), 0.1, 0.085); mel.forEach(([x, m, d]) => S.brass(out + x * b, [m, m - 12], d * b * 0.9, 0.045, S.hit, 3800));
      const e = out + 8 * b; S.any('cr', 2, e, 0.3, S.hit); S.any('hk', 3, e, 0.8, S.hit); S.any('hs', 3, e, 0.45, S.hit, { rev: 0.5 }); S.strings(e, [50, 62, 66, 69, 74], 2.2, 0.03, S.hit, 3000); S.bassgtr(e, 26, 1.8, 0.9, S.hit); S.cheer(e - b, dur - e + b - 0.4, 1.1); [0.6, 0.85].forEach(x => { T.ding(e + x, 81, 1.2, 0.16); T.ding(e + x, 88.4, 0.8, 0.1); });
    },
  },
  newyear: { // the clock strikes, a rocket goes up, and everybody sings the old song (Auld Lang Syne, public domain)
    plan(P) { const b = 60 / 136, v0 = 1.85 + 2 * b, out = v0 + Math.ceil((P.dur + 0.1) / (2 * b)) * 2 * b; return { b, v0, out, dur: out + 12 * b + 3, duck: 0.29 }; },
    play(S, P, L) {
      const { b, v0, out, dur } = L, T = tools(S), tp = trumpeter(S), F = [29, [65, 69, 72]], C = [36, [64, 67, 70]], B = [34, [65, 70, 74]], F7 = [33, [63, 65, 69]], form = [[F, F], [C, C], [F, F7], [B, B], [F, F], [C, C], [B, C], [F, C]];
      const tune = [[[0, 65, 1.5], [1.5, 65, 0.5], [2, 65, 1], [3, 69, 1]], [[0, 67, 1.5], [1.5, 65, 0.5], [2, 67, 1], [3, 69, 1]], [[0, 65, 1.5], [1.5, 65, 0.5], [2, 69, 1], [3, 72, 1]], [[0, 74, 3], [3, 74, 1]], [[0, 72, 1.5], [1.5, 69, 0.5], [2, 69, 1], [3, 65, 1]], [[0, 67, 1.5], [1.5, 65, 0.5], [2, 67, 1], [3, 69, 1]], [[0, 65, 1.5], [1.5, 62, 0.5], [2, 62, 1], [3, 60, 1]], [[0, 65, 3], [3, 72, 1]]];
      T.toll(0.03, 65, 2.2, 0.3); T.toll(0.62, 65, 2.4, 0.33); T.rocket(1, 0.82, 0.13, -0.3); T.burst(1.85, 0.75, 0.1); S.cheer(1.8, 1.7, 0.75);
      const half = (t, [r, c], to, bus, g) => { const on = (x, f) => { if (t + x * b < to - 0.02) f(t + x * b); }; on(0, at => { S.bassgtr(at, r, 0.9 * b, 0.75 * g, bus); S.any('hk', 3, at, 0.42 * g, bus); }); on(1, at => { c.forEach(m => S.piano(at, m, 0.3, 0.13 * g, bus)); S.clap(at, 0.17 * g, bus); S.any('hs', 3, at, 0.13 * g, bus); }); on(1.5, at => c.forEach(m => S.piano(at, m, 0.2, 0.07 * g, bus))); for (let x = 0; x < 2; x += 0.5) on(x, at => S.any('hh', 3, at, (x % 1 ? 0.19 : 0.1) * g, S.pan(0.35, bus), { rate: 1.35 })); };
      half(1.85, F, v0, S.hit, 1);
      for (let t = v0, i = 0; t < out - 0.02; t += 4 * b, i++) { const q = i % 8; half(t, form[q][0], out, S.duck, 0.9); half(t + 2 * b, form[q][1], out, S.duck, 0.9); for (const [x, m] of tune[q]) if (t + x * b < out - 0.02) S.mallet(t + x * b, m + 12, 0.16, S.duck, 0.3); S.strings(t, form[q][0][1], Math.min(4 * b, out - t) + 0.15, 0.011, S.duck, 1500); }
      let n = 0; T.pauses(P, v0, 0.45, 1.6, (a, z) => { const p = n++ % 2 ? 0.6 : -0.6; T.rocket(a, Math.min(0.32, (z - a) * 0.6), 0.05, p); T.burst(a + Math.min(0.32, (z - a) * 0.6), 0.22, p); });
      S.say(v0, 0, P.dur, { rev: 0.06, to: S.F('peaking', 3000, 0.8, S.vox, 2.5) });
      for (const k of [4, 5, 6]) { const t = out + (k - 4) * 4 * b; half(t, form[k][0], dur, S.hit, 1.1); half(t + 2 * b, form[k][1], dur, S.hit, 1.1); S.choir(t, form[k][0][1], (k === 6 ? 2 : 4) * b, 0.05, S.hit); if (k === 6) S.choir(t + 2 * b, C[1], 2 * b, 0.05, S.hit); for (const [x, m, d] of tune[k]) { const low = { 72: 69, 69: 65, 65: k === 6 ? 62 : 60, 67: 64, 62: k === 6 && x > 1.8 ? 58 : 58, 60: 58 }[m]; tp(t + x * b, m + 12, d * b * 0.92, 0.1, -0.35); tp(t + x * b, low + 12, d * b * 0.92, 0.065, 0.35); S.mallet(t + x * b, m + 24, 0.09, S.hit, 0.3); } }
      T.rocket(out + 5 * b, 0.7, 0.05, 0.6); T.burst(out + 5 * b + 0.7, 0.35, 0.6); T.rocket(out + 12 * b - 0.75, 0.75, 0.09, -0.5);
      const e = out + 12 * b; S.choir(e, [53, 65, 69, 72, 77], 2.4, 0.09, S.hit); [77, 81, 84].forEach((m, i) => tp(e, m, 1.5, 0.09, (i - 1) * 0.4)); [41, 53, 65, 69, 72, 77].forEach(m => S.piano(e, m, 1.8, 0.14, S.hit)); S.bassgtr(e, 29, 1.7, 0.85, S.hit); S.any('cr', 2, e, 0.26, S.hit); T.burst(e, 0.7, -0.5); T.burst(e + 0.45, 0.45, 0.6); T.burst(e + 0.95, 0.4, -0.1); T.toll(e, 65, 2.6, 0.16); S.cheer(e - 2 * b, dur - e + 2 * b - 0.4, 1);
    },
  },
  joke: { // ba-dum tss! a silent-film piano, a studio audience and a very sad trombone
    plan(P) { const b = 0.29, v0 = 1.0 + 5 * b, out = v0 + Math.ceil((P.dur + 0.05) / (2 * b)) * 2 * b; return { b, v0, out, dur: out + 2.35 + 7 * b + 1.5, duck: 0.4 }; },
    play(S, P, L) {
      const { b, v0, out } = L, T = tools(S), ch = [[36, 31, [60, 64, 67]], [33, 40, [57, 61, 67]], [38, 33, [57, 60, 66]], [31, 38, [59, 65, 67]]], lick = [[[0.5, 76], [1, 79], [1.5, 84], [2.5, 81], [3, 79]], [[0, 76], [0.5, 73], [1.5, 76], [2.5, 79], [3, 81]], [[0, 78], [0.5, 81], [1.5, 84], [2.5, 81], [3, 78]], [[0, 77], [0.5, 79], [1.5, 83], [2.5, 79], [3, 74]]]; // C A7 D7 G7
      const sting = (t, g) => { S.any('hs', 3, t, 0.6 * g, S.hit); S.any('hk', 3, t + 0.15, 0.75 * g, S.hit, { rate: 1.7 }); S.any('hk', 3, t + 0.2, 0.3 * g, S.hit, { rate: 1.5 }); S.any('hk', 3, t + 0.42, 0.7 * g, S.hit); S.any('hs', 3, t + 0.42, 0.35 * g, S.hit); S.any('cr', 2, t + 0.42, 0.3 * g, S.hit); };
      const rag = (t, i, to, bus, g, tune) => { const [r, q, c] = ch[i % 4], on = (x, f) => { if (t + x * b < to - 0.02) f(t + x * b); }; for (const [x, m] of [[0, r], [2, q]]) on(x, at => { S.bassgtr(at, m, 0.8 * b, 0.62 * g, bus); S.piano(at, m + 12, 0.25, 0.14 * g, bus); }); for (const x of [1, 3]) on(x, at => { c.forEach(m => S.piano(at, m, 0.16, 0.12 * g, bus)); S.any('hh', 3, at, 0.16 * g, S.pan(0.35, bus), { rate: 1.3 }); T.clock(at, 1, 0.13 * g, bus); }); lick[i % 4].forEach(([x, m]) => on(x, at => { S.piano(at, m, 0.2, 0.15 * tune, bus); S.piano(at, m - 12, 0.2, 0.09 * tune, bus); })); };
      sting(0.03, 0.75); rag(1.0 + b, 3, v0, S.hit, 1, 1); T.slide(1.0 + b, 67, 86, 4 * b - 0.12, 0.09);
      for (let t = v0, i = 0; t < out - 0.02; t += 4 * b, i++) rag(t, i, out, S.duck, 0.95, 0.45);
      let n = 0; T.pauses(P, v0, 0.4, 1.3, (a, z) => { const k = n++ % 3; if (k === 0) T.boing(a + 0.02, 0.2); else if (k === 1) T.haha(a + 0.02, Math.min(1.1, z - a), 0.16); else T.slide(a + 0.02, 86, 67, Math.min(0.45, z - a), 0.07); });
      S.say(v0, 0, P.dur, { rev: 0.03, to: S.F('peaking', 3000, 0.8, S.vox, 2.5) });
      T.haha(out + 0.1, 2.6, 0.3); [[0.05, 58, 0.34], [0.43, 57, 0.34], [0.81, 56, 0.34], [1.19, 55, 1.05]].forEach(([x, m, d], i) => T.waah(out + x, m, d, 0.2, i === 3));
      const e = out + 2.35, B = [[0, 72], [1, 67], [1.5, 67], [2, 69], [3, 67]]; B.forEach(([x, m]) => { [m, m + 12, m - 12].forEach(k => S.piano(e + x * b, k, 0.22, 0.17, S.hit)); S.bassgtr(e + x * b, m - 36, 0.7 * b, 0.6, S.hit); S.any('hs', 3, e + x * b, 0.16, S.hit); }); // shave and a haircut...
      T.beep(e + 5 * b, 0.13, 0.13); [59, 71, 83].forEach(k => S.piano(e + 5 * b, k, 0.2, 0.17, S.hit)); [36, 48, 60, 64, 67, 72, 84].forEach(k => S.piano(e + 6 * b, k, 0.5, 0.15, S.hit)); T.beep(e + 6 * b, 0.2, 0.13); S.any('hk', 3, e + 6 * b, 0.6, S.hit); S.any('cr', 2, e + 6 * b, 0.24, S.hit); S.bassgtr(e + 6 * b, 24, 0.4, 0.8, S.hit); // ...two bits
    },
  },
  drama: { // soap opera: every pause is a scandal
    plan: steady(0.7, 2.6, 2, b => 4 * b + 4.3, 0.46),
    play(S, P, L) {
      const { b, v0, out, dur } = L, T = tools(S), ch = [[36, [48, 55, 60, 63]], [32, [48, 56, 60, 63]], [41, [53, 56, 60, 65]], [31, [50, 55, 59, 65]]]; // Cm Ab Fm G7
      const stab = (t, r, n, d, g) => { S.organ(t, [r, ...n], d, 0.045 * g, S.hit); S.strings(t, n.map(m => m + 12), d, 0.02 * g, S.hit, 3200); S.brass(t, n, Math.min(d, 1), 0.05 * g, S.hit, 2600); S.timp(t, r > 40 ? r - 5 : r + 2, 0.6 * g, S.hit); }, cm = [48, 55, 60, 63], dim = [54, 57, 60, 63];
      stab(0.03, 36, cm, 0.24, 0.9); stab(0.36, 36, cm, 0.24, 1); stab(0.72, 42, dim, 1.55, 1.3); T.ooh(0.95, 1.2, 0.26);
      each(v0, out, 4, b, (t, i, on, d) => { const [r, n] = ch[i % 4]; S.organ(t, n.slice(1), d, 0.014, S.duck); S.strings(t, [n[1] + 12, n[3] + 12], d + 0.2, 0.016, S.duck, 1700); for (const x of [0, 2]) on(x, at => S.cello(at, r, Math.min(2 * b, d) + 0.1, 0.07)); [1, 2, 3, 2, 1, 2, 3, 2].forEach((k, j) => on(j / 2, at => S.piano(at, n[k], 0.8, 0.1, S.duck))); });
      let k = 0; T.pauses(P, v0, 0.4, 1.3, (a, z) => { const q = k++ % 3; if (q === 2) T.ooh(a + 0.02, Math.min(1.1, z - a + 0.3), 0.16); else stab(a + 0.03, q ? 42 : 36, q ? dim : cm, Math.min(0.55, z - a), 0.65); });
      S.say(v0, 0, P.dur, { rev: 0.1, to: clear(S) });
      S.violin([[out, 79, 1.4 * b], [out + 1.5 * b, 80, 0.45 * b], [out + 2 * b, 79, 0.9 * b], [out + 3 * b, 75, 0.9 * b]], 0.13, S.hit); S.organ(out, [36, 48, 55, 60], 2 * b, 0.035, S.hit); S.organ(out + 2 * b, [31, 50, 55, 59], 2 * b, 0.045, S.hit); S.strings(out, [60, 63, 67], 2 * b, 0.018, S.hit, 2200); S.strings(out + 2 * b, [59, 62, 65], 2 * b, 0.024, S.hit, 2800); for (let x = 0; x < 9; x++) S.timp(out + 2 * b + x * b * 0.22, 43, 0.12 + x * 0.04, S.hit);
      const e = out + 4 * b; stab(e, 36, cm, 0.24, 1); stab(e + 0.33, 36, cm, 0.24, 1.1); stab(e + 0.7, 42, dim, 2.1, 1.5); S.any('cr', 2, e + 0.7, 0.2, S.hit); T.ooh(e + 0.95, 1.6, 0.34); T.clink(e + 2.5, 0.2, 0.5); T.clink(e + 2.57, 0.14, 0.4); // somebody drops a glass
    },
  },
  wild: { // here we see a very rare animal
    plan: steady(60 / 98, 2.9, 2, b => 8 * b + 3, 0.38),
    play(S, P, L) {
      const { b, v0, out, dur } = L, T = tools(S), ch = [[38, [62, 66, 69]], [35, [62, 66, 71]], [31, [62, 67, 71]], [33, [61, 64, 69]]], kal = [[0, 74], [0.5, 81], [1, 78], [1.75, 76], [2.5, 74], [3, 69], [3.5, 71]], R = rng(61); // D Bm G A
      const drum = (t, on, bus, g) => { for (const [x, m, v] of [[0, 50, 0.3], [0.75, 57, 0.15], [1.5, 57, 0.19], [2, 50, 0.24], [2.5, 62, 0.13], [3, 57, 0.18], [3.25, 57, 0.12], [3.5, 62, 0.16]]) on(x, at => T.bongo(at, m, v * g, bus)); for (let x = 0; x < 4; x += 0.5) on(x, at => T.puff(at, 0.05, (x % 1 ? 0.16 : 0.09) * g, 5600, 0.9, S.pan(0.4, bus))); };
      for (let t = 0.05; t < dur - 1; t += 0.5 + 1.1 * R()) T.bird(t, 1900 + 2600 * R(), 2 + Math.floor(3 * R()), (t < v0 || t > out ? 0.07 : 0.02) * (0.6 + 0.6 * R()), Math.round((R() * 1.6 - 0.8) * 4) / 4); for (let t = 0.1; t < dur - 1; t += 0.55) T.cricket(t, 5200, t < v0 || t > out ? 0.018 : 0.007, 0.7);
      T.elephant(0.55, 1.15, 0.3); T.monkey(0.05, 3, 0.3);
      each(v0 - 2 * b, v0, 2, b, (t, i, on) => { drum(t, on, S.hit, 1); S.strings(t, [62, 69], 2 * b, 0.018, S.hit, 1600); kal.slice(0, 4).forEach(([x, m]) => on(x, at => S.mallet(at, m, 0.3, S.hit, -0.2))); });
      each(v0, out, 4, b, (t, i, on, d) => { const [r, n] = ch[i % 4]; drum(t, on, S.duck, 1); S.strings(t, n, d + 0.25, 0.013, S.duck, 1500); S.bassgtr(t, r, Math.min(d, 1.8 * b), 0.6, S.duck); on(2.5, at => S.bassgtr(at, r, b, 0.45, S.duck)); kal.forEach(([x, m], j) => on(x, at => S.mallet(at, [m, m - (m === 81 || m === 76 || m === 69 ? 3 : 0), m === 81 ? 79 : m === 78 ? 79 : m === 76 ? 74 : m === 69 ? 67 : m, m === 74 ? 73 : m === 78 ? 76 : m === 71 ? 69 : m][i % 4], 0.17, S.duck, -0.2))); });
      let k = 0; T.pauses(P, v0, 0.42, 1.3, (a, z) => { const q = k++ % 3; if (q === 0) T.monkey(a + 0.02, Math.min(5, Math.floor((z - a) / 0.17)), 0.11, 0.5); else if (q === 1) T.elephant(a + 0.02, Math.min(0.8, z - a), 0.09, -0.6); else T.bird(a + 0.02, 2600, 5, 0.09, 0.4); });
      S.say(v0, 0, P.dur, { rev: 0.05, to: clear(S) });
      each(out, out + 8 * b, 4, b, (t, i, on) => { const [r, n] = i ? ch[2] : ch[0]; drum(t, on, S.hit, 1.2); S.taiko(t, 0.5, S.hit); S.taiko(t + 2.5 * b, 0.35, S.hit); S.strings(t, [r + 12, ...n], (i ? 2 : 4) * b, 0.024, S.hit, 2400); if (i) S.strings(t + 2 * b, [45, 61, 64, 69], 2 * b, 0.026, S.hit, 2600); S.bassgtr(t, r, 2 * b, 0.7, S.hit); });
      [[0, 69, 1.4], [1.5, 74, 0.5], [2, 78, 1.9], [4, 79, 1.4], [5.5, 78, 0.5], [6, 76, 0.95], [7, 73, 0.95]].forEach(([x, m, d]) => { S.brass(out + x * b, [m, m - 12], d * b, 0.06, S.hit, 2200); S.strings(out + x * b, [m + 12], d * b, 0.03, S.hit, 3200); });
      const e = out + 8 * b; S.strings(e, [38, 50, 62, 66, 69, 74], 2.5, 0.026, S.hit, 2400); S.brass(e, [62, 66, 74], 1.6, 0.05, S.hit, 2200); S.taiko(e, 0.8, S.hit); S.bassgtr(e, 26, 1.8, 0.8, S.hit); T.elephant(e + 0.4, 1.1, 0.2); T.monkey(e + 1.45, 5, 0.12);
    },
  },
  duel: { // high noon. somebody has something to say
    plan: steady(60 / 72, 3.35, 2, b => 6 * b + 4.4, 0.32),
    play(S, P, L) {
      const { b, v0, out, dur } = L, T = tools(S), gH = T.twang(S.hit), gD = T.twang(S.duck), ch = [[33, [57, 60, 64]], [29, [57, 60, 65]], [26, [57, 62, 65]], [28, [56, 59, 64]]]; // Am F Dm E
      T.wind(dur, 0.16); [[0.1, 76, 0.75], [0.88, 77, 0.2], [1.1, 76, 0.2], [1.32, 72, 0.3], [1.65, 69, 1]].forEach(([t, m, d]) => T.whistle(t, m, d, 0.17, S.hit)); [0.55, 1.2, 1.85, 2.5].forEach((t, i) => T.boot(t, 0.5 + i * 0.1)); S.nylon(2.5, [33, 45], 1.2, 0.5, gH); T.toll(2.5, 57, 2.4, 0.13);
      each(v0, out, 4, b, (t, i, on, d) => { const [r, n] = ch[i % 4]; [[0, r + 12], [0.75, r + 12], [1, n[0]], [1.5, n[2]], [2, r + 12], [2.75, n[1]], [3, n[2]], [3.5, n[1]]].forEach(([x, m]) => on(x, at => S.nylon(at, [m], 0.95, 0.33, gD))); S.bassgtr(t, r, Math.min(d, 2 * b), 0.55, T.low(S.duck, 900)); S.strings(t, [n[0] + 12, n[2] + 12], d + 0.2, 0.01, S.duck, 1400); on(2, at => S.choir(at, [n[0], n[2]], Math.min(2 * b, 1.6), 0.018, S.duck)); for (const [x, g] of [[0, 0.16], [1.5, 0.08], [1.75, 0.08], [2, 0.14], [3.5, 0.08], [3.75, 0.08]]) on(x, at => S.any('ms', 3, at, g, S.duck)); });
      let k = 0; T.pauses(P, v0, 0.42, 1.4, (a, z) => { const q = k++ % 3; if (q === 0) { [76, 77, 76, 72].forEach((m, j) => { if (j * 0.15 + 0.14 < z - a) T.whistle(a + j * 0.15, m, 0.15, 0.1, S.hit); }); } else if (q === 1) { T.boot(a + 0.04, 0.5); if (z - a > 0.75) T.boot(a + 0.5, 0.5); } else for (let x = 0; x < Math.min(0.7, z - a); x += 0.035) T.puff(a + x, 0.03, 0.11, 6200, 1.5, S.pan(-0.5, S.hit)); }); // the last one is a snake
      S.say(v0, 0, P.dur, { rev: 0.12, to: clear(S) });
      const tp = trumpeter(S); each(out, out + 6 * b, 2, b, (t, i, on) => { const [r, n] = [ch[0], ch[2], ch[3]][i]; for (let x = 0; x < 2; x += 0.25) if (x % 1 !== 0.25) on(x, at => { S.nylon(at, n, 0.3, x % 1 ? 0.13 : 0.22, gH); S.any('ms', 3, at, x % 1 ? 0.12 : 0.22, S.hit); }); S.bassgtr(t, r, 1.9 * b, 0.75, S.hit); S.choir(t, n, 2 * b, 0.05, S.hit); S.strings(t, [n[0] + 12, n[2] + 12], 2 * b, 0.02, S.hit, 2400); });
      [[0, 69, 0.7], [0.75, 71, 0.25], [1, 72, 0.9], [2, 74, 0.7], [2.75, 76, 0.25], [3, 77, 0.9], [4, 76, 1.9]].forEach(([x, m, d]) => { tp(out + x * b, m, d * b, 0.12, -0.25); tp(out + x * b, m - (m === 72 || m === 76 || m === 77 ? 3 : 4) - (m === 76 && d > 1 ? 2 : 0), d * b, 0.075, 0.3); });
      const e = out + 6 * b; T.shot(e + 0.75, 1); T.knock(e + 1.9, 0.7); [[2.3, 76, 0.4], [2.72, 72, 0.3], [3.05, 69, 1.1]].forEach(([x, m, d]) => T.whistle(e + x, m, d, 0.13, S.hit)); // silence, one shot, somebody falls
    },
  },
  missyou: { // after the beep: rain, a tape machine and a piano
    plan: steady(60 / 74, 2.75, 2, b => 8 * b + 3.6, 0.4),
    play(S, P, L) {
      const { b, v0, out, dur } = L, T = tools(S), sw = 0.09 * b, warm = S.F('lowpass', 1500, 0.6, S.duck), dust = S.F('lowpass', 2600, 0.5, S.duck), ch = [[33, [55, 60, 64, 67]], [29, [57, 60, 64, 67]], [36, [55, 59, 64, 67]], [31, [57, 59, 62, 67]]]; // Am7 Fmaj9 Cmaj7 G
      T.rain(dur, 1); S.crackle(dur, 1.4, S.hit); T.puff(0.03, 0.02, 0.5, 900, 0.7, S.hit); T.note(0.12, 83, 0.42, 0.14, S.hit); T.puff(0.6, 0.025, 0.35, 1100, 0.7, S.hit);
      [[0.95, 76], [1.35, 72], [1.75, 71], [2.15, 67]].forEach(([t, m]) => S.piano(t, m, 1.6, 0.3, S.hit)); S.piano(0.95, 57, 2, 0.2, S.hit); S.piano(1.75, 55, 1.6, 0.18, S.hit);
      each(v0, out, 4, b, (t, i, on, d) => { const [r, n] = ch[i % 4]; n.forEach((m, k) => S.epiano(t + k * 0.03, m, Math.min(d, 3.2), 0.13, warm)); on(2.5, at => n.slice(1).forEach(m => S.epiano(at, m, b, 0.07, warm))); for (const [x, l] of [[0, 1.6], [1.75, 0.5], [2.5, 1.2]]) on(x, at => S.bassgtr(at, r, l * b, 0.55, T.low(S.duck, 700)));
        if (i || out - v0 < 5) { on(0, at => S.any('hk', 3, at, 0.36, dust)); on(2.5, at => S.any('hk', 3, at, 0.28, dust)); for (const x of [1, 3]) on(x, at => S.any('hs', 3, at + 0.015, 0.2, dust, { rate: 0.9 })); for (let x = 0; x < 4; x += 0.5) on(x, at => S.any('hh', 3, at + (x % 1 ? sw : 0), 0.09, dust)); }
        [[0.5, 3], [1.5, 2], [3, 1]].forEach(([x, k]) => on(x, at => S.piano(at, n[k] + 12, 1.1, 0.08, S.duck))); });
      const sigh = [79, 76, 74, 72]; T.pauses(P, v0, 0.42, 1.2, (a, z) => { const n = Math.min(4, Math.floor((z - a) / 0.2)); for (let j = 0; j < n; j++) S.piano(a + 0.03 + j * 0.2, sigh[j], 0.9, 0.15, S.hit); });
      S.say(v0, 0, P.dur, { rev: 0.08, to: S.F('lowshelf', 200, 0.7, S.vox, 2) });
      [[0, 76, 1.4], [1.5, 79, 0.5], [2, 84, 1.9], [4, 83, 1.4], [5.5, 79, 0.5], [6, 76, 1], [7, 74, 1]].forEach(([x, m, d]) => { S.piano(out + x * b, m, Math.min(3, d * b + 0.7), 0.26, S.hit); }); [[0, 1], [4, 2], [6, 3]].forEach(([x, j]) => { const [r, n] = ch[j]; n.forEach((m, k) => S.piano(out + (x + k * 0.5) * b, m, 1.6, 0.13, S.hit)); S.cello(out + x * b, r + 12, (x ? 2 : 4) * b, 0.09, S.hit); });
      const e = out + 8 * b; [45, 52, 60, 64, 67].forEach((m, k) => S.piano(e + k * 0.12, m, 2.8, 0.16, S.hit)); S.cello(e, 45, 2.6, 0.08, S.hit); T.note(e + 2.3, 83, 0.4, 0.07, S.hit); T.puff(e + 2.75, 0.025, 0.3, 1100, 0.7, S.hit);
    },
  },
  friday: { // five o'clock: out of the office, straight to the beach
    plan: steady(60 / 172, 1.75 + 240 / 172, 4, b => 16 * b + 2.4, 0.34),
    play(S, P, L) {
      const { b, v0, out, dur } = L, T = tools(S), gH = T.twang(S.hit), gD = T.twang(S.duck), ch = [[28, 52, [59, 64, 67]], [31, 55, [59, 62, 67]], [33, 57, [61, 64, 69]], [35, 59, [63, 66, 71]]]; // Em G A B
      [0.05, 0.32, 0.59].forEach((t, i) => T.clock(t, i % 2, 1.3, S.hit)); T.steam(0.86, 0.85, 0.2); S.cheer(1.2, 1.9, 0.7);
      const surf = (on, bus, g) => { for (const x of [0, 2.5]) on(x, at => S.any('hk', 3, at, 0.5 * g, bus)); for (const x of [1, 1.5, 3]) on(x, at => S.any('hs', 3, at, (x === 1.5 ? 0.2 : 0.27) * g, bus)); for (let x = 0; x < 4; x++) on(x, at => S.any('hh', 3, at, 0.17 * g, S.pan(0.35, bus))); };
      const gtr = (on, r, bus, g) => { for (let x = 0; x < 4; x += 0.5) on(x, at => S.nylon(at, [r + (x === 1.5 || x === 3.5 ? 7 : x === 3 ? 10 : 0)], 0.17, 0.3 * g, bus)); };
      each(v0 - 4 * b, v0, 4, b, (t, i, on) => { surf(on, S.hit, 1); gtr(on, 52, gH, 1.2); S.bassgtr(t, 28, 3.6 * b, 0.8, S.hit); });
      each(v0, out, 8, b, (t, i, on) => { const [r, g, n] = ch[i % 4]; for (const q of [0, 4]) { const o2 = (x, f) => on(x + q, f); surf(o2, S.duck, 0.95); gtr(o2, g, gD, 0.6); for (const [x, m] of [[0, r], [1, r], [2, r + 7], [3, r]]) o2(x, at => S.bassgtr(at, m > 38 ? m - 12 : m, 0.9 * b, 0.6, S.duck)); o2(1, at => S.nylon(at, n, 0.14, 0.14, gD)); o2(3, at => S.nylon(at, n, 0.14, 0.14, gD)); } });
      T.pauses(P, v0, 0.38, 1.2, (a, z) => { const n = Math.min(8, Math.floor((z - a) / 0.075)); for (let j = 0; j < n; j++) S.nylon(a + 0.02 + j * 0.075, [[76, 76, 75, 75, 74, 74, 71, 71][j]], 0.1, 0.4, gH); });
      S.say(v0, 0, P.dur, { rev: 0.05, to: clear(S) });
      each(out, out + 16 * b, 4, b, (t, i, on) => { const [r, g, n] = [ch[0], ch[1], ch[2], ch[3]][i]; surf(on, S.hit, 1.15); for (let x = 0; x < 4; x++) on(x, at => S.bassgtr(at, r, 0.9 * b, 0.75, S.hit)); for (const x of [1, 3]) on(x, at => S.nylon(at, n, 0.16, 0.2, gH)); });
      [[0, 76, 1.5], [1.5, 79, 1.5], [3, 76, 1], [4, 74, 1.5], [5.5, 71, 2.5], [8, 73, 1.5], [9.5, 76, 1.5], [11, 73, 1], [12, 71, 1.5], [13.5, 75, 1.5], [15, 78, 1]].forEach(([x, m, d]) => { for (let y = 0; y < d - 0.01; y += 0.25) S.nylon(out + (x + y) * b, [m, m - 12], 0.13, y ? 0.34 : 0.46, gH); }); // tremolo picking
      const e = out + 16 * b; S.nylon(e, [40, 52, 59, 64, 67, 71, 76], 1.2, 0.45, gH); S.bassgtr(e, 28, 1.4, 0.9, S.hit); S.any('hk', 3, e, 0.7, S.hit); S.any('cr', 2, e, 0.28, S.hit); S.cheer(e - 4 * b, dur - e + 4 * b - 0.3, 1); T.steam(e + 0.55, 0.5, 0.08);
    },
  },
  eat: { // the bell, the pan, and a tarantella that can't slow down
    plan: steady(0.152, 1.3 + 12 * 0.152, 6, () => 6.8, 0.42),
    play(S, P, L) {
      const { b, v0, out, dur } = L, T = tools(S), Am = [33, [57, 60, 64]], E = [28, [56, 59, 64]], Dm = [38, [57, 62, 65]], form = [Am, Am, E, E, E, E, Am, Am, Dm, Am, E, Am], tune = [[76, 77, 76, 72, 74, 76], [69, 0, 69, 69, 71, 72], [74, 76, 74, 71, 72, 74], [68, 0, 68, 68, 69, 71], [71, 72, 74, 76, 74, 72], [71, 0, 68, 64, 68, 71], [72, 74, 72, 69, 71, 72], [76, 0, 76, 76, 0, 0], [77, 76, 77, 74, 76, 77], [76, 74, 72, 69, 72, 76], [74, 72, 71, 68, 71, 74], [69, 0, 76, 69, 0, 0]];
      for (let k = 0; k < 7; k++) T.ding(0.03 + k * 0.115, 84, 0.8, 0.22 + (k % 2) * 0.05, k % 2 ? 0.2 : -0.2); T.puff(0.75, 1.9, 0.09, 6200, 0.5, S.pan(-0.4, S.hit), [[0, 0], [0.04, 0.16], [0.5, 0.09], [1.9, 0]]); S.grains(0.78, 1.8, x => 60 * (1 - x), R => ({ amp: 0.05 + 0.2 * R() ** 2, f: 2500 + 4500 * R(), ms: 0.5 + R() }), 0.3, S.hit);
      const mand = (t, m, d, g, bus) => { if (!m) return; for (let x = 0; x < d - 0.02; x += 0.07) S.pluck(t + x, m, 0.13, g * (x ? 0.75 : 1), bus, 0.3); }, comp = (t, [r, n], e, bus, g) => { S.bassgtr(t, r, 1.8 * e, 0.7 * g, bus); S.bassgtr(t + 3 * e, r > 32 ? r - 5 : r + 7, 1.8 * e, 0.6 * g, bus); for (const x of [1, 2, 4, 5]) T.accordion(t + x * e, n, 0.6 * e, 0.02 * g, bus); for (const x of [0, 3]) { S.any('hh', 3, t + x * e, 0.23 * g, S.pan(-0.35, bus), { rate: 1.3 }); S.clap(t + x * e, 0.08 * g, bus); } for (const x of [1, 2, 4, 5]) S.any('hh', 3, t + x * e, 0.1 * g, S.pan(-0.35, bus), { rate: 1.45 }); };
      [6, 7].forEach((k, i) => { const t = 1.3 + i * 6 * b; comp(t, form[k], b, S.hit, 1); tune[k].forEach((m, x) => mand(t + x * b, m, k === 7 && x === 4 ? 0 : b, 0.42, S.hit)); });
      each(v0, out, 6, b, (t, i, on) => { const k = i % 12; comp(t, form[k], b, S.duck, 0.95); tune[k].forEach((m, x) => { if (m) on(x, at => S.pluck(at, m, 0.14, 0.17, S.duck, 0.3)); }); });
      let q = 0; T.pauses(P, v0, 0.38, 1.3, (a, z) => { if (q++ % 2) { T.clink(a + 0.03, 0.14, -0.4); T.clink(a + 0.2, 0.1, 0.5); } else for (let x = 0; x < Math.min(0.6, z - a); x += 0.07) S.pluck(a + 0.02 + x, x < 0.3 ? 76 : 81, 0.12, 0.4, S.hit, 0.3); });
      S.say(v0, 0, P.dur, { rev: 0.04, to: clear(S) });
      let t = out, e = b * 0.97; [8, 9, 10, 11, 8, 9, 10].forEach((k, i) => { comp(t, form[k], e, S.hit, 1.05); let y = t; tune[k].forEach(m => { mand(y, m, e, 0.4, S.hit); if (i > 2 && m) T.accordion(y, [m], e * 0.9, 0.05, S.hit); y += e; }); t = y; e *= 0.92; }); // faster and faster
      for (const x of [0, 0.3]) { S.bassgtr(t + x, x ? 33 : 28, x ? 1 : 0.2, 0.9, S.hit); T.accordion(t + x, x ? [57, 60, 64, 69, 76] : [56, 59, 64, 71], x ? 0.6 : 0.18, 0.05, S.hit); S.nylon(t + x, x ? [45, 57, 60, 64, 69] : [40, 56, 59, 64], x ? 1.1 : 0.2, 0.4, S.hit); S.clap(t + x, 0.4, S.hit); } S.any('cr', 2, t + 0.3, 0.2, S.hit); T.clink(t + 0.75, 0.2, -0.3); T.clink(t + 0.95, 0.15, 0.4); S.cheer(t + 0.3, Math.max(0.6, dur - t - 0.6), 0.6);
    },
  },
  getwell: { // the monitor beeps, and the beep turns out to be a holiday
    plan: steady(60 / 82, 0.05 + 5 * 60 / 82, 2, b => 8 * b + 2.5, 0.38),
    play(S, P, L) {
      const { b, v0, out, dur } = L, T = tools(S), ch = [[36, [60, 64, 67], [55, 60, 64]], [31, [59, 62, 67], [55, 59, 62]], [33, [60, 64, 69], [57, 60, 64]], [29, [60, 65, 69], [57, 60, 65]]]; // C G Am F
      const blip = (t, g, m = 84) => T.note(t, m, 0.1, g, S.hit); [0, 1, 2].forEach(k => blip(0.05 + k * b, 0.3)); [3, 4].forEach(k => blip(0.05 + k * b, 0.18));
      const riddim = (on, [r, n, o], i, bus, g) => { for (let x = 0; x < 4; x++) { on(x + 0.5, at => { n.forEach((m, k) => S.pluck(at + k * 0.006, m, 0.12, 0.3 * g, bus, -0.4)); n.forEach(m => S.piano(at, m, 0.13, 0.08 * g, bus)); }); on(x + 0.33, at => T.hammond(at, o, 0.09, 0.024 * g, bus)); on(x + 0.67, at => T.hammond(at, o, 0.09, 0.018 * g, bus)); }
        for (const [x, m, d] of [[0, r, 0.7], [0.75, r, 0.3], [1.5, r + 4 + (i % 4 === 2 ? -1 : 0), 0.4], [2, r + 7 > 40 ? r - 5 : r + 7, 0.7], [3, r, 0.4], [3.5, r + 2, 0.4]]) on(x, at => S.bassgtr(at, m, d * b, 0.75 * g, T.low(bus, 900))); on(1, at => { S.any('hk', 3, at, 0.45 * g, bus); S.any('hs', 3, at, 0.17 * g, bus); }); on(3, at => { S.any('hk', 3, at, 0.45 * g, bus); S.any('hs', 3, at, 0.2 * g, bus); }); for (let x = 0; x < 4; x += 0.5) on(x + (x % 1 ? 0.08 : 0), at => S.any('hh', 3, at, (x % 1 ? 0.15 : 0.08) * g, S.pan(0.35, bus))); };
      each(0.05 + 2 * b, v0, 4, b, (t, i, on) => riddim(on, ch[0], 0, S.hit, 1)); for (let k = 0; k < 5; k++) S.any('hs', 3, 0.05 + (1.4 + k * 0.12) * b, 0.12 + k * 0.05, S.hit, { rate: 1.3 });
      each(v0, out, 4, b, (t, i, on) => { riddim(on, ch[i % 4], i, S.duck, 1); on(0, at => T.note(at, 84, 0.08, 0.035, S.duck)); on(2, at => T.note(at, 84, 0.08, 0.035, S.duck)); [[1, 2], [1.5, 1], [2.5, 2]].forEach(([x, k]) => on(x, at => S.mallet(at, ch[i % 4][1][k] + 12, 0.09, S.duck, 0.4))); });
      T.pauses(P, v0, 0.42, 1.2, (a, z) => { const n = Math.min(4, Math.floor((z - a) / 0.16)); for (let j = 0; j < n; j++) S.mallet(a + 0.03 + j * 0.16, [79, 81, 84, 88][j], 0.24, S.hit, 0.3); });
      S.say(v0, 0, P.dur, { rev: 0.05, to: clear(S) });
      const tp = trumpeter(S); each(out, out + 8 * b, 2, b, (t, i, on) => riddim(on, [ch[0], ch[3], ch[1], ch[0]][i], i, S.hit, 1.05)); [[0, 76, 0.9], [1, 79, 0.45], [1.5, 84, 0.9], [2.5, 81, 0.45], [3, 77, 0.9], [4, 79, 0.45], [4.5, 83, 0.9], [5.5, 79, 0.45], [6, 76, 0.45], [6.5, 79, 0.45], [7, 84, 0.9]].forEach(([x, m, d]) => { S.mallet(out + x * b, m, 0.32, S.hit, 0.2); tp(out + x * b, m - 12, d * b, 0.08, -0.35); });
      const e = out + 8 * b; [48, 60, 64, 67, 72].forEach(m => S.piano(e, m, 1.6, 0.16, S.hit)); T.hammond(e, [60, 64, 67, 72], 1.6, 0.045, S.hit, true); S.bassgtr(e, 24, 1.6, 0.85, S.hit); S.any('cr', 2, e, 0.2, S.hit); S.mallet(e, 88, 0.25, S.hit, 0.2); blip(e + 0.85, 0.12); blip(e + 1.1, 0.12, 88); blip(e + 1.35, 0.12, 91);
    },
  },
  goal: { // the whistle, the net, sixty thousand people and a samba band
    plan: steady(60 / 116, 2.75, 2, b => 8 * b + 3, 0.34),
    play(S, P, L) {
      const { b, v0, out, dur } = L, T = tools(S), tp = trumpeter(S), ch = [[36, [60, 64, 67]], [33, [61, 64, 67]], [38, [60, 65, 69]], [31, [59, 65, 67]]]; // C A7 Dm G7
      T.ref(0.03, 0.34, 0.16); T.puff(0.42, 0.1, 0.8, 260, 0.6, S.hit); T.roar(0.45, 3, 0.42); S.choir(0.5, [57, 60, 64, 69], 1.7, 0.09, S.hit); S.cheer(0.6, 2.4, 0.9); T.beep(1.3, 0.12, 0.05); T.beep(1.5, 0.3, 0.05);
      const samba = (on, len, bus, g) => { for (let x = 0; x < len; x += 1) on(x, at => { if (x % 2) S.taiko(at, 0.5 * g, bus); else S.any('hk', 3, at, 0.3 * g, bus); }); for (let x = 0; x < len; x += 0.25) on(x + (x % 0.5 ? 0.02 : 0), at => { S.any('hh', 3, at, [0.17, 0.07, 0.09, 0.14][(x * 4) % 4] * g, S.pan(0.4, bus), { rate: 1.2 }); S.any('ms', 3, at, [0.12, 0.05, 0.06, 0.12][(x * 4) % 4] * g, S.pan(-0.3, bus), { rate: 1.15 }); }); for (const x of [0, 0.5, 0.75, 1.25, 1.75, 2, 2.5, 3, 3.25, 3.75]) if (x < len) on(x, at => T.bongo(at, 79, 0.1 * g, bus)); for (const [x, m] of [[0, 91], [0.5, 91], [1, 86], [1.75, 86], [2.5, 91], [3, 86], [3.5, 86]]) if (x < len) on(x, at => S.mallet(at, m, 0.07 * g, bus, 0.5)); };
      each(v0 - 2 * b, v0, 2, b, (t, i, on) => samba(on, 2, S.hit, 1.1));
      each(v0, out, 4, b, (t, i, on) => { const [r, n] = ch[i % 4]; samba(on, 4, S.duck, 0.95); for (const [x, m] of [[0, r], [1.5, r], [2, r > 34 ? r - 5 : r + 7], [3.5, r]]) on(x, at => S.bassgtr(at, m, 0.6 * b, 0.6, S.duck)); for (const x of [0.25, 0.75, 1.5, 2.25, 3]) on(x, at => { n.forEach((m, k) => S.pluck(at + k * 0.005, m + 12, 0.13, 0.15, S.duck, -0.4)); }); });
      let k = 0; T.pauses(P, v0, 0.38, 1.2, (a, z) => { if (k++ % 2) { T.roar(a, Math.min(1.1, z - a + 0.3), 0.14); } else [0, 0.13, 0.26].forEach(x => { if (x + 0.1 < z - a) T.ref(a + 0.02 + x, x === 0.26 ? 0.2 : 0.09, 0.05); }); });
      S.say(v0, 0, P.dur, { rev: 0.06, to: clear(S) });
      each(out, out + 8 * b, 4, b, (t, i, on) => { samba(on, 4, S.hit, 1.15); const [r, n] = i ? ch[2] : ch[0], [r2, n2] = i ? ch[3] : ch[1]; S.bassgtr(t, r, 1.8 * b, 0.75, S.hit); S.bassgtr(t + 2 * b, r2, 1.8 * b, 0.75, S.hit); }); [[0, 67, 0.9], [1, 72, 0.45], [1.5, 76, 0.9], [2.5, 74, 0.45], [3, 73, 0.9], [4, 74, 0.9], [5, 77, 0.45], [5.5, 74, 0.9], [6.5, 71, 0.45], [7, 74, 0.9]].forEach(([x, m, d]) => { S.choir(out + x * b, [m - 12, m], d * b, 0.1, S.hit); tp(out + x * b, m, d * b, 0.08, 0.3); });
      const e = out + 8 * b; S.choir(e, [48, 60, 64, 67, 72], 2, 0.1, S.hit); [72, 76, 79].forEach((m, i) => tp(e, m, 1.1, 0.1, (i - 1) * 0.4)); S.bassgtr(e, 24, 1.5, 0.85, S.hit); S.any('cr', 2, e, 0.25, S.hit); S.taiko(e, 0.8, S.hit); T.roar(out + 4 * b, dur - out - 4 * b - 0.3, 0.32); S.cheer(e - b, dur - e + b - 0.4, 1); T.ref(e + 0.9, 0.14, 0.12); T.ref(e + 1.12, 0.14, 0.12); T.ref(e + 1.34, 0.55, 0.12);
    },
  },
  secret: { // for your ears only. this message will destroy itself
    plan: steady(60 / 96, 2.9, 2, () => 5.6, 0.4),
    play(S, P, L) {
      const { b, v0, out, dur } = L, T = tools(S), ch = [[38, [62, 65, 69, 73]], [38, [62, 65, 70, 74]], [34, [62, 65, 69, 74]], [33, [61, 64, 67, 70]]], low = T.low(S.duck, 1100); // Dm(maj7) Bb/D Bbmaj7 A7b9
      T.radio(0.03, 0.8, 0.3); T.chip(0.08, 74, 0.7, 0.03, S.hit, 'sine', 96); [0.9, 1.0, 1.1, 1.24, 1.47, 1.6].forEach((t, i) => T.note(t, 81, i === 3 || i === 5 ? 0.18 : 0.06, 0.2, S.hit)); for (let k = 0; k < 9; k++) if (k !== 5) T.clock(1.85 + k * 0.095, (k * 3) % 2, 0.9, S.hit); T.ding(2.72, 98, 0.6, 0.12, 0.4);
      each(v0 - 2 * b, v0, 2, b, (t, i, on) => { for (const x of [0, 0.5, 1, 1.5]) on(x, at => S.bassgtr(at, 38, 0.3 * b, 0.5 + x * 0.15, S.hit)); });
      each(v0, out, 4, b, (t, i, on, d) => { const [r, n] = ch[i % 4]; for (let x = 0; x < 4; x += 0.5) on(x, at => S.bassgtr(at, x === 3.5 ? r + 1 : x === 1.5 ? r + (r > 36 ? -5 : 7) : r, 0.36 * b, x % 1 ? 0.45 : 0.62, low)); S.strings(t, [n[0], n[3]], d + 0.2, 0.012, S.duck, 1100); [[0.5, 3], [1, 2], [1.75, 1], [2.5, 3], [3.25, 0]].forEach(([x, k]) => on(x, at => S.pluck(at, n[k] + 12, 0.5, 0.2, S.duck, 0.45))); for (let x = 0; x < 4; x += 0.25) on(x, at => S.any('hh', 3, at, x % 1 ? 0.045 : 0.11, S.pan(-0.4, S.duck), { rate: 1.3 })); for (const [x, m, g] of [[0, 55, 0.17], [1.5, 62, 0.1], [2, 55, 0.14], [2.75, 62, 0.1], [3.5, 67, 0.09]]) on(x, at => T.bongo(at, m, g, S.duck)); on(2, at => S.any('hs', 3, at, 0.09, S.duck, { rev: 0.5 })); });
      let k = 0; T.pauses(P, v0, 0.4, 1.3, (a, z) => { if (k++ % 2) [0, 0.09, 0.18, 0.3].forEach((x, j) => { if (x + 0.1 < z - a) T.note(a + 0.03 + x, 81, j === 3 ? 0.14 : 0.05, 0.07, S.hit); }); else for (let j = 0; j < Math.min(7, (z - a) / 0.085 - 1); j++) T.clock(a + 0.02 + j * 0.085, j % 2, 0.3, S.hit); });
      S.say(v0, 0, P.dur, { rev: 0.05, to: clear(S) });
      S.strings(out, [50, 57, 62, 65, 69], 2.35, 0.022, S.hit, 1700); S.strings(out + 1.1, [70, 73], 1.25, 0.02, S.hit, 2600); S.bassgtr(out, 38, 1.9, 0.7, S.hit); let x = 0, gap = 0.42; while (x < 2.28) { T.note(out + 0.05 + x, 84 + Math.floor(x * 2.2), Math.min(0.09, gap * 0.6), 0.14, S.hit); x += gap; gap = Math.max(0.06, gap * 0.8); } S.riser(out + 1, 1.36, 0.14); // three, two, one
      const e = out + 2.4; S.boom(e, 1, S.hit); T.burst(e, 0.8, -0.2); T.thunder(e, 2.2, 0.5); T.puff(e + 0.25, 2.3, 0.05, 6000, 0.5, S.hit, [[0, 0], [0.2, 0.07], [2.3, 0]]); T.coins(e + 0.75, 3, 0.05); [[1.75, 62], [1.9, 65], [2.05, 69], [2.2, 73]].forEach(([y, m]) => S.mallet(e + y, m, 0.22, S.hit, 0.2));
    },
  },
  spooky: { // the door opens by itself
    plan: steady(0.44, 3.1, 3, b => 6 * b + 5, 0.38),
    play(S, P, L) {
      const { b, v0, out, dur } = L, T = tools(S), box = S.G(1, S.duck), ch = [[36, [60, 63, 67]], [36, [60, 63, 68]], [35, [59, 62, 68]], [36, [60, 63, 67]], [41, [60, 65, 68]], [36, [60, 63, 67]], [38, [60, 66, 69]], [31, [59, 65, 67]]], tune = [[79, 84, 87], [86, 84, 80], [83, 80, 77], [79, 0, 75], [80, 84, 89], [87, 84, 79], [78, 81, 84], [83, 79, 0]]; box.connect(S.G(0.5, S.hallUnder));
      T.wind(dur, 0.1); T.thunder(0.05, 2.2, 0.75); T.creak(0.85, 1.3, 1.6); T.ghost(1.6, 75, 1.3, 0.08); S.organ(2.15, [36, 48, 51, 54, 57], 0.85, 0.05, S.hit);
      each(v0, out, 3, b, (t, i, on, d) => { const [r, n] = ch[i % 8]; S.cello(t, r + 12, d + 0.1, 0.05); S.organ(t, [n[0], n[1], n[2]], d, 0.009, S.duck); for (const x of [1, 2]) on(x, at => n.forEach(m => S.pluck(at, m, 0.25, 0.14, S.duck, -0.3))); tune[i % 8].forEach((m, x) => { if (m) on(x, at => S.mallet(at, m, 0.17, box, 0.25)); }); });
      let k = 0; T.pauses(P, v0, 0.42, 1.4, (a, z) => { const q = k++ % 3, d = Math.min(1.2, z - a + 0.2); if (q === 0) T.ghost(a, 79, d, 0.07, S.hit, -0.5); else if (q === 1) T.creak(a, d, 0.9); else T.knock(a + 0.05, 0.7), T.knock(a + 0.25, 0.6); });
      S.say(v0, 0, P.dur, { rev: 0.2, to: S.F('lowshelf', 200, 0.7, S.vox, 2) });
      [[0, 84, 1.9], [2, 87, 0.95], [3, 86, 0.95], [4, 83, 1.95]].forEach(([x, m, d]) => T.ghost(out + x * b, m - 12, d * b + 0.1, 0.12)); S.organ(out, [36, 60, 63, 67], 3 * b, 0.04, S.hit); S.organ(out + 3 * b, [31, 59, 62, 65], 3 * b, 0.05, S.hit); for (let x = 0; x < 6; x++) S.mallet(out + x * b, [84, 87, 91, 89, 86, 83][x], 0.16, S.hit, 0.3);
      const e = out + 6 * b; S.organ(e, [24, 36, 48, 51, 54, 57, 60], 2.6, 0.055, S.hit); T.thunder(e, 3.4, 0.7); T.evil(e + 0.55, 7, 0.55); T.knock(e + 2.95, 1.2); T.puff(e + 2.95, 0.2, 0.7, 240, 0.6, S.hit); // the door again
    },
  },
  mom: { // two heartbeats and a waltz
    plan: steady(0.5, 3.0, 3, b => 12 * b + 3.7, 0.4),
    play(S, P, L) {
      const { b, v0, out, dur } = L, T = tools(S), ch = [[31, [55, 59, 62, 67]], [35, [54, 59, 62, 66]], [36, [55, 60, 64, 67]], [38, [54, 57, 60, 66]], [28, [55, 59, 64, 67]], [33, [57, 60, 64, 67]], [36, [55, 60, 64, 69]], [38, [54, 57, 62, 66]]], gtr = S.G(1, S.duck), H = S.G(1, S.hit); gtr.connect(S.G(0.2, S.hallUnder)); H.connect(S.G(0.25, S.hall)); // G Bm C D7 Em Am C D
      T.heart(0.05, 0.9); T.heart(0.85, 0.9); [43, 50, 55, 59, 62, 67, 71, 74, 79].forEach((m, k) => S.nylon(1.5 + k * 0.075, [m], 1.4, 0.3, H)); S.strings(1.5, [55, 62, 67, 71], 1.6, 0.02, S.hit, 1500); S.mallet(2.2, 83, 0.16, S.hit, 0.3); S.mallet(2.6, 86, 0.14, S.hit, 0.3);
      each(v0, out, 3, b, (t, i, on, d) => { const [r, n] = ch[i % 8]; S.bassgtr(t, r, Math.min(d, 2.6 * b), 0.5, T.low(S.duck, 900)); [[0, 0], [0.5, 1], [1, 2], [1.5, 3], [2, 2], [2.5, 1]].forEach(([x, k]) => on(x, at => S.nylon(at, [n[k]], 0.9, x ? 0.22 : 0.32, gtr))); for (const x of [1, 2]) on(x, at => S.piano(at, n[3], 0.5, 0.07, S.duck)); S.strings(t, [n[0], n[2], n[3]], d + 0.3, 0.013, S.duck, 1300); if (i % 2) on(2, at => S.mallet(at, n[3] + 12, 0.1, S.duck, 0.4)); });
      T.pauses(P, v0, 0.42, 1.2, (a, z) => { const n = Math.min(4, Math.floor((z - a) / 0.18)); for (let j = 0; j < n; j++) { S.piano(a + 0.03 + j * 0.18, [74, 79, 83, 86][j], 0.9, 0.16, S.hit); } });
      S.say(v0, 0, P.dur, { rev: 0.07, to: S.F('lowshelf', 200, 0.7, S.vox, 2) });
      [[0, 0], [3, 4], [6, 2], [9, 3]].forEach(([x, j]) => { const [r, n] = ch[j], t = out + x * b; S.bassgtr(t, r, 2.6 * b, 0.6, S.hit); [0, 1, 2, 3, 2, 1].forEach((k, y) => S.nylon(t + y * b / 2, [n[k]], 0.95, 0.27, H)); S.strings(t, [n[0], n[2], n[3]], 3 * b + 0.2, 0.021, S.hit, 1900); }); [[0, 74, 2], [2, 79, 1], [3, 83, 2], [5, 81, 0.5], [5.5, 79, 0.5], [6, 76, 2], [8, 79, 1], [9, 78, 1.5], [10.5, 76, 0.5], [11, 74, 1]].forEach(([x, m, d]) => { S.piano(out + x * b, m, d * b + 0.6, 0.25, S.hit); S.strings(out + x * b, [m], d * b, 0.022, S.hit, 2800); });
      const e = out + 12 * b; [43, 50, 59, 62, 67, 71, 79].forEach((m, k) => S.nylon(e + k * 0.06, [m], 2.2, 0.3, H)); [55, 67, 71, 79].forEach(m => S.piano(e, m, 2.4, 0.15, S.hit)); S.strings(e, [55, 59, 62, 67, 79], 2.6, 0.018, S.hit, 1800); S.bassgtr(e, 31, 1.8, 0.6, S.hit); S.mallet(e + 0.5, 91, 0.12, S.hit, 0.3); T.heart(e + 1.6, 0.75); T.heart(e + 2.4, 0.55);
    },
  },
  baby: { // a rattle, a giggle, and the first tune everybody learns (an old folk melody, public domain)
    plan: steady(60 / 126, 2.7, 4, b => 8 * b + 3, 0.4),
    play(S, P, L) {
      const { b, v0, out, dur } = L, T = tools(S), C = [36, [60, 64, 67]], F = [29, [60, 65, 69]], G = [31, [59, 62, 67]], form = [[C, C], [F, C], [F, C], [G, C], [C, F], [C, G], [C, F], [C, G]], tune = [[72, 72, 79, 79], [81, 81, 79, 0], [77, 77, 76, 76], [74, 74, 72, 0], [79, 79, 77, 77], [76, 76, 74, 0], [79, 79, 77, 77], [76, 76, 74, 0]];
      T.rattle(0.03, 9, 1.5); T.giggle(0.95, 6, 0.75); [[1.75, 72], [1.9, 76], [2.05, 79], [2.2, 84], [2.42, 88]].forEach(([t, m]) => S.mallet(t, m, 0.3, S.hit, 0.2));
      const band = (t, [r, n], on, x0, bus, g) => { on(x0, at => { S.bassgtr(at, r, 0.8 * b, 0.6 * g, bus); S.pluck(at, r + 12, 0.3, 0.3 * g, bus); }); on(x0 + 1, at => { n.forEach((m, k) => S.pluck(at + k * 0.008, m, 0.25, 0.24 * g, bus, -0.35)); T.puff(at, 0.05, 0.14 * g, 5200, 1, S.pan(0.4, bus)); T.clock(at, 1, 0.12 * g, bus); }); on(x0 + 0.5, at => T.puff(at, 0.04, 0.07 * g, 5200, 1, S.pan(0.4, bus))); on(x0 + 1.5, at => T.puff(at, 0.04, 0.09 * g, 5200, 1, S.pan(0.4, bus))); };
      each(v0, out, 4, b, (t, i, on) => { const k = i % 8; band(t, form[k][0], on, 0, S.duck, 0.95); band(t, form[k][1], on, 2, S.duck, 0.95); tune[k].forEach((m, x) => { if (m) on(x, at => S.mallet(at, m + 12, 0.16, S.duck, 0.25)); }); });
      let k = 0; T.pauses(P, v0, 0.38, 1.2, (a, z) => { const q = k++ % 3; if (q === 0) T.squeak(a + 0.03, 0.13); else if (q === 1) T.giggle(a + 0.02, Math.min(5, Math.floor((z - a) / 0.145)), 0.24); else T.rattle(a + 0.02, Math.min(6, Math.floor((z - a) / 0.105)), 0.3); });
      S.say(v0, 0, P.dur, { rev: 0.05, to: clear(S) });
      each(out, out + 8 * b, 4, b, (t, i, on) => { const j = i ? 3 : 2; band(t, form[j][0], on, 0, S.hit, 1.1); band(t, form[j][1], on, 2, S.hit, 1.1); tune[j].forEach((m, x) => { if (!m) return; on(x, at => { S.mallet(at, m + 12, 0.26, S.hit, 0.25); T.clarinet(at, m, b * 0.85, 0.11, S.hit); T.clarinet(at, m - ({ 77: 8, 76: 9, 74: 7, 72: 8 })[m], b * 0.85, 0.06, S.hit); }); }); });
      const e = out + 8 * b; [48, 60, 64, 67, 72].forEach((m, i) => S.pluck(e + i * 0.02, m, 0.55, 0.45, S.hit)); S.bassgtr(e, 24, 1, 0.7, S.hit); [84, 88, 91, 96].forEach((m, i) => S.mallet(e + i * 0.09, m, 0.22, S.hit, 0.2)); T.giggle(e + 0.55, 8, 0.45); T.squeak(e + 1.85, 0.16);
    },
  },
  level: { // insert coin
    plan: steady(60 / 150, 0.75 + 4 * 60 / 150, 4, b => 12 * b + 1.9, 0.6),
    play(S, P, L) {
      const { b, v0, out } = L, T = tools(S), H = S.F('lowpass', 9000, 0.5, S.hit), D = S.F('lowpass', 5200, 0.5, S.duck), ch = [[45, [57, 60, 64]], [41, [57, 60, 65]], [36, [55, 60, 64]], [43, [55, 59, 62]]], mel = [[[0, 76], [1, 72], [1.5, 74], [2, 76], [3, 81]], [[0, 77], [1, 76], [1.5, 74], [2, 72], [3, 69]], [[0, 72], [0.5, 74], [1, 76], [2, 79], [3, 76]], [[0, 74], [1, 71], [2, 74], [2.5, 76], [3, 79]]]; // Am F C G
      const coin = (t, g) => { T.chip(t, 83, 0.075, g, H); T.chip(t + 0.075, 88, 0.42, g, H); }, jump = (t, g) => T.chip(t, 60, 0.17, g, H, 'square', 79), bang = (t, d, g, f, bus) => S.at(t, () => { const a = S.G(0, S.F('highpass', f, 0.5, bus)); S.env(a.gain, t, [[0, g], [d, 0.001, 1]]); S.noise(t, d, a); });
      const loop = (on, [r, n], bus, g) => { for (let x = 0; x < 4; x += 0.25) on(x, at => T.chip(at, n[(x * 4) % 3] + 12, 0.24 * b, 0.035 * g, bus)); for (let x = 0; x < 4; x += 0.5) on(x, at => T.chip(at, r + (x % 1 ? 12 : 0) - 12, 0.42 * b, 0.2 * g, bus, 'triangle')); for (const x of [0, 1.5, 2]) on(x, at => T.chip(at, 48, 0.09, 0.3 * g, bus, 'triangle', 24)); for (const x of [1, 3]) on(x, at => bang(at, 0.13, 0.13 * g, 900, bus)); for (let x = 0.5; x < 4; x += 1) on(x, at => bang(at, 0.04, 0.07 * g, 6000, bus)); };
      coin(0.03, 0.12); each(v0 - 4 * b, v0, 4, b, (t, i, on) => { loop(on, ch[0], H, 1); [69, 72, 76, 81, 79, 76, 79, 83].forEach((m, k) => on(k / 2, at => T.chip(at, m, 0.42 * b, 0.07, H))); });
      each(v0, out, 4, b, (t, i, on) => { loop(on, ch[i % 4], D, 0.95); mel[i % 4].forEach(([x, m]) => on(x, at => T.chip(at, m, 0.6 * b, 0.035, D, 'triangle'))); });
      let k = 0; T.pauses(P, v0, 0.35, 0.9, (a, z) => { if (k++ % 2) { jump(a + 0.02, 0.07); if (z - a > 0.55) jump(a + 0.27, 0.07); } else coin(a + 0.02, 0.08); });
      S.say(v0, 0, P.dur, { rev: 0.02, to: clear(S) });
      [[ch[1], 0], [ch[3], 4], [ch[2], 8]].forEach(([c, x]) => each(out + x * b, out + (x + 4) * b, 4, b, (t, i, on) => loop(on, c, H, 1))); [[0, 72, 0.5], [0.5, 77, 0.5], [1, 81, 1], [2, 84, 1.5], [3.5, 81, 0.5], [4, 74, 0.5], [4.5, 79, 0.5], [5, 83, 1], [6, 86, 1.5], [7.5, 83, 0.5], [8, 84, 0.33], [8.33, 84, 0.33], [8.67, 84, 0.33], [9, 84, 1], [10, 80, 1], [11, 82, 1]].forEach(([x, m, d]) => { T.chip(out + x * b, m, d * b * 0.9, 0.075, H); T.chip(out + x * b, m - ({ 72: 7, 77: 8, 81: 9, 84: 8, 74: 7, 79: 8, 83: 9, 86: 7, 80: 5, 82: 5 })[m], d * b * 0.9, 0.05, H); });
      const e = out + 12 * b; [60, 64, 67, 72, 76, 79, 84, 88].forEach((m, i) => T.chip(e + i * 0.05, m, 0.07, 0.07, H)); [72, 76, 79, 84].forEach(m => T.chip(e + 0.4, m, 0.8, 0.045, H)); T.chip(e + 0.4, 36, 0.8, 0.22, H, 'triangle'); coin(e + 1.2, 0.09);
    },
  },
  noir: { // it was a dark night. my phone rang
    plan: steady(60 / 70, 3.3, 2, b => 6 * b + 4.2, 0.4),
    play(S, P, L) {
      const { b, v0, out, dur } = L, T = tools(S), sw = 0.165 * b, ch = [[38, [60, 64, 65, 69], [38, 41, 45, 44]], [31, [59, 64, 65, 69], [43, 41, 38, 35]], [34, [57, 62, 65, 69], [34, 38, 41, 40]], [33, [58, 61, 64, 67], [33, 37, 40, 39]]]; // Dm9 G13 Bbmaj7 A7b9
      T.rain(dur, 0.55); [0.05, 0.62, 1.19].forEach((t, i) => { T.knock(t, 0.95 + i * 0.05); T.puff(t + 0.05, 0.08, 0.2, 1200, 0.7, S.hit); }); S.match(1.55, S.G(0.6, S.hit)); S.at(0.3, () => { const a = S.G(0, S.pan(-0.7, S.G(0.6, S.hall))), o = S.osc('triangle', 600, 0.3, 3, a); S.env(a.gain, 0.3, [[0, 0], [0.8, 0.09], [3, 0]]); S.env(o.frequency, 0.3, [[0, 520], [0.75, 760], [1.5, 520], [2.25, 740], [3, 480]]); }); // a siren, far away
      [[1.95, 69, 0.3], [2.25, 72, 0.3], [2.55, 76, 0.75]].forEach(([t, m, d]) => T.sax(t, m, d, 0.24, S.hit)); S.bassgtr(2.55, 38, 0.7, 0.8, S.hit); [60, 64, 65, 69].forEach(m => S.piano(2.55, m, 0.9, 0.1, S.hit));
      each(v0, out, 4, b, (t, i, on, d) => { const [r, n, w] = ch[i % 4]; w.forEach((m, x) => on(x, at => S.bassgtr(at, m, 0.95 * b, 0.62, T.low(S.duck, 1000)))); n.forEach((m, k) => S.piano(t + k * 0.012, m, Math.min(d, 1.8), 0.1, S.duck)); on(2.5, at => n.slice(1).forEach(m => S.piano(at + sw, m, 0.5, 0.07, S.duck))); for (let x = 0; x < 4; x++) { on(x, at => { T.puff(at, 0.4, 0.05, 3800, 0.5, S.duck, [[0, 0], [0.12, 0.055], [0.4, 0]]); S.any('hh', 3, at, 0.1, S.pan(0.35, S.duck)); }); if (x % 2) on(x + 0.5, at => S.any('hh', 3, at + sw, 0.08, S.pan(0.35, S.duck))); } });
      const lick = [[81, 79, 76, 74], [72, 74, 77, 76], [76, 73, 70, 69]]; let k = 0; T.pauses(P, v0, 0.42, 1.1, (a, z) => { const l = lick[k++ % 3], n = Math.min(4, Math.floor((z - a) / 0.19)); for (let j = 0; j < n; j++) T.sax(a + 0.02 + j * 0.19, l[j] - 7 + (l[j] > 76 ? 0 : 0), j === n - 1 ? Math.min(0.5, z - a - j * 0.19 + 0.1) : 0.2, 0.17, S.hit); });
      S.say(v0, 0, P.dur, { rev: 0.1, to: S.F('lowshelf', 200, 0.7, S.vox, 3) });
      [[0, 69, 1.3], [1.5, 72, 0.45], [2, 74, 0.45], [2.5, 77, 1.4], [4, 76, 0.7], [4.75, 73, 0.6], [5.5, 70, 0.45]].forEach(([x, m, d]) => T.sax(out + x * b, m, d * b, 0.27, S.hit)); [[0, 0], [2, 2], [4, 3]].forEach(([x, j]) => { const [r, n, w] = ch[j]; [0, 1].forEach(y => S.bassgtr(out + (x + y) * b, w[y], 0.95 * b, 0.75, S.hit)); n.forEach(m => S.piano(out + x * b, m, 1.5, 0.13, S.hit)); S.any('hh', 3, out + (x + 1) * b, 0.14, S.hit); });
      const e = out + 6 * b; T.sax(e, 69, 1.9, 0.24, S.hit); [38, 50, 57, 60, 64, 65].forEach((m, i) => S.piano(e + i * 0.03, m, 2.6, 0.14, S.hit)); S.bassgtr(e, 26, 1.8, 0.8, S.hit); S.any('cr', 2, e, 0.09, S.hit); [1.7, 2.35, 3].forEach((x, i) => T.knock(e + x, 0.42 - i * 0.12)); // he walks away
    },
  },
  captain: { // good evening from the flight deck
    plan: steady(60 / 108, 2.95, 4, b => 8 * b + 3.6, 0.38),
    play(S, P, L) {
      const { b, v0, out, dur } = L, T = tools(S), ch = [[29, [57, 60, 64, 69]], [38, [57, 60, 65, 69]], [31, [58, 62, 65, 69]], [36, [58, 62, 64, 67]]]; // Fmaj7 Dm7 Gm9 C9
      const jet = S.G(0, S.hit); S.env(jet.gain, 0, [[0, 0], [0.4, 0.1], [out, 0.1], [out + 8 * b, 0.12], [dur - 1.1, 0.42], [dur - 0.05, 0]]); S.noise(0, dur, S.F('lowpass', 420, 0.6, jet)); S.noise(0, dur, S.F('bandpass', 2100, 1.2, S.G(0.09, jet)));
      T.ding(0.05, 79, 1.5, 0.3); T.ding(0.55, 75, 1.8, 0.3); T.radio(1.3, 0.22, 0.12);
      const pop = (on, [r, n], bus, g) => { for (const [x, m, d] of [[0, r, 1.3], [1.5, r, 0.4], [2, r > 32 ? r - 5 : r + 7, 1.3], [3.5, r, 0.4]]) on(x, at => S.bassgtr(at, m, d * b, 0.62 * g, bus)); for (const x of [0, 2, 2.5]) on(x, at => S.any('hk', 3, at, 0.32 * g, bus)); for (const x of [1, 3]) on(x, at => { S.any('hs', 3, at, 0.13 * g, bus); S.snap(at, 0.1 * g, bus, -0.3); }); for (let x = 0; x < 4; x += 0.5) on(x, at => S.any('hh', 3, at, (x % 1 ? 0.14 : 0.08) * g, S.pan(0.35, bus))); for (const x of [0.5, 1.5, 2.5, 3.5]) on(x, at => n.forEach((m, k) => S.pluck(at + k * 0.006, m, 0.2, 0.14 * g, bus, -0.4))); };
      each(v0 - 2 * b, v0, 2, b, (t, i, on) => { pop(on, ch[0], S.hit, 1); S.strings(t, [65, 69, 72], 2 * b, 0.02, S.hit, 2400); });
      each(v0, out, 4, b, (t, i, on, d) => { const [r, n] = ch[i % 4]; pop(on, ch[i % 4], S.duck, 0.95); S.strings(t, [n[1] + 12, n[3] + 12], d + 0.2, 0.014, S.duck, 2000); [[0, 3], [1, 2], [2.5, 1]].forEach(([x, k]) => on(x, at => S.mallet(at, n[k] + 12, 0.11, S.duck, 0.4))); });
      T.pauses(P, v0, 0.42, 1.4, (a, z) => { T.radio(a + 0.02, 0.1, 0.07); if (z - a > 0.6) T.ding(a + 0.2, 84, 0.7, 0.1); });
      S.say(v0, 0, P.dur, { rev: 0.02, to: S.F('highpass', 260, 0.8, S.F('peaking', 1900, 0.9, S.vox, 5)) }); // a cockpit microphone, but still you
      each(out, out + 8 * b, 2, b, (t, i, on) => { pop(on, ch[i], S.hit, 1.05); S.strings(t, ch[i][1].map(m => m + 12), 2 * b, 0.015, S.hit, 2600); }); [[0, 77, 1.4], [1.5, 81, 0.5], [2, 84, 1.4], [3.5, 81, 0.5], [4, 82, 1.4], [5.5, 81, 0.5], [6, 79, 0.95], [7, 76, 0.95]].forEach(([x, m, d]) => { T.whistle(out + x * b, m, d * b, 0.09, S.hit); S.strings(out + x * b, [m], d * b, 0.03, S.hit, 3400); });
      const e = out + 8 * b; [53, 60, 64, 69, 76].forEach(m => S.piano(e, m, 1.8, 0.13, S.hit)); S.strings(e, [65, 69, 72, 76], 2.2, 0.02, S.hit, 2600); S.bassgtr(e, 29, 1.6, 0.75, S.hit); T.ding(e + 0.5, 79, 1.2, 0.2); T.chip(e + 0.8, 60, 2.5, 0.02, S.hit, 'sine', 91); // and we have lift-off
    },
  },
  payme: { // ka-ching
    plan: steady(60 / 102, 0.75 + 4 * 60 / 102, 2, b => 8 * b + 2.6, 0.34),
    play(S, P, L) {
      const { b, v0, out, dur } = L, T = tools(S), tp = trumpeter(S), Em = [28, [62, 67, 71, 74]], A = [33, [61, 67, 71, 76]], bass = { 28: [[0, 28], [0.75, 28], [1, 40], [1.75, 38], [2.5, 31], [2.75, 33], [3.5, 26]], 33: [[0, 33], [0.75, 33], [1, 45], [1.75, 43], [2.5, 31], [3, 30], [3.5, 28]] };
      T.kaching(0.03, 0.55); T.coins(0.3, 5, 0.09);
      const funk = (on, [r, n], bus, g) => { bass[r].forEach(([x, m]) => on(x, at => S.bassgtr(at, m, 0.4 * b, 0.8 * g, bus))); for (const [x, u] of [[0.5, 1], [0.75, 0], [1.5, 1], [2, 1], [2.25, 0], [3, 1], [3.75, 0]]) on(x, at => T.wah(at, n, 0.13, 0.26 * g, bus, u)); for (const x of [0, 1.75, 2.5]) on(x, at => S.any('hk', 3, at, 0.55 * g, bus)); for (const x of [1, 3]) on(x, at => { S.any('hs', 3, at, 0.3 * g, bus); S.clap(at, 0.1 * g, bus); }); on(2.25, at => S.any('hs', 3, at, 0.07 * g, bus)); for (let x = 0; x < 4; x += 0.25) on(x, at => S.any('hh', 3, at, [0.16, 0.05, 0.12, 0.07][(x * 4) % 4] * g, S.pan(0.35, bus))); };
      each(0.75, v0, 4, b, (t, i, on) => funk(on, Em, S.hit, 1)); each(v0, out, 4, b, (t, i, on) => { funk(on, i % 2 ? A : Em, S.duck, 0.95); on(0, at => T.hammond(at, (i % 2 ? A : Em)[1].slice(0, 3), 0.5 * b, 0.02, S.duck)); });
      let k = 0; T.pauses(P, v0, 0.38, 1.1, (a, z) => { const q = k++ % 3; if (q === 0) T.kaching(a + 0.01, 0.26); else if (q === 1) [[0, 71], [0.12, 74], [0.24, 76]].forEach(([x, m]) => { if (x + 0.1 < z - a) { tp(a + 0.02 + x, m, 0.1, 0.09, -0.3); tp(a + 0.02 + x, m - 7, 0.1, 0.06, 0.3); } }); else T.coins(a + 0.02, Math.min(6, Math.floor((z - a) / 0.08)), 0.09); });
      S.say(v0, 0, P.dur, { rev: 0.03, to: clear(S) });
      each(out, out + 8 * b, 4, b, (t, i, on) => funk(on, i ? A : Em, S.hit, 1.1)); [[0, 76, 0.2], [0.75, 76, 0.2], [1.5, 79, 0.4], [2, 76, 0.2], [2.75, 74, 0.2], [3, 71, 0.7], [4, 73, 0.2], [4.75, 73, 0.2], [5.5, 76, 0.4], [6, 79, 0.2], [6.75, 78, 0.2], [7, 76, 0.3], [7.5, 74, 0.3]].forEach(([x, m, d]) => { tp(out + x * b, m, d * b, 0.12, -0.3); tp(out + x * b, m - 5, d * b, 0.08, 0.3); tp(out + x * b, m - 9, d * b, 0.06, 0); });
      const e = out + 8 * b; [76, 74, 71, 67].forEach((m, i) => tp(e, m, 0.25, 0.11, i % 2 ? 0.4 : -0.4)); S.bassgtr(e, 28, 0.35, 0.95, S.hit); S.any('hk', 3, e, 0.7, S.hit); S.any('cr', 2, e, 0.2, S.hit); T.wah(e, Em[1], 0.3, 0.4, S.hit, 0); T.kaching(e + 0.6, 0.55); T.coins(e + 1, 9, 0.1);
    },
  },
};

const PRE = 4.6; // every part starts this much early, so that echoes and levels are already right at the join
async function mixSong(id, raw, solo, step, parts) {
  await loadBank();
  // no voice yet: the same song with an empty place where somebody would speak, so people can hear what it is
  const P = raw ? prepare(raw) : { v: new Float32Array(3.4 * SR), segs: [[0, 1.5], [2.1, 3.4]], dur: 3.4, hook: [0, 0.9], tail: [2.6, 3.4] }; if (!P) throw new Error('no-voice');
  const sc = SCENES[id], L = sc.plan(P), dur = L.dur, n = parts || Math.max(1, Math.min(8, Math.round(dur / (SAFARI ? 32 : 16)))) /* fewer, longer parts need less memory */, cuts = [0];
  for (let i = 1; i < n; i++) { // join only while the voice is over the repeating music, never inside a break
    let c = (dur * i - PRE * (n - i)) / n; if (L.joins) c = L.joins.reduce((a, b) => Math.abs(b - c) < Math.abs(a - c) ? b : a, 0);
    for (const [a, b] of L.keep || []) if (c > a && c < b) c = b; c = Math.round(c * SR / 128) * 128 / SR; // whole blocks of 128 samples
    if (c > (L.v0 ?? 3) + PRE && c < (L.drop ?? L.out ?? L.last ?? L.cut ?? dur - 5) - 1 && c > cuts[cuts.length - 1] + 3) cuts.push(c);
  }
  const lead = Math.round(PRE * SR / 128) * 128 / SR, N = Math.ceil(dur * SR), left = new Float32Array(N), right = new Float32Array(N), X = 1024; let done = 0; const all = dur + lead * (cuts.length - 1);
  const tell = step && (sec => step(Math.min(0.99, (done += sec) / all)));
  // Safari never gives back the memory of a finished mix, unless the page it belonged to is gone. So it gets a hidden page of its own.
  const frame = SAFARI && document.body ? document.body.appendChild(Object.assign(document.createElement('iframe'), { hidden: true })) : null, Mixer = frame?.contentWindow?.OfflineAudioContext || OfflineAudioContext;
  const mix = async (c, i) => {
    const from = i ? c - lead : 0, to = i + 1 < cuts.length ? cuts[i + 1] + X / SR : dur, S = studio(dur, P, solo, from, to, Mixer);
    sc.play(S, P, L); S.duckTo(raw ? L.duck : 1);
    const b = await S.render(tell), a0 = Math.round(c * SR), skip = Math.round((c - from) * SR), last = i + 1 === cuts.length;
    [left, right].forEach((o, ch) => { const d = b.getChannelData(ch), m = Math.min(d.length - skip, N - a0); for (let k = 0; k < m; k++) { let g = 1; if (i && k < X) g = k / X; if (!last && k >= m - X) g = Math.min(g, (m - k) / X); o[a0 + k] += d[skip + k] * g; } });
  };
  let turn = 0; const worker = async () => { while (turn < cuts.length) { const i = turn++; try { await mix(cuts[i], i); } catch (e) { turn = cuts.length; throw e; } } }; // a few parts at a time: faster than one, kinder to a phone's memory than all
  const crew = (SAFARI ? [1, 2] : [1, 2, 3, 4]).map(worker); try { await Promise.all(crew); } finally { if (frame) Promise.allSettled(crew).then(() => frame.remove()); }
  if (sc.post) { sc.post(L, left); sc.post(L, right); }
  // loudness: aim for a steady level, then round off peaks so nothing clips
  let s = 0; for (let i = 0; i < left.length; i++) s += (left[i] ** 2 + right[i] ** 2) / 2;
  const g = solo ? 1 : Math.min(3, 0.17 / Math.sqrt(s / left.length)), lim = x => { const a = Math.abs(x); return a < 0.7 ? x : Math.sign(x) * (0.7 + 0.27 * Math.tanh((a - 0.7) / 0.27)); }, fade = Math.floor(0.25 * SR);
  if (!solo) for (let i = 0; i < left.length; i++) { const f = Math.min(1, (left.length - i) / fade); left[i] = lim(left[i] * g) * f; right[i] = lim(right[i] * g) * f; }
  return { left, right, sr: SR, layout: L, cuts };
}
for (const f of window.MELO_SCENES || []) Object.assign(SCENES, f({ bank }));
// Produced recordings are big, so each melo's are loaded on the first tap, and only the last few stay in memory (a phone has little).
const MELOS = window.MELOS || {}, arriving = {}, busy = {}, names = {}, recent = [];
const need = id => {
  if (recent.includes(id)) recent.splice(recent.indexOf(id), 1); recent.push(id);
  for (const old of [...recent]) if (recent.length > (SAFARI ? 2 : 4) && !busy[old]) { recent.splice(recent.indexOf(old), 1); (names[old] || []).forEach(n => delete bank[n]); delete arriving[old]; }
  return arriving[id] = arriving[id] || (async () => {
    const s = Object.assign(document.createElement('script'), { src: 'melos/' + id + '.js?v=' + MELOS[id] });
    try {
      await new Promise((ok, no) => { s.onload = ok; s.onerror = () => no(new Error('no-music')); document.head.append(s); });
      const c = new OfflineAudioContext(2, 1, SR), parts = PARTS[id]; delete PARTS[id]; names[id] = [];
      await Promise.all(Object.entries(parts).map(async ([k, b]) => { const n = k.includes('_') ? k : id + '_' + k; bank[n] = await c.decodeAudioData(Uint8Array.from(atob(b), x => x.charCodeAt(0)).buffer); names[id].push(n); }));
    } catch (e) { delete arriving[id]; throw e; } finally { s.remove(); } // a failed load is tried again on the next tap
  })();
};
async function render(id, ...rest) {
  if (!MELOS[id]) return mixSong(id, ...rest);
  busy[id] = (busy[id] || 0) + 1; try { await need(id); return await mixSong(id, ...rest); } finally { busy[id]--; }
}
window.StickerEngine = { render, prepare, DJ, ids: Object.keys(SCENES), SR };
})();
