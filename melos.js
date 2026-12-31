// The melos made from produced recordings (music by ElevenLabs, mixed here). They replace the calculated ones of the same name in engine.js.
// The recordings of each melo are in melos/, loaded only when somebody taps it; the number after each name is its version.
window.MELOS = {"trailer": "fe0df79f", "newyear": "8ebd7f55", "invite": "40857769", "night": "bec771c0", "thanks": "5761503f", "sorry": "47fe3af8", "congrats": "3165e6f5", "tada": "01080bb3", "party": "c0cbe70c", "romantic": "30389718", "missyou": "ed3b6fbe", "gossip": "d3b89cce", "friday": "5e6d150f", "eat": "5baf3bb7", "goal": "241e0d4e", "drama": "0107e410", "duel": "8e2b4446", "violin": "36ad2a8c", "secret": "581425d9", "casefilm": "6d45e5c0", "noir": "44cc6e96", "mom": "a9d95b15", "metal": "d22bda28", "level": "3080b3cb", "warning": "b576e77a"};
// b = one beat, from = where the voice music takes over from the opening, ring = how long the opening rings over it (0 = stops cleanly), u = the grid the ending waits for,
// loop = how long the voice music plays before it starts again, end = length of the ending, ins = [beats the voice waits, seconds of the opening, how loud] between lines;
// hit = the insert has a recording of its own, pre = one more insert, this many beats before the ending
window.FILM = {"newyear": {"b": 0.6, "from": 1.2, "ring": 0.5, "u": 1.2, "loop": 28.8, "end": 9.56, "duck": 0.34}, "invite": {"b": 0.5172, "from": 1.034, "ring": 0, "u": 1.0345, "loop": 33.1, "end": 7.28, "duck": 0.51}, "night": {"b": 0.9091, "from": 1.818, "ring": 0.8, "u": 2.7273, "loop": 32.74, "end": 9.02, "duck": 0.26}, "thanks": {"b": 0.75, "from": 1.5, "ring": 1.2, "u": 1.5, "loop": 36.01, "end": 9.01, "duck": 0.21}, "sorry": {"b": 0.7895, "from": 1.54, "ring": 0, "u": 1.5789, "loop": 25.21, "end": 8.68, "duck": 0.33}, "congrats": {"b": 0.4054, "from": 1.475, "ring": 0.7, "u": 0.8108, "loop": 38.99, "end": 8.34, "duck": 0.85, "ins": [4, 1.62, 0.9]}, "tada": {"b": 0.5, "from": 1, "ring": 0, "u": 1, "loop": 32.02, "end": 9.11, "duck": 0.22}, "party": {"b": 0.5, "from": 1.49, "ring": 0, "u": 1, "loop": 32, "end": 8.91, "duck": 0.67, "ins": [3, 1.45, 0.9]}, "romantic": {"b": 0.8333, "from": 1.667, "ring": 0.7, "u": 1.6667, "loop": 26.66, "end": 8.65, "duck": 0.37}, "missyou": {"b": 0.8571, "from": 1.714, "ring": 0.5, "u": 1.7143, "loop": 27.43, "end": 8.07, "duck": 0.37}, "gossip": {"b": 0.5357, "from": 1.607, "ring": 0.3, "u": 1.0714, "loop": 25.72, "end": 8.85, "duck": 0.58, "ins": [3, 1.55, 0.9]}, "friday": {"b": 0.3947, "from": 1.579, "ring": 0, "u": 0.7895, "loop": 37.89, "end": 8.85, "duck": 0.33}, "eat": {"b": 0.4545, "from": 0.9, "ring": 0, "u": 0.9091, "loop": 36.38, "end": 8.28, "duck": 0.32}, "goal": {"b": 0.4688, "from": 0.938, "ring": 0.3, "u": 0.9375, "loop": 30.02, "end": 8.15, "duck": 0.29}, "drama": {"b": 0.7143, "from": 1.429, "ring": 0.5, "u": 1.4286, "loop": 34.31, "end": 8.64, "duck": 0.52, "ins": [2, 1.35, 0.95]}, "duel": {"b": 0.75, "from": 1.5, "ring": 0, "u": 1.5, "loop": 23.94, "end": 8.58, "duck": 0.45, "ins": [2, 1.45, 0.9]}, "violin": {"b": 0.9524, "from": 0.952, "ring": 0.8, "u": 1.9048, "loop": 30.48, "end": 6.75, "duck": 0.31}, "secret": {"b": 0.4762, "from": 0.952, "ring": 0.5, "u": 0.9524, "loop": 30.5, "end": 9.08, "duck": 0.3, "ins": [2, 0.98, 0.9]}, "casefilm": {"b": 0.5455, "from": 1.091, "ring": 0, "u": 1.0909, "loop": 34.84, "end": 9.82, "duck": 0.27}, "metal": {"b": 0.4167, "from": 1.25, "ring": 0.6, "u": 0.8333, "loop": 33.34, "end": 8.18, "duck": 0.22, "ins": [4, 2, 0.9], "hit": 1}, "level": {"b": 0.4, "from": 1.6, "ring": 0.8, "u": 0.8, "loop": 38.4, "end": 7.58, "duck": 0.3, "ins": [4, 2, 0.85], "hit": 1}, "warning": {"b": 0.6, "from": 1.2, "ring": 1, "u": 1.2, "loop": 28.86, "end": 5.180000000000001, "duck": 0.7, "ins": [2, 1.75, 0.9], "hit": 1, "pre": 2}};
(window.MELO_SCENES = window.MELO_SCENES || []).push(({ bank }) => {
  const clip = (S, name, t, off, len, g, to, fin = 0.004, fout = 0.05) => { const a = S.G(0, to), s = S.ctx.createBufferSource(); s.buffer = bank[name]; S.env(a.gain, t, [[0, 0], [fin, g], [Math.max(fin + 0.001, len - fout), g], [len, 0]]); s.connect(a); s.start(t, off, len); return a; };
  // the message as a few lines with room for an insert after each: joined where the breath is shortest, and a long line is split only at a real gap between words
  const lines = (P, most, long, least = 1) => {
    const sr = StickerEngine.SR, W = Math.round(0.02 * sr), e = []; for (let i = 0; i + W <= P.v.length; i += W) { let s = 0; for (let k = i; k < i + W; k++) s += P.v[k] ** 2; e.push(Math.sqrt(s / W)); }
    const act = e.filter(x => x > 0.01), avg = act.reduce((s, x) => s + x, 0) / Math.max(1, act.length); let g = P.segs.map(s => [...s]);
    for (let i = 0; i < g.length; i++) { const [a, z] = g[i]; if (z - a < long) continue; let best = 0, m = Infinity; for (let k = Math.round((a + 1.4) / 0.02); k < (z - 1.4) / 0.02; k++) { const x = Math.max(e[k - 1], e[k], e[k + 1]) + 0.004 * avg * Math.abs(k * 0.02 - (a + z) / 2); if (x < m) { m = x; best = k; } } if (m < 0.12 * avg) { const c = (best + 0.5) * 0.02; g.splice(i, 1, [a, c], [c, z]); i--; } }
    const join = k => { g[k - 1][1] = g[k][1]; g.splice(k, 1); }, gap = i => g[i][0] - g[i - 1][1];
    for (let i = 0; i < g.length && g.length > 1;) { if (g[i][1] - g[i][0] >= least) { i++; continue; } join(i === 0 ? 1 : i === g.length - 1 ? i : gap(i) <= gap(i + 1) ? i : i + 1); i = 0; }
    while (g.length > most) { let k = 1; for (let i = 2; i < g.length; i++) if (gap(i) < gap(k)) k = i; join(k); } return g;
  };
  const out = Object.fromEntries(Object.entries(FILM).map(([id, F]) => [id, {
    plan(P) {
      const v0 = F.from + 0.1, hits = [], say = []; let t = v0; const g = F.ins ? lines(P, Math.max(3, Math.round(P.dur / 6)), 5) : [[0, P.dur]];
      g.forEach(([a, z], i) => { say.push([t, a, z]); t += z - a; if (i < g.length - 1) { const h = F.from + Math.ceil((t + 0.06 - F.from) / F.b) * F.b; hits.push(h); t = h + F.ins[0] * F.b; } });
      const out = F.from + Math.ceil((t + 0.1 - F.from) / F.u) * F.u; return { from: F.from, v0, say, hits, keep: hits.map(h => [h - 0.4, h + (F.ins?.[0] ?? 0) * F.b + 0.3]), out, dur: out + (F.pre || 0) * F.b + F.end, duck: F.duck };
    },
    play(S, P, L) {
      if (F.ring) clip(S, id + '_open', 0, 0, F.from + F.ring, 1, S.hit, 0.002, F.ring); else clip(S, id + '_open', 0, 0, F.from + 0.02, 1, S.hit, 0.002, 0.09);
      const bed = S.G(1, S.F('peaking', 1700, 0.6, S.duck, -4)); for (let t = L.from; t < L.out - 0.05; t += F.loop) clip(S, id + '_bed', t, 0, Math.min(F.loop + 0.06, L.out + 0.12 - t), 1, bed, t === L.from ? 0.01 : 0.06, t + F.loop < L.out ? 0.06 : 0.14);
      const voice = S.F('lowshelf', 200, 0.7, S.F('peaking', 3000, 0.8, S.vox, 1.5), 1.5); L.say.forEach(([t, a, z]) => S.say(t, a, z, { rev: 0.09, to: voice }));
      for (const h of L.hits) { const [n, len, g] = F.ins, back = h + n * F.b; clip(S, id + (F.hit ? '_hit' : '_open'), h, 0, len, g, S.hit, 0.002, Math.min(0.5, len * 0.35)); bed.gain.setValueAtTime(1, h - 0.03); bed.gain.linearRampToValueAtTime(0.12, h); bed.gain.setValueAtTime(0.12, back - 0.05); bed.gain.linearRampToValueAtTime(1, back); } // the music steps aside for the insert
      const z = L.out + (F.pre || 0) * F.b; if (F.pre) clip(S, id + '_hit', L.out, 0, F.ins[1], 1, S.hit, 0.002, 0.6); // one more warning before the ending
      clip(S, id + '_end', z, 0, F.end, 1, S.hit, 0.004, 1.8);
    },
  }]));
  const BIG = 6.96; // where the last, bigger hit begins in the trailer ending
  return Object.assign(out, {
    trailer: { // hit. line. hit. line. bigger hit. line... rise, silence, two last hits
      plan(P) { let t = 1.15; const g = lines(P, Math.max(5, Math.round(P.dur / 5)), 3.2, 0.8), say = g.map(([a, z], i) => { const x = [t, a, z]; t += (z - a) / 0.95 + (i % 2 ? 1.75 : 1.4); return x; }), z = say[say.length - 1], last = z[0] + (z[2] - z[1]) / 0.95, T = last + 2.3, T2 = T + 1.9; return { v0: 1.15, say, keep: say.slice(1).map(([t]) => [t - 2, t + 0.3]), last, T, T2, dur: T2 + 5.4, duck: 0.95 }; },
      play(S, P, L) {
        clip(S, 'tr_open', 0, 0, 3.4, 0.95, S.hit, 0.002, 2.6); const v = S.F('lowshelf', 190, 0.7, S.vox, 4);
        const n = L.last + 0.4 - 0.6, a = S.G(1, S.duck); clip(S, 'tr_bed', 0.6, 8, n, 1, a, 0.7, 0.5); a.gain.setValueAtTime(1.5, 0); a.gain.linearRampToValueAtTime(0.8, 70); // the recording slowly grows by itself; this holds it still
        L.say.forEach(([t, x, y], i) => { const e = t + (y - x) / 0.95; S.say(t, x, y, { rate: 0.95, rev: 0.3, to: v }); if (i === L.say.length - 1) return;
          if (i % 2) { clip(S, 'tr_swell', e - 0.35, 7.05, 0.75, 0.5, S.hit, 0.35, 0.03); clip(S, 'tr_end', e + 0.42, BIG, 2.7, 0.95, S.hit, 0.002, 1.9); } else clip(S, 'tr_end', e + 0.1, 0, 2.4, 0.95, S.hit, 0.002, 1.7); });
        clip(S, 'tr_swell', L.last - 0.5, 5.5, 2.5, 0.85, S.hit, 1.3, 0.03).connect(S.G(0.25, S.hall)); // rises, then the dramatic pause
        clip(S, 'tr_end', L.T, 0, 1.95, 1, S.hit, 0.002, 0.25); clip(S, 'tr_end', L.T2, BIG, 5.4, 1.1, S.hit, 0.002, 1.5);
      },
    },
    noir: {
      plan(P) { const u = 2 * 60 / 65, from = 1.41, v0 = 1.55, out = from + Math.ceil((v0 - from + P.dur + 0.1) / u) * u; return { from, v0, out, dur: out + 9.2, duck: 0.68 }; },
      play(S, P, L) {
        clip(S, 'no_open', 0, 0, L.from + 0.04, 0.95, S.hit, 0.002, 0.2); clip(S, 'no_bed', L.from, 1.72, L.out - L.from + 0.1, 1.2, S.F('peaking', 1600, 0.7, S.duck, -4), 0.01, 0.12);
        S.say(L.v0, 0, P.dur, { rev: 0.12, to: S.F('lowshelf', 200, 0.7, S.vox, 2) }); clip(S, 'no_end', L.out, 0, 9.2, 0.95, S.hit, 0.002, 2);
      },
    },
    mom: {
      plan(P) { const u = 3 * 60 / 84, from = 1.43, v0 = 1.6, out = from + Math.ceil((v0 - from + P.dur + 0.1) / u) * u; return { from, v0, out, dur: out + 8.3, duck: 0.25 }; },
      play(S, P, L) {
        clip(S, 'mo_open', 0, 0.08, 3.1, 2, S.hit, 0.002, 1.9); clip(S, 'mo_bed', L.from, 0, L.out - L.from + 0.25, 0.8, S.F('peaking', 1800, 0.6, S.duck, -5), 0.25, 0.3);
        S.say(L.v0, 0, P.dur, { rev: 0.08, to: S.F('peaking', 3000, 0.8, S.vox, 2) }); clip(S, 'mo_end', L.out, 6.62, 8.3, 0.95, S.hit, 0.02, 1.2);
      },
    },
  });
});
