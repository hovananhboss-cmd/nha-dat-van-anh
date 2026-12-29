// Xuất MP4 ngay trên thiết bị bằng WebCodecs + mp4-muxer
import { MUSIC_TRACKS, musicLoop, synthSfx } from './sound.js';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function pickVideoCodec(w, h, fps, bitrate, check) {
  const cands = [
    ['avc1.640033', 'avc'], ['avc1.640032', 'avc'], ['avc1.640028', 'avc'], ['avc1.4d0033', 'avc'],
    ['avc1.4d0028', 'avc'], ['avc1.42e033', 'avc'], ['avc1.42e028', 'avc'],
    ['vp09.00.40.08', 'vp9'], ['vp09.00.10.08', 'vp9'],
  ];
  for (const [codec, kind] of cands) {
    check();
    const cfg = { codec, width: w, height: h, bitrate, framerate: fps };
    if (kind === 'avc') cfg.avc = { format: 'avc' };
    let supported = false;
    try {
      const r = await VideoEncoder.isConfigSupported(cfg);
      supported = r.supported;
    } catch (_) {}
    check();
    if (supported) return { cfg, kind };
  }
  return null;
}

async function pickAudioCodec(sampleRate, channels, check) {
  for (const [codec, kind] of [['mp4a.40.2', 'aac'], ['opus', 'opus']]) {
    check();
    const cfg = { codec, sampleRate, numberOfChannels: channels, bitrate: 160000 };
    let supported = false;
    try {
      const r = await AudioEncoder.isConfigSupported(cfg);
      supported = r.supported;
    } catch (_) {}
    check();
    if (supported) return { cfg, kind };
  }
  return null;
}

export function canExport() {
  return typeof VideoEncoder !== 'undefined' && typeof VideoFrame !== 'undefined';
}

function validateAudioBuffer(buffer, label) {
  if (!buffer || typeof buffer.getChannelData !== 'function' || !Number.isFinite(buffer.sampleRate) || buffer.sampleRate <= 0 ||
      !Number.isInteger(buffer.length) || buffer.length <= 0 || !Number.isInteger(buffer.numberOfChannels) || buffer.numberOfChannels <= 0) {
    throw new TypeError(`${label} phải là AudioBuffer hợp lệ.`);
  }
}

// Mức nhạc theo thời gian (0..1): vào/ra êm và tự hạ còn DUCK khi có lời đọc, hết lời thì lên lại.
const DUCK = 0.4, DUCK_IN = 0.25, DUCK_OUT = 0.6;
export function musicEnvelope(duration, spoken = []) {
  const attack = Math.min(0.8, duration / 2), release = Math.max(attack, duration - 1.8);
  const blocks = [];
  for (const [start, end] of spoken.filter(([a, b]) => b > a && a < duration).sort((a, b) => a[0] - b[0])) {
    const last = blocks.at(-1);
    // Khoảng nghỉ ngắn giữa hai câu: giữ nhạc nhỏ, tránh phập phồng
    if (last && start - last[1] < DUCK_IN + DUCK_OUT + 0.4) last[1] = Math.max(last[1], end);
    else blocks.push([start, end]);
  }
  const ramp = (t, a, b) => (b <= a ? +(t >= b) : Math.min(1, Math.max(0, (t - a) / (b - a))));
  const level = (t) => {
    const fade = Math.min(ramp(t, 0, attack), 1 - ramp(t, release, duration));
    let duck = 1;
    for (const [a, b] of blocks) duck = Math.min(duck, 1 - (1 - DUCK) * Math.min(ramp(t, a - DUCK_IN, a), 1 - ramp(t, b, b + DUCK_OUT)));
    return fade * duck;
  };
  const times = [0, attack, release, duration, ...blocks.flatMap(([a, b]) => [a - DUCK_IN, a, b, b + DUCK_OUT])]
    .filter((t) => t >= 0 && t <= duration);
  return [...new Set(times)].sort((a, b) => a - b).map((t) => [t, t === duration ? 0 : level(t)]);
}

// narration dùng mốc start tuyệt đối của từng cảnh, không cộng voiceDelay; voice cũ vẫn dùng voiceDelay.
// Đưa âm lượng cả bài về mức quen thuộc của mạng xã hội (khoảng -16 LUFS) rồi chặn đỉnh mềm, để video không bị nhỏ tiếng.
export function levelAudio(buffer, target = -16) {
  if (!buffer?.getChannelData) return buffer;
  const channels = Array.from({ length: buffer.numberOfChannels }, (_, i) => buffer.getChannelData(i));
  const block = Math.max(1, Math.round(buffer.sampleRate * 0.4)), powers = [];
  for (let from = 0; from + block <= buffer.length; from += block) {
    let sum = 0;
    for (const data of channels) for (let i = from; i < from + block; i++) sum += data[i] * data[i];
    powers.push(sum / block);
  }
  const mean = (list) => list.reduce((a, b) => a + b, 0) / Math.max(1, list.length);
  const loud = powers.filter((p) => p > 1e-6); // bỏ khoảng lặng
  const kept = loud.filter((p) => p > mean(loud) * 0.1);
  if (!kept.length) return buffer;
  const gain = Math.min(6, Math.max(0.5, 10 ** ((target - 10 * Math.log10(mean(kept))) / 20)));
  const knee = 0.68, room = 0.88 - knee; // chừa ~1 dB cho phần nén AAC
  for (const data of channels) for (let i = 0; i < data.length; i++) {
    const v = data[i] * gain, size = Math.abs(v);
    data[i] = size <= knee ? v : Math.sign(v) * (knee + room * Math.tanh((size - knee) / room));
  }
  return buffer;
}

export async function mixAudio({ voice, music, duration, voiceDelay = 0.5, musicVolume = 0.35, voiceVolume = 1, bgm = false, sfx = null, musicTrack = 'studio', narration = [] }) {
  if (!Number.isFinite(duration) || duration <= 0) throw new RangeError('Thời lượng âm thanh phải là số dương hữu hạn.');
  for (const [label, value] of [['Độ trễ giọng đọc', voiceDelay], ['Âm lượng nhạc', musicVolume], ['Âm lượng giọng đọc', voiceVolume]]) {
    if (!Number.isFinite(value) || value < 0) throw new RangeError(`${label} phải là số không âm hữu hạn.`);
  }
  if (typeof musicTrack !== 'string' || !Object.prototype.hasOwnProperty.call(MUSIC_TRACKS, musicTrack)) throw new RangeError('Bản nhạc không hợp lệ.');
  if (typeof bgm !== 'boolean') throw new TypeError('Tùy chọn nhạc nền phải là boolean.');
  if (voice != null) validateAudioBuffer(voice, 'Giọng đọc');
  if (music != null) validateAudioBuffer(music, 'Nhạc tải lên');
  if (!Array.isArray(narration)) throw new TypeError('Lời đọc theo cảnh phải là một danh sách.');
  for (const track of narration) {
    if (!track || !Number.isFinite(track.start) || track.start < 0) throw new RangeError('Mốc bắt đầu lời đọc phải là số không âm hữu hạn.');
    validateAudioBuffer(track.buffer, 'Lời đọc theo cảnh');
  }
  if (sfx != null && !Array.isArray(sfx)) throw new TypeError('Hiệu ứng âm thanh phải là danh sách cảnh.');
  const hasVoice = !!voice || narration.length > 0;
  if (!hasVoice && !music && !bgm && !sfx?.length) return null;
  const sr = 48000;
  const background = music || (bgm ? await musicLoop(sr, musicTrack) : null);
  const ctx = new OfflineAudioContext(2, Math.ceil(duration * sr), sr);
  if (sfx) {
    const g = ctx.createGain();
    g.gain.value = hasVoice ? 0.6 : 0.9;
    g.connect(ctx.destination);
    synthSfx(ctx, g, sfx);
  }
  if (background) {
    const src = ctx.createBufferSource();
    src.buffer = background;
    src.loop = true;
    const g = ctx.createGain();
    const base = musicVolume * (music ? 1 : 2.5);
    const spoken = [...(voice ? [{ buffer: voice, start: voiceDelay }] : []), ...narration]
      .map(({ buffer, start }) => [start, start + buffer.length / buffer.sampleRate]);
    const [first, ...points] = musicEnvelope(duration, spoken);
    g.gain.setValueAtTime(base * first[1], first[0]);
    for (const [time, level] of points) g.gain.linearRampToValueAtTime(base * level, time);
    src.connect(g).connect(ctx.destination);
    src.start(0);
  }
  if (hasVoice) {
    const g = ctx.createGain();
    g.gain.value = voiceVolume;
    g.connect(ctx.destination);
    for (const { buffer, start } of [...(voice ? [{ buffer: voice, start: voiceDelay }] : []), ...narration]) {
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      src.connect(g);
      src.start(start);
    }
  }
  return await ctx.startRendering();
}

export async function exportVideo({ timeline, stage, width, height, fps = 30, audio, onProgress, signal }) {
  let encErr = null;
  let venc = null, aenc = null;
  let failed = false;
  const pending = new Set();
  const fail = (error) => {
    if (!encErr) encErr = error;
    for (const reject of pending) reject(encErr);
  };
  const abort = () => fail(new Error('Đã huỷ'));
  const check = () => {
    if (encErr) throw encErr;
    if (signal && signal.aborted) throw new Error('Đã huỷ');
  };
  // Hủy cả lúc flush chưa trả về; finally sẽ đóng bộ mã hóa.
  const waitFor = async (work) => {
    check();
    let rejectPending;
    const interrupted = new Promise((_, reject) => { rejectPending = reject; pending.add(reject); });
    try {
      const result = await Promise.race([
        Promise.resolve().then(() => { check(); return work(); }),
        interrupted,
      ]);
      check();
      return result;
    } finally {
      pending.delete(rejectPending);
    }
  };
  const encodeData = (encoder, data, options) => {
    let encodeFailed = false;
    try {
      encoder.encode(data, options);
      check();
    } catch (error) {
      encodeFailed = true;
      throw error;
    } finally {
      try { data.close(); } catch (error) { if (!encodeFailed) throw error; }
    }
  };

  try {
    if (signal) signal.addEventListener('abort', abort, { once: true });
    check();
    const Mux = window.Mp4Muxer;
    const bitrate = Math.round(width * height * fps * 0.16);
    const vc = await waitFor(() => pickVideoCodec(width, height, fps, bitrate, check));
    if (!vc) throw new Error('Trình duyệt không hỗ trợ mã hoá video. Hãy dùng Chrome / Edge / Safari mới nhất.');
    let ac = null;
    if (audio) {
      if (typeof AudioEncoder !== 'undefined' && typeof AudioData !== 'undefined') {
        ac = await waitFor(() => pickAudioCodec(audio.sampleRate, audio.numberOfChannels, check));
      }
      if (!ac) throw new Error('Trình duyệt không hỗ trợ mã hoá âm thanh AAC hoặc Opus. Hãy dùng trình duyệt mới nhất hoặc tắt âm thanh rồi xuất lại.');
    }

    const target = new Mux.ArrayBufferTarget();
    const muxer = new Mux.Muxer({
      target,
      video: { codec: vc.kind, width, height, frameRate: fps },
      audio: ac ? { codec: ac.kind, numberOfChannels: audio.numberOfChannels, sampleRate: audio.sampleRate } : undefined,
      fastStart: 'in-memory',
      firstTimestampBehavior: 'offset',
    });
    const output = (kind, chunk, meta) => {
      if (encErr) return;
      try { muxer[kind](chunk, meta); } catch (error) { fail(error); }
    };
    venc = new VideoEncoder({ output: (c, m) => output('addVideoChunk', c, m), error: fail });
    venc.configure(vc.cfg);

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    const mapCanvas = stage.map.getCanvas();
    const N = Math.ceil(timeline.duration * fps);
    const t0 = performance.now();

    for (let i = 0; i < N; i++) {
      check();
      const t = i / fps;
      timeline.applyMap(t);
      await waitFor(() => stage.settle());
      await waitFor(() => timeline.prepare(t));
      ctx.clearRect(0, 0, width, height);
      ctx.drawImage(mapCanvas, 0, 0, width, height);
      timeline.drawOverlay(ctx, width, height, t);
      check();
      const frame = new VideoFrame(canvas, { timestamp: Math.round((i * 1e6) / fps), duration: Math.round(1e6 / fps) });
      encodeData(venc, frame, { keyFrame: i % (fps * 2) === 0 });
      check();
      while (venc.encodeQueueSize > 4) await waitFor(() => sleep(5));
      if (onProgress && (i % 3 === 0 || i === N - 1)) {
        const el = (performance.now() - t0) / 1000;
        onProgress((i + 1) / N, el / (i + 1) * (N - i - 1));
      }
    }
    await waitFor(() => venc.flush());
    venc.close();

    if (ac && audio) {
      check();
      aenc = new AudioEncoder({ output: (c, m) => output('addAudioChunk', c, m), error: fail });
      aenc.configure(ac.cfg);
      const ch = audio.numberOfChannels, sr = audio.sampleRate;
      const total = Math.min(audio.length, Math.ceil(timeline.duration * sr));
      const block = 4096;
      for (let off = 0; off < total; off += block) {
        check();
        const n = Math.min(block, total - off);
        const data = new Float32Array(n * ch);
        for (let c = 0; c < ch; c++) data.set(audio.getChannelData(c).subarray(off, off + n), c * n);
        const ad = new AudioData({ format: 'f32-planar', sampleRate: sr, numberOfFrames: n, numberOfChannels: ch, timestamp: Math.round((off / sr) * 1e6), data });
        encodeData(aenc, ad);
        check();
        while (aenc.encodeQueueSize > 20) await waitFor(() => sleep(2));
      }
      await waitFor(() => aenc.flush());
      aenc.close();
    }

    check();
    muxer.finalize();
    return { blob: new Blob([target.buffer], { type: 'video/mp4' }), codec: vc.kind, audioCodec: ac && ac.kind };
  } catch (error) {
    failed = true;
    throw error;
  } finally {
    if (signal) signal.removeEventListener('abort', abort);
    let closeError = null;
    for (const encoder of [aenc, venc]) {
      if (!encoder || encoder.state === 'closed') continue;
      try { encoder.close(); } catch (error) { if (!closeError) closeError = error; }
    }
    if (!failed && closeError) throw closeError;
  }
}
