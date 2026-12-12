// Nhạc nền + hiệu ứng âm thanh (SFX) tự tổng hợp bằng Web Audio – không cần file, không lo bản quyền.
// Mọi âm thanh xếp theo thời gian tuyệt đối trong OfflineAudioContext -> xem trước và xuất giống nhau.

const midi = (n) => 440 * 2 ** ((n - 69) / 12);
// bpm là tốc độ phách dùng để dựng; với meter 6/8, mỗi phách là một nốt móc đơn.
export const MUSIC_TRACKS = Object.freeze({
  studio: Object.freeze({ label: 'Studio thanh lịch', description: 'Nhịp 96 BPM, hợp âm mềm, bass tròn và giai điệu rải nhẹ.', bpm: 96, mood: 'Thanh lịch, cân bằng', meter: '4/4' }),
  cinema: Object.freeze({ label: 'Điện ảnh rộng mở', description: 'Nhịp 72 BPM, dây trầm, chuông ngân và trống sâu, cảm giác hùng vĩ.', bpm: 72, mood: 'Hùng vĩ, rộng mở', meter: '4/4' }),
  bright: Object.freeze({ label: 'Ngày mới tươi sáng', description: 'Nhịp 120 BPM, hợp âm trưởng, phím gảy sáng và trống vui tươi.', bpm: 120, mood: 'Tươi sáng, vui vẻ', meter: '4/4' }),
  calm: Object.freeze({ label: 'Bình yên thư thái', description: 'Nhịp 3/4 chậm, phím điện mềm và chuông thưa, không có trống.', bpm: 64, mood: 'Thư thái, nhẹ nhàng', meter: '3/4' }),
  modern: Object.freeze({ label: 'Đô thị hiện đại', description: 'Nhịp 112 BPM, synth điện tử đảo phách, bass nảy và hi-hat nhanh.', bpm: 112, mood: 'Hiện đại, cá tính', meter: '4/4' }),
  warm: Object.freeze({ label: 'Mái ấm gần gũi', description: 'Nhịp 6/8 đung đưa, dây gảy mộc, bass ấm và bộ gõ nhẹ.', bpm: 156, mood: 'Ấm áp, gần gũi', meter: '6/8' }),
  luxury: Object.freeze({ label: 'Dấu ấn thượng lưu', description: 'Nhịp 90 BPM lơi, phím điện hợp âm mở rộng, bass bước và bộ gõ chổi nhẹ.', bpm: 90, mood: 'Sang trọng, đằm thắm', meter: '4/4' }),
  acoustic: Object.freeze({ label: 'Hiên nhà mộc mạc', description: 'Nhịp 84 BPM, guitar nylon rải và quạt dây, bass xen kẽ cùng tiếng gõ thân đàn.', bpm: 84, mood: 'Mộc mạc, an nhiên', meter: '4/4' }),
  ambient: Object.freeze({ label: 'Không gian an yên', description: 'Nhịp 56 BPM, nền âm trôi chậm, hòa âm quãng năm và chuông xa, không có trống.', bpm: 56, mood: 'Tĩnh lặng, khoáng đạt', meter: '4/4' }),
  upbeat: Object.freeze({ label: 'Nhịp sống rộn ràng', description: 'Nhịp 128 BPM, trống đều bốn phách, bass quãng tám và synth đồng sáng bật ngoài phách.', bpm: 128, mood: 'Sôi động, hứng khởi', meter: '4/4' }),
});

const SCORES = {
  studio: { beats: 4, chordBars: 2, chords: [[57, 60, 64], [53, 57, 60], [48, 52, 55], [55, 59, 62]] },
  cinema: { beats: 4, chordBars: 2, chords: [[50, 53, 57], [46, 50, 53], [53, 57, 60], [48, 52, 55]] },
  bright: { beats: 4, chordBars: 1, chords: [[60, 64, 67], [55, 59, 62], [57, 60, 64], [53, 57, 60]] },
  calm: { beats: 3, chordBars: 2, chords: [[53, 57, 60, 64], [48, 52, 55, 59], [57, 60, 64, 67], [55, 59, 62, 69]] },
  modern: { beats: 4, chordBars: 1, chords: [[52, 55, 59], [48, 52, 55], [55, 59, 62], [50, 54, 57]] },
  warm: { beats: 6, chordBars: 2, chords: [[50, 54, 57], [47, 50, 54], [55, 59, 62], [57, 61, 64]] },
  luxury: { beats: 4, chordBars: 2, chords: [[53, 57, 60, 64, 67], [50, 53, 57, 60, 64], [55, 59, 62, 65, 69], [48, 52, 55, 59, 62]] },
  acoustic: { beats: 4, chordBars: 2, chords: [[55, 59, 62, 64], [52, 55, 59, 62], [48, 52, 55, 62], [50, 55, 57, 62]] },
  ambient: { beats: 4, chordBars: 2, chords: [[48, 55, 62, 69], [46, 53, 60, 67], [51, 58, 65, 72], [53, 60, 67, 74]] },
  upbeat: { beats: 4, chordBars: 1, chords: [[62, 66, 69], [57, 61, 64], [64, 68, 71], [54, 57, 61]] },
};
const validTrack = (id) => typeof id === 'string' && Object.prototype.hasOwnProperty.call(MUSIC_TRACKS, id);
const trackError = () => new RangeError('Bản nhạc không hợp lệ. Hãy chọn một bản nhạc có trong danh sách.');
const noiseBuffers = new Map();

function seededRandom(seed) {
  let n = seed >>> 0;
  return () => {
    n ^= n << 13; n ^= n >>> 17; n ^= n << 5;
    return (n >>> 0) / 4294967296;
  };
}

function noise(ctx) {
  if (noiseBuffers.has(ctx.sampleRate)) {
    const buf = noiseBuffers.get(ctx.sampleRate);
    noiseBuffers.delete(ctx.sampleRate);
    noiseBuffers.set(ctx.sampleRate, buf);
    return buf;
  }
  const buf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  const d = buf.getChannelData(0), random = seededRandom(0x56414e41);
  for (let i = 0; i < d.length; i++) d[i] = random() * 2 - 1;
  noiseBuffers.set(ctx.sampleRate, buf);
  if (noiseBuffers.size > 4) noiseBuffers.delete(noiseBuffers.keys().next().value);
  return buf;
}

function tone(ctx, dest, { f, t, d, type = 'sine', g = 0.1, a = 0.01, f2 }) {
  const o = ctx.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(f, t);
  if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + d);
  const v = ctx.createGain();
  v.gain.setValueAtTime(0, t);
  v.gain.linearRampToValueAtTime(g, t + Math.min(a, d * 0.45));
  v.gain.exponentialRampToValueAtTime(0.0001, t + d);
  o.connect(v).connect(dest);
  o.start(t);
  o.stop(t + d + 0.05);
}

function noiseHit(ctx, dest, { t, d, g, filter = 'bandpass', f0, f1, fm, q = 1.2, peak = 0.4 }) {
  const s = ctx.createBufferSource();
  s.buffer = noise(ctx);
  s.loop = true;
  const bq = ctx.createBiquadFilter();
  bq.type = filter;
  bq.Q.value = q;
  bq.frequency.setValueAtTime(f0, t);
  if (fm) { bq.frequency.exponentialRampToValueAtTime(fm, t + d * peak); bq.frequency.exponentialRampToValueAtTime(f1, t + d); }
  else bq.frequency.exponentialRampToValueAtTime(f1, t + d);
  const v = ctx.createGain();
  v.gain.setValueAtTime(0.0001, t);
  v.gain.exponentialRampToValueAtTime(g, t + d * peak);
  v.gain.exponentialRampToValueAtTime(0.0001, t + d);
  s.connect(bq).connect(v).connect(dest);
  const seed = (Math.round(t * 1e6) ^ Math.round(f0 * 17) ^ Math.round(d * 1e3) ^ 0x56414e41) >>> 0;
  s.start(t, seededRandom(seed)() * 0.5);
  s.stop(t + d + 0.05);
}

function padChord(ctx, dest, chord, t, d, { type = 'sawtooth', g = 0.018, cutoff = 1400, attack = 0.6 } = {}) {
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = cutoff;
  filter.connect(dest);
  const a = Math.min(attack, d * 0.3), r = Math.min(0.7, d * 0.4);
  for (const n of chord) for (const det of [-6, 6]) {
    const o = ctx.createOscillator(), v = ctx.createGain();
    o.type = type;
    o.frequency.value = midi(n);
    o.detune.value = det;
    v.gain.setValueAtTime(0, t);
    v.gain.linearRampToValueAtTime(g, t + a);
    v.gain.setValueAtTime(g, t + d - r);
    v.gain.linearRampToValueAtTime(0, t + d);
    o.connect(v).connect(filter);
    o.start(t);
    o.stop(t + d + 0.05);
  }
}

function pluck(ctx, dest, n, t, d, g, kind) {
  const f = midi(n);
  if (kind === 'rhodes' || kind === 'nylon' || kind === 'brass') {
    tone(ctx, dest, { f, t, d, g, type: kind === 'nylon' ? 'triangle' : 'sine', a: kind === 'brass' ? 0.025 : 0.005 });
    tone(ctx, dest, { f: f * 2, t, d: d * 0.6, g: g * (kind === 'brass' ? 0.55 : 0.28), a: 0.003 });
    tone(ctx, dest, { f: f * 3, t, d: d * 0.3, g: g * (kind === 'brass' ? 0.3 : 0.1), a: 0.002 });
    if (kind === 'brass') tone(ctx, dest, { f: f * 4, t, d: d * 0.2, g: g * 0.16, a: 0.002 });
    return;
  }
  tone(ctx, dest, { f, t, d, g, type: kind === 'synth' ? 'square' : 'sine', a: 0.004 });
  tone(ctx, dest, { f: f * 2, t, d: d * 0.55, g: g * (kind === 'guitar' ? 0.5 : 0.22), type: 'triangle', a: 0.002 });
  if (kind === 'guitar') tone(ctx, dest, { f: f * 3, t, d: d * 0.28, g: g * 0.18, a: 0.002 });
}

// Tham số thứ năm tùy chọn; lời gọi synthMusic(ctx, dest, duration, loop) cũ vẫn dùng bài Studio.
export function synthMusic(ctx, dest, duration, loop = false, trackId = 'studio') {
  if (!validTrack(trackId)) throw trackError();
  if (!Number.isFinite(duration) || duration <= 0) throw new RangeError('Thời lượng nhạc phải là số dương hữu hạn.');
  const score = SCORES[trackId], beat = 60 / MUSIC_TRACKS[trackId].bpm, bar = beat * score.beats;
  const chordLen = bar * score.chordBars;
  const note = (n, t, d, g, type = 'triangle') => {
    if (t < duration) tone(ctx, dest, { f: midi(n), t, d, g, type, a: 0.008 });
  };
  const pick = (n, t, d, g, kind) => { if (t < duration) pluck(ctx, dest, n, t, d, g, kind); };
  const kick = (t, g = 0.24) => { if (t < duration) tone(ctx, dest, { f: 130, f2: 42, t, d: 0.32, g, a: 0.003 }); };
  const hat = (t, g = 0.025, d = 0.06) => {
    if (t < duration) noiseHit(ctx, dest, { t, d, g, filter: 'highpass', f0: 7000, f1: 9000, peak: 0.1 });
  };
  const snare = (t, g = 0.07) => {
    if (t < duration) noiseHit(ctx, dest, { t, d: 0.15, g, f0: 1800, f1: 900, peak: 0.08 });
  };
  for (let i = 0; i * chordLen < duration; i++) {
    const t0 = i * chordLen, ch = score.chords[i % score.chords.length];
    const span = Math.min(chordLen, duration - t0);
    if (trackId === 'studio') {
      padChord(ctx, dest, ch, t0, span + 0.6);
      for (let b = 0; b < 8; b += 2) note(ch[0] - 24, t0 + b * beat, beat * 1.9, 0.16);
      if (loop || i > 0) {
        const seq = [ch[0] + 12, ch[1] + 12, ch[2] + 12, ch[1] + 12];
        for (let k = 0; k < 16; k++) note(seq[k % 4], t0 + k * beat / 2, 0.32, 0.05);
      }
    } else if (trackId === 'cinema') {
      padChord(ctx, dest, [...ch, ch[0] - 12], t0, span + 0.6, { g: 0.016, cutoff: 850, attack: 1.1 });
      for (const b of [0, 3, 4, 6.5]) note(ch[0] - 12, t0 + b * beat, beat * 1.4, 0.13, 'sine');
      for (const [b, n] of [[1, ch[2] + 12], [5, ch[1] + 12], [7, ch[0] + 24]]) pick(n, t0 + b * beat, 1.6, 0.035, 'bell');
    } else if (trackId === 'bright') {
      for (const b of [0, 1.5, 2, 3.5]) for (let j = 0; j < ch.length; j++) pick(ch[j], t0 + b * beat + j * 0.012, 0.34, 0.065, 'keys');
      for (const b of [0, 1, 2, 2.75, 3.5]) note(ch[0] - 12, t0 + b * beat, 0.24, 0.12);
      const seq = [2, 1, 0, 1, 2, 2, 1, 0];
      for (let k = 0; k < seq.length; k++) pick(ch[seq[k]] + 12, t0 + k * beat / 2, 0.25, 0.04, 'bell');
    } else if (trackId === 'calm') {
      padChord(ctx, dest, ch, t0, span + 0.6, { type: 'sine', g: 0.027, cutoff: 1800, attack: 0.8 });
      note(ch[0] - 12, t0, beat * 2.8, 0.1, 'sine');
      note(ch[0] - 12, t0 + 3 * beat, beat * 2.8, 0.08, 'sine');
      for (const [b, j] of [[0.5, 2], [2, 3], [3.5, 1], [5, 2]]) pick(ch[j] + 12, t0 + b * beat, 1.5, 0.04, 'bell');
    } else if (trackId === 'modern') {
      for (const b of [0, 0.75, 1.5, 2.5, 3.25]) for (const n of ch) pick(n + 12, t0 + b * beat, 0.17, 0.018, 'synth');
      for (const b of [0, 0.75, 1.75, 2, 2.75, 3.5]) note(ch[0] - 12, t0 + b * beat, 0.18, 0.1, 'sawtooth');
    } else if (trackId === 'warm') {
      for (let b = 0; b < 12; b++) {
        const n = ch[[0, 2, 1, 2, 1, 2][b % 6]] + (b % 6 === 0 ? 0 : 12);
        pick(n, t0 + b * beat, 0.65, b % 3 === 0 ? 0.065 : 0.045, 'guitar');
        if (b % 3 === 0) note(ch[0] - 12, t0 + b * beat, beat * 2.6, 0.12, 'sine');
      }
    } else if (trackId === 'luxury') {
      for (const b of [0, 1 + 2 / 3, 3, 4.5, 6 + 2 / 3]) for (let j = 1; j < ch.length; j++) {
        pick(ch[j], t0 + b * beat + j * 0.009, 0.9, 0.034, 'rhodes');
      }
      const next = score.chords[(i + 1) % score.chords.length][0];
      const bass = [ch[0] - 12, ch[1] - 12, ch[2] - 12, ch[0], ch[0] - 12, ch[2] - 12, next - 13, next - 12];
      for (let b = 0; b < bass.length; b++) note(bass[b], t0 + b * beat, beat * 0.82, 0.1, 'sine');
      for (const [b, j] of [[2 + 2 / 3, 4], [5 + 2 / 3, 3]]) pick(ch[j] + 12, t0 + b * beat, 0.65, 0.022, 'rhodes');
    } else if (trackId === 'acoustic') {
      for (let b = 0; b < 8; b++) {
        if (b % 2 === 0) note(ch[0] - 12 + (b % 4 === 2 ? 7 : 0), t0 + b * beat, beat * 1.8, 0.1, 'sine');
        const j = [0, 2, 1, 3, 0, 1, 2, 3][b];
        pick(ch[j] + (j === 0 ? 0 : 12), t0 + (b + 0.5) * beat, 0.95, 0.052, 'nylon');
      }
      for (const b of [1.5, 5.5]) for (let j = 0; j < ch.length; j++) pick(ch[j], t0 + b * beat + j * 0.018, 1.1, 0.033, 'nylon');
    } else if (trackId === 'ambient') {
      padChord(ctx, dest, ch, t0, span + 1.8, { type: 'triangle', g: 0.018, cutoff: 950, attack: 1.6 });
      note(ch[0] - 12, t0, chordLen * 0.95, 0.075, 'sine');
      for (const [b, j] of [[1.5, 2], [4.25, 3], [6.5, 1]]) pick(ch[j] + 12, t0 + b * beat, 2.1, 0.028, 'bell');
    } else if (trackId === 'upbeat') {
      for (const b of [0.5, 1.5, 2.5, 3.5]) for (const n of ch) pick(n, t0 + b * beat, 0.21, 0.04, 'brass');
      for (let k = 0; k < 8; k++) note(ch[0] - (k % 2 ? 12 : 24), t0 + k * beat / 2, beat * 0.36, 0.115);
      for (const [b, j] of [[0, 2], [0.75, 1], [1.5, 2], [2.75, 0]]) pick(ch[j] + 12, t0 + b * beat, 0.24, 0.035, 'brass');
    }
  }
  for (let i = 0; i * bar < duration; i++) {
    const t = i * bar;
    if (trackId === 'studio' && (loop || i >= 4)) {
      for (let b = 0; b < 4; b++) { kick(t + b * beat, 0.32); hat(t + (b + 0.5) * beat, 0.035, 0.07); }
    } else if (trackId === 'cinema') {
      kick(t, 0.3);
      if (i % 2) {
        kick(t + 2.5 * beat, 0.18);
        snare(t + 3 * beat, 0.045);
      }
    } else if (trackId === 'bright') {
      kick(t); kick(t + 2 * beat);
      snare(t + beat); snare(t + 3 * beat);
      for (let k = 0; k < 8; k++) hat(t + k * beat / 2, k % 2 ? 0.03 : 0.015);
    } else if (trackId === 'modern') {
      for (const b of [0, 1.75, 2, 3.5]) kick(t + b * beat);
      snare(t + beat, 0.09); snare(t + 3 * beat, 0.09);
      for (let k = 0; k < 16; k++) hat(t + k * beat / 4, k % 4 === 2 ? 0.03 : 0.012);
    } else if (trackId === 'warm') {
      for (const b of [1, 2, 4, 5]) hat(t + b * beat, 0.012, 0.08);
      for (const b of [0, 3]) note(79, t + b * beat, 0.045, 0.025, 'sine');
    } else if (trackId === 'luxury') {
      kick(t, 0.09); kick(t + 2 * beat, 0.065);
      snare(t + beat, 0.025); snare(t + 3 * beat, 0.025);
      for (let b = 0; b < 4; b++) { hat(t + b * beat, 0.01, 0.1); hat(t + (b + 2 / 3) * beat, 0.016, 0.1); }
    } else if (trackId === 'acoustic') {
      for (const b of [1, 3]) {
        if (t + b * beat < duration) noiseHit(ctx, dest, { t: t + b * beat, d: 0.075, g: 0.025, filter: 'lowpass', f0: 650, f1: 220, peak: 0.08 });
      }
      for (const b of [1.5, 3.5]) hat(t + b * beat, 0.008, 0.09);
    } else if (trackId === 'upbeat') {
      for (let b = 0; b < 4; b++) { kick(t + b * beat, 0.22); hat(t + (b + 0.5) * beat, 0.038, 0.13); }
      snare(t + beat, 0.065); snare(t + 3 * beat, 0.065);
    }
  }
}

// Loop 8 ô nhịp; LRU giữ tối đa 64 MiB PCM, không loại tác vụ đang dựng để luôn chia sẻ cùng promise.
const loops = new Map();
const LOOP_CACHE_BYTES = 64 * 1024 * 1024;
let loopBytes = 0;
export function musicLoop(sr = 48000, trackId = 'studio') {
  if (!validTrack(trackId)) return Promise.reject(trackError());
  if (!Number.isInteger(sr) || sr <= 0) return Promise.reject(new RangeError('Tần số lấy mẫu phải là số nguyên dương.'));
  const key = `${sr}:${trackId}`;
  if (!loops.has(key)) {
    const score = SCORES[trackId], duration = 60 / MUSIC_TRACKS[trackId].bpm * score.beats * 8;
    const entry = { promise: null, bytes: 0 };
    const pending = Promise.resolve().then(() => {
      const ctx = new OfflineAudioContext(2, Math.ceil((duration + 2.4) * sr), sr);
      synthMusic(ctx, ctx.destination, duration, true, trackId);
      return ctx.startRendering();
    }).then((buf) => {
      // cộng phần âm vang sau điểm cuối vào đầu đoạn -> chỗ nối không bị hụt tiếng
      const n = Math.round(duration * sr), out = new AudioBuffer({ numberOfChannels: 2, length: n, sampleRate: sr });
      for (let c = 0; c < 2; c++) {
        const s = buf.getChannelData(c), d = out.getChannelData(c);
        d.set(s.subarray(0, n));
        for (let i = n; i < s.length; i++) d[i - n] += s[i];
      }
      entry.bytes = out.numberOfChannels * out.length * Float32Array.BYTES_PER_ELEMENT;
      loopBytes += entry.bytes;
      for (const [oldKey, old] of loops) {
        if (loopBytes <= LOOP_CACHE_BYTES) break;
        if (!old.bytes) continue;
        loops.delete(oldKey);
        loopBytes -= old.bytes;
      }
      return out;
    });
    entry.promise = pending;
    loops.set(key, entry);
    pending.catch(() => { if (loops.get(key) === entry) loops.delete(key); });
  }
  const entry = loops.get(key);
  loops.delete(key);
  loops.set(key, entry);
  return entry.promise;
}

const whoosh = (ctx, dest, t, g = 0.22) => noiseHit(ctx, dest, { t: Math.max(0, t - 0.35), d: 0.9, g, f0: 250, fm: 2600, f1: 500, peak: 0.45 });
const impact = (ctx, dest, t) => {
  tone(ctx, dest, { f: 95, f2: 38, t, d: 1.1, g: 0.5, a: 0.004 });
  noiseHit(ctx, dest, { t, d: 0.5, g: 0.12, filter: 'lowpass', f0: 1800, f1: 200, peak: 0.05 });
};
const ping = (ctx, dest, t) => {
  tone(ctx, dest, { f: 1320, t, d: 0.55, g: 0.09, a: 0.003 });
  tone(ctx, dest, { f: 1980, t, d: 0.3, g: 0.03, a: 0.003 });
};
const ding = (ctx, dest, t) => {
  tone(ctx, dest, { f: 1568, t, d: 0.9, g: 0.07, a: 0.004 });
  tone(ctx, dest, { f: 2349, t: t + 0.07, d: 1.0, g: 0.05, a: 0.004 });
};

// SFX theo cảnh: vút khi chuyển cảnh, "bùm" khi chạm lô đất, "ting" khi hiện thẻ tiện ích / điểm mốc
export function synthSfx(ctx, dest, scenes) {
  for (const s of scenes) {
    if (s.name === 'intro') { noiseHit(ctx, dest, { t: 0.2, d: s.dur * 0.95, g: 0.2, f0: 3500, f1: 250, peak: 0.6 }); continue; }
    if (s.name === 'zoomlot') { impact(ctx, dest, s.start); ding(ctx, dest, s.start + s.dur * 0.15); continue; }
    whoosh(ctx, dest, s.start);
    for (const q of s.pings || []) ping(ctx, dest, s.start + s.dur * q); // radar quét trúng tiện ích
    // thẻ tên hiện ở khoảng 74% cảnh dẫn đường (xem chaseCamFn trong scenes.js)
    if (s.name === 'poi' || s.name === 'region') ding(ctx, dest, s.start + s.dur * 0.74);
    if (s.name === 'outro') impact(ctx, dest, s.start + 0.3);
  }
}
