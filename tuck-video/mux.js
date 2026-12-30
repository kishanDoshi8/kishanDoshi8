// Encodes frames/*.png and the soundtrack with WebCodecs, and writes them as an
// MP4 with the index first, so the page can start playing before it is all there.
window.encode = async (T, count, fps, { videoRate, audioRate, gop }) => {
  const until = async (encoder, size) => { while (encoder.encodeQueueSize > size) await new Promise((r) => { setTimeout(r, 2); }); };
  const fail = (e) => { throw e; };
  const bytesOf = (chunk) => { const b = new Uint8Array(chunk.byteLength); chunk.copyTo(b); return b; };

  const video = { samples: [], config: null }, audio = { samples: [], config: null };
  const collect = (track) => ({ error: fail, output: (chunk, meta) => {
    if (meta?.decoderConfig) track.config = meta.decoderConfig;
    track.samples.push({ data: bytesOf(chunk), key: chunk.type === "key", time: chunk.timestamp });
  } });
  const v = new VideoEncoder(collect(video));
  v.configure({ codec: "avc1.64002a", width: 1920, height: 1080, framerate: fps, bitrate: videoRate, bitrateMode: "variable", latencyMode: "quality",
    hardwareAcceleration: "prefer-software", avc: { format: "avc" } });
  const W = 1920, H = 1080, canvas = new OffscreenCanvas(W, H).getContext("2d", { willReadFrequently: true });
  // Converted here: given RGB frames, Edge's encoder gets the brightness range
  // wrong and the video comes out too dark.
  const toYuv = (d) => {
    const yuv = new Uint8Array(W * H * 1.5);
    let u = W * H, v = u + (W * H) / 4;
    for (let i = 0, k = 0; i < W * H; i += 1, k += 4) yuv[i] = 16.5 + 0.1826 * d[k] + 0.6142 * d[k + 1] + 0.062 * d[k + 2];
    for (let y = 0; y < H; y += 2) for (let x = 0; x < W; x += 2) {
      const k = (y * W + x) * 4, n = k + W * 4, mean = (c) => (d[k + c] + d[k + 4 + c] + d[n + c] + d[n + 4 + c]) / 4;
      const r = mean(0), g = mean(1), b = mean(2);
      yuv[u++] = 128.5 - 0.1006 * r - 0.3386 * g + 0.4392 * b; yuv[v++] = 128.5 + 0.4392 * r - 0.3989 * g - 0.0403 * b;
    }
    return yuv;
  };
  const colorSpace = { primaries: "bt709", transfer: "bt709", matrix: "bt709", fullRange: false };
  for (let f = 0; f < count; f += 1) {
    const bitmap = await createImageBitmap(await (await fetch(`frames/${f}.png`)).blob());
    canvas.drawImage(bitmap, 0, 0);
    const frame = new VideoFrame(toYuv(canvas.getImageData(0, 0, W, H).data), { format: "I420", codedWidth: W, codedHeight: H, colorSpace,
      timestamp: Math.round((f * 1e6) / fps), duration: Math.round(1e6 / fps) });
    v.encode(frame, { keyFrame: f % gop === 0 });
    frame.close(); bitmap.close();
    await until(v, 4);
  }
  await v.flush();

  const rate = 48000, buffer = await window.renderAudio(T);
  const a = new AudioEncoder(collect(audio));
  a.configure({ codec: "mp4a.40.2", sampleRate: rate, numberOfChannels: 2, bitrate: audioRate });
  for (let i = 0; i < buffer.length; i += 4800) {
    const n = Math.min(4800, buffer.length - i), data = new Float32Array(n * 2);
    data.set(buffer.getChannelData(0).subarray(i, i + n)); data.set(buffer.getChannelData(1).subarray(i, i + n), n);
    a.encode(new AudioData({ format: "f32-planar", sampleRate: rate, numberOfFrames: n, numberOfChannels: 2, timestamp: Math.round((i * 1e6) / rate), data }));
  }
  await a.flush();
  if (video.samples.length !== count) throw new Error(`${video.samples.length} of ${count} frames encoded`);
  if (video.samples.some((s, i) => i && s.time <= video.samples[i - 1].time)) throw new Error("Frames out of order: mux.js writes no composition offsets");

  const cat = (...parts) => { const list = parts.flat(9).map((p) => (typeof p === "number" ? [p] : p)); const all = new Uint8Array(list.reduce((n, p) => n + p.length, 0)); let o = 0; for (const p of list) { all.set(p, o); o += p.length; } return all; };
  const u16 = (n) => [(n >> 8) & 255, n & 255], u32 = (n) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
  const str = (s) => [...s].map((c) => c.charCodeAt(0)), zero = (n) => new Uint8Array(n);
  const box = (type, ...body) => { const b = cat(...body.map((x) => (Array.isArray(x) ? Uint8Array.from(x.flat(9)) : x))); return cat(u32(b.length + 8), str(type), b); };
  const full = (type, flags, ...body) => box(type, u32(flags), ...body);
  const matrix = [0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000].map(u32).flat();
  const config = (d) => new Uint8Array(d.buffer ? d.buffer.slice(d.byteOffset, d.byteOffset + d.byteLength) : d);

  const avc = box("avc1", zero(6), u16(1), zero(16), u16(1920), u16(1080), u32(0x480000), u32(0x480000), u32(0), u16(1), zero(32), u16(24), u16(0xffff),
    box("avcC", config(video.config.description)), box("colr", str("nclx"), u16(1), u16(1), u16(1), [0]));
  const asc = config(audio.config.description), tag = (id, ...body) => { const b = cat(...body.map((x) => (Array.isArray(x) ? Uint8Array.from(x) : x))); return cat([id, b.length], b); };
  const esds = full("esds", 0, tag(3, u16(2), [0], tag(4, [0x40, 0x15, 0, 0, 0], u32(audioRate), u32(audioRate), tag(5, asc)), tag(6, [2])));
  const aac = box("mp4a", zero(6), u16(1), zero(8), u16(2), u16(16), zero(4), u32(rate * 65536), esds);

  const track = (id, t, scale, step, entry, handler, header, size) => {
    const length = t.samples.length * step, movie = Math.round((length / scale) * 1000), keys = t.samples.flatMap((s, i) => (s.key ? [i + 1] : []));
    return { t, build: (offsets) => box("trak",
      full("tkhd", 3, zero(8), u32(id), u32(0), u32(Math.min(movie, Math.round(T.len * 1000))), zero(8), u16(0), u16(0), u16(size ? 0 : 0x100), u16(0), matrix, u32(size ? 1920 * 65536 : 0), u32(size ? 1080 * 65536 : 0)),
      box("mdia", full("mdhd", 0, zero(8), u32(scale), u32(length), u16(0x55c4), u16(0)), full("hdlr", 0, u32(0), str(handler), zero(12), str("tuck\0")),
        box("minf", header, box("dinf", full("dref", 0, u32(1), full("url ", 1))),
          box("stbl", full("stsd", 0, u32(1), entry), full("stts", 0, u32(1), u32(t.samples.length), u32(step)),
            ...(size ? [full("stss", 0, u32(keys.length), keys.map(u32).flat())] : []),
            full("stsc", 0, u32(1), u32(1), u32(1), u32(1)), full("stsz", 0, u32(0), u32(t.samples.length), t.samples.flatMap((s) => u32(s.data.length))),
            full("stco", 0, u32(t.samples.length), offsets.flatMap(u32)))))) };
  };
  const tracks = [track(1, video, fps * 512, 512, avc, "vide", full("vmhd", 1, zero(8)), true), track(2, audio, rate, 1024, aac, "soun", full("smhd", 0, zero(4)), false)];
  // Samples interleaved by time, one per chunk.
  const order = [...video.samples.map((s, i) => ({ s, t: 0, at: i / fps })), ...audio.samples.map((s, i) => ({ s, t: 1, at: (i * 1024) / rate }))].sort((x, y) => x.at - y.at);
  const head = box("ftyp", str("isom"), u32(512), str("isomiso2avc1mp41"));
  const moov = (offsets) => box("moov", full("mvhd", 0, zero(8), u32(1000), u32(Math.round(T.len * 1000)), u32(0x10000), u16(0x100), zero(10), matrix, zero(24), u32(3)), tracks.map((t, i) => t.build(offsets[i])).reduce((x, y) => cat(x, y)));
  let position = head.length + moov([video.samples.map(() => 0), audio.samples.map(() => 0)]).length + 8;
  const offsets = [[], []];
  for (const { s, t } of order) { offsets[t].push(position); position += s.data.length; }
  const file = cat(head, moov(offsets), box("mdat", cat(...order.map(({ s }) => s.data))));
  let text = ""; for (let i = 0; i < file.length; i += 32768) text += String.fromCharCode(...file.subarray(i, i + 32768));
  return btoa(text);
};
