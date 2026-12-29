// The soundtrack, made with Web Audio: 100 BPM, F major, 14 bars of 2.4 s.
// Everything sits on the scene's beat grid (T in scene.html); no samples.
window.renderAudio = async (T, delay = 0) => {
  const rate = 48000, ctx = new OfflineAudioContext(2, Math.ceil(T.len * rate), rate);
  const beat = 0.6, bar = 2.4, hz = (n) => 440 * 2 ** ((n - 69) / 12);
  let seed = 7; const random = () => { seed = (seed * 16807) % 2147483647; return seed / 1073741823.5 - 1; };
  const noise = ctx.createBuffer(1, rate, rate); noise.getChannelData(0).forEach((_, i, d) => { d[i] = random(); });
  const master = ctx.createGain(), comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -14; comp.ratio.value = 3; comp.attack.value = 0.01; comp.release.value = 0.2;
  master.connect(comp).connect(ctx.destination);
  master.gain.setValueAtTime(0.9, 0); master.gain.setValueAtTime(0.9, T.len - 1.2); master.gain.linearRampToValueAtTime(0, T.len - 0.05);
  const music = ctx.createGain(); music.connect(master);
  // One small room for everything.
  const room = ctx.createBuffer(2, rate * 2, rate);
  for (const c of [0, 1]) room.getChannelData(c).forEach((_, i, d) => { d[i] = random() * Math.exp(-i / rate / 0.42); });
  const verb = ctx.createConvolver(); verb.buffer = room; const wet = ctx.createGain(); wet.gain.value = 0.32; verb.connect(wet).connect(master);
  const at = (t) => Math.max(0, t - delay);
  const voice = (t, dur, peak, attack, out, send = 0.4, pan = 0) => {
    const g = ctx.createGain(), p = ctx.createStereoPanner(); p.pan.value = pan;
    g.gain.setValueAtTime(0, at(t)); g.gain.linearRampToValueAtTime(peak, at(t) + attack); g.gain.exponentialRampToValueAtTime(0.0001, at(t) + dur);
    const s = ctx.createGain(); s.gain.value = send; g.connect(p).connect(out); p.connect(s).connect(verb); return g;
  };
  const tone = (type, note, t, dur, peak, { attack = 0.005, out = music, send, pan, detune = 0, cut } = {}) => {
    const o = ctx.createOscillator(); o.type = type; o.frequency.value = hz(note); o.detune.value = detune;
    let g = voice(t, dur, peak, attack, out, send, pan);
    if (cut) { const f = ctx.createBiquadFilter(); f.type = "lowpass"; f.frequency.value = cut; f.connect(g); g = f; }
    o.connect(g); o.start(at(t)); o.stop(at(t) + dur);
  };
  const hiss = (t, dur, peak, type, freq, { attack = 0.001, send = 0.15, pan = 0, out = music } = {}) => {
    const n = ctx.createBufferSource(); n.buffer = noise; n.loop = true; const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq;
    n.connect(f).connect(voice(t, dur, peak, attack, out, send, pan)); n.start(at(t), (t * 0.37) % 0.9); n.stop(at(t) + dur);
  };
  const keys = (note, t, dur, peak, pan = 0) => { // soft electric piano
    tone("sine", note, t, dur, peak, { pan }); tone("sine", note + 12, t, dur * 0.5, peak * 0.22, { pan }); tone("triangle", note, t, dur * 0.7, peak * 0.3, { pan, cut: 1400 });
  };
  const F = [41, [57, 60, 64, 67]], Dm = [38, [57, 60, 65, 69]], Bb = [46, [57, 62, 65, 70]], C = [36, [55, 60, 64, 67]];
  const chords = [Dm, Bb, F, C, Dm, Bb, Bb, F, C, Dm, Bb, C, F, F];
  chords.forEach(([root, notes], n) => {
    const t = n * bar, quiet = n < 2 || n === 6 || n === 11, last = n >= 12;
    if (n === 13) { [65, 69, 72, 77].forEach((note, i) => keys(note, t + i * 0.12, 2.6, 0.05, (i - 1.5) * 0.25)); return; } // the last chord rings
    notes.forEach((note, i) => {
      keys(note, t + i * 0.018, last ? 4.6 : 2.6, 0.075, (i - 1.5) * 0.25);
      if (!quiet && !last) keys(note, t + beat * 2.5 + i * 0.01, 1, 0.04, (i - 1.5) * 0.25);
      for (const d of [-7, 7]) tone("sawtooth", note, t, last ? 4.6 : 2.9, 0.011, { attack: 0.5, detune: d, cut: quiet ? 650 : 1000, pan: d / 12 });
    });
    if (!quiet || n === 1) tone("sine", root, t, last ? 3.5 : 1.5, 0.26, { attack: 0.01, send: 0.05 });
    if (!quiet && !last) tone("sine", root, t + beat * 2.5, 0.8, 0.17, { attack: 0.01, send: 0.05 });
    if (quiet || last) return;
    for (let b = 0; b < 4; b += 1) {
      const k = t + b * beat;
      if (b % 2 === 0) { const o = ctx.createOscillator(); o.frequency.setValueAtTime(125, at(k)); o.frequency.exponentialRampToValueAtTime(46, at(k) + 0.09);
        o.connect(voice(k, 0.32, 0.34, 0.002, music, 0.03)); o.start(at(k)); o.stop(at(k) + 0.33); }
      else hiss(k, 0.16, 0.07, "bandpass", 1900, { send: 0.35 });
      for (const h of [0, 0.5]) hiss(k + h * beat, 0.05, h ? 0.028 : 0.014, "highpass", 8000, { pan: 0.25 });
    }
  });
  // Effects, in key and under the music.
  const tick = (t, i, peak = 0.03) => { hiss(t, 0.03, peak, "bandpass", 2400 + (i % 4) * 260, { out: master, pan: 0.1 }); tone("sine", [81, 84, 86, 88][i % 4], t, 0.05, peak * 0.3, { out: master }); };
  const chime = (t, notes, peak = 0.06) => notes.forEach((n, i) => { tone("sine", n, t + i * 0.1, 1.1, peak, { out: master, send: 0.7 }); tone("sine", n + 12, t + i * 0.1, 0.4, peak * 0.2, { out: master, send: 0.7 }); });
  chime(T.msg2, [81], 0.045);
  for (const press of [T.saveKeys, T.findKeys]) { for (const n of [0, 1, 2]) tick(press - 0.16 + n * 0.08, n, 0.07); chime(press + 0.05, [72, 77], 0.04); }
  for (const list of [T.saveSteps, T.findSteps]) list.slice(1).forEach(([t], i) => tick(t, i));
  tick(T.saveEnter, 0, 0.08); chime(T.saveEnter, [77, 84], 0.06);
  tick(T.paste - 0.08, 0, 0.07); tick(T.paste, 1, 0.08); tick(T.connect, 2, 0.06); chime(T.connect + 0.1, [77, 81, 84], 0.055);
  const buffer = await ctx.startRendering();
  let peak = 0; for (const c of [0, 1]) for (const x of buffer.getChannelData(c)) peak = Math.max(peak, Math.abs(x));
  const gain = 10 ** (-2 / 20) / peak; for (const c of [0, 1]) buffer.getChannelData(c).forEach((x, i, d) => { d[i] = x * gain; });
  return buffer;
};
