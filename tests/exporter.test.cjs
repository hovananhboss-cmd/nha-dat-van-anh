const assert = require('node:assert/strict');
const { getEventListeners } = require('node:events');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const { runInNewContext } = require('node:vm');

const source = readFileSync(path.join(__dirname, '..', 'js', 'exporter.js'), 'utf8')
  .replace(/^import .*;\r?\n/gm, '')
  .replace(/^export /gm, '');

function harness(options = {}) {
  const log = { video: [], audio: [], frames: [], samples: [], probes: [], chunks: [], finalized: 0, progress: [] };
  const controller = new AbortController();
  log.signal = controller.signal;
  function encoderClass(kind) {
    return class {
      static async isConfigSupported(cfg) {
        log.probes.push(cfg.codec);
        if (options.probe) return options.probe(kind, cfg, controller);
        return { supported: kind === 'video' || options.audioCodec !== false };
      }
      constructor(callbacks) {
        this.callbacks = callbacks;
        this.state = 'unconfigured';
        this.encoded = [];
        this.closed = 0;
        log[kind].push(this);
      }
      configure(cfg) {
        this.cfg = cfg;
        if (options.configure) options.configure(kind, this, controller);
        this.state = 'configured';
      }
      get encodeQueueSize() {
        return options.queue ? options.queue(kind, this, controller) : 0;
      }
      encode(data, cfg) {
        this.encoded.push({ timestamp: data.timestamp, duration: data.duration, cfg, data: data.data });
        if (options.encode) options.encode(kind, this, controller);
        this.callbacks.output({ timestamp: data.timestamp }, { decoderConfig: this.cfg });
      }
      flush() {
        return options.flush ? options.flush(kind, this, controller) : Promise.resolve();
      }
      close() {
        this.closed++;
        this.state = 'closed';
        if (options.close) options.close(kind, this);
      }
    };
  }
  function dataClass(kind) {
    return class {
      constructor(canvasOrInit, init) {
        Object.assign(this, init || canvasOrInit);
        this.closed = 0;
        log[kind].push(this);
      }
      close() {
        this.closed++;
        if (options.closeData) options.closeData(kind);
      }
    };
  }
  const Mux = {
    ArrayBufferTarget: class { buffer = new ArrayBuffer(4); },
    Muxer: class {
      constructor(cfg) { log.muxerConfig = cfg; }
      addVideoChunk(chunk, meta) {
        if (options.chunk) options.chunk('video');
        log.chunks.push({ kind: 'video', chunk, meta });
      }
      addAudioChunk(chunk, meta) {
        if (options.chunk) options.chunk('audio');
        log.chunks.push({ kind: 'audio', chunk, meta });
      }
      finalize() {
        if (options.finalize) options.finalize();
        log.finalized++;
      }
    },
  };
  const context = {
    Blob, Float32Array, performance, setTimeout, clearTimeout,
    window: { Mp4Muxer: Mux },
    document: { createElement: () => ({ getContext: () => ({ clearRect() {}, drawImage() {} }) }) },
    VideoEncoder: encoderClass('video'), AudioEncoder: encoderClass('audio'),
    VideoFrame: dataClass('frames'), AudioData: dataClass('samples'),
  };
  if (options.missingAudioEncoder) delete context.AudioEncoder;
  if (options.missingAudioData) delete context.AudioData;
  const { exportVideo } = runInNewContext(`${source}\n;({ exportVideo });`, context);
  const duration = options.duration || 0.1;
  const audio = {
    sampleRate: 48000, numberOfChannels: 2, length: Math.ceil(duration * 48000),
    getChannelData(c) { return new Float32Array(this.length).fill(c + 1); },
  };
  const timeline = {
    duration,
    applyMap(t) { if (options.applyMap) options.applyMap(t, controller); },
    prepare(t) { return options.prepare ? options.prepare(t, controller) : Promise.resolve(); },
    drawOverlay() {},
  };
  const stage = {
    map: { getCanvas: () => ({}) },
    settle() { return options.settle ? options.settle(controller) : Promise.resolve(); },
  };
  return {
    log, controller,
    run: () => exportVideo({
      timeline, stage, width: 320, height: 180, fps: 30,
      audio: options.audio ? audio : null, signal: controller.signal,
      onProgress: (...args) => { log.progress.push(args); if (options.progress) options.progress(controller); },
    }),
  };
}

function assertClosed(log) {
  for (const group of ['video', 'audio', 'frames', 'samples']) {
    for (const resource of log[group]) assert.equal(resource.closed, 1, group);
  }
  assert.equal(getEventListeners(log.signal, 'abort').length, 0);
}

async function bounded(promise) {
  let timer;
  try {
    return await Promise.race([
      promise,
      new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('Xuất chưa dừng sau 500 ms')), 500); }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

test('Xuất im lặng giữ timestamp, keyframe và cấu hình muxer; đóng đủ tài nguyên', async () => {
  const h = harness({ missingAudioEncoder: true, missingAudioData: true });
  const result = await h.run();
  assert.equal(result.blob.type, 'video/mp4');
  assert.equal(result.audioCodec, null);
  assert.equal(h.log.finalized, 1);
  assert.equal(h.log.audio.length, 0);
  assert.equal(h.log.muxerConfig.audio, undefined);
  assert.equal(h.log.muxerConfig.firstTimestampBehavior, 'offset');
  assert.deepEqual(h.log.frames.map(f => f.timestamp), [0, 33333, 66667]);
  assert.deepEqual(h.log.video[0].encoded.map(f => f.cfg.keyFrame), [true, false, false]);
  assertClosed(h.log);
});

test('Xuất AAC/Opus giữ mẫu planar và timestamp, dùng Opus khi AAC không có', async () => {
  for (const codec of ['mp4a.40.2', 'opus']) {
    const h = harness({ audio: true, probe: async (kind, cfg) => ({ supported: kind === 'video' || cfg.codec === codec }) });
    const result = await h.run();
    assert.equal(result.audioCodec, codec === 'opus' ? 'opus' : 'aac');
    assert.equal(h.log.finalized, 1);
    assert.deepEqual(h.log.samples.map(s => s.timestamp), [0, 85333]);
    assert.equal(h.log.samples[0].numberOfFrames, 4096);
    assert.equal(h.log.samples[1].numberOfFrames, 704);
    assert.equal(h.log.samples[0].data[0], 1);
    assert.equal(h.log.samples[0].data[4096], 2);
    assert.equal(h.log.chunks.filter(c => c.kind === 'audio').length, 2);
    assertClosed(h.log);
  }
});

test('Âm thanh đã chọn nhưng thiếu codec/API phải báo lỗi tiếng Việt', async () => {
  for (const options of [
    { audioCodec: false }, { missingAudioEncoder: true }, { missingAudioData: true },
    { probe(kind) { if (kind === 'audio') throw new Error('Codec không khả dụng'); return { supported: true }; } },
  ]) {
    const h = harness({ audio: true, ...options });
    await assert.rejects(h.run(), /không hỗ trợ.*âm thanh.*AAC.*Opus/i);
    assert.equal(h.log.finalized, 0);
    assert.equal(h.log.video.length, 0);
    assertClosed(h.log);
  }
});

test('Lỗi encode/callback luôn đóng frame/AudioData và encoder, không che lỗi gốc', async () => {
  for (const failingKind of ['video', 'audio']) {
    for (const mode of ['throw', 'callback']) {
      const primary = new Error(`Lỗi encode ${failingKind} ${mode}`);
      const h = harness({
        audio: true,
        encode(kind, encoder) {
          if (kind !== failingKind) return;
          if (mode === 'throw') throw primary;
          encoder.callbacks.error(primary);
        },
        closeData(group) { if (group === (failingKind === 'video' ? 'frames' : 'samples')) throw new Error('Lỗi đóng dữ liệu'); },
        close(kind) { if (kind === failingKind) throw new Error('Lỗi đóng encoder'); },
      });
      await assert.rejects(h.run(), error => error === primary);
      assert.equal(h.log.finalized, 0);
      assertClosed(h.log);
    }
  }
});

test('Lỗi configure, dựng khung hình, progress và finalize đều dọn encoder', async () => {
  for (const kind of ['video', 'audio']) {
    const primary = new Error(`Lỗi configure ${kind}`);
    const h = harness({ audio: true, configure(currentKind) { if (currentKind === kind) throw primary; } });
    await assert.rejects(h.run(), error => error === primary);
    assertClosed(h.log);
    assert.equal(h.log.finalized, 0);
  }
  for (const point of ['applyMap', 'settle', 'prepare', 'progress', 'finalize']) {
    const primary = new Error(`Lỗi ${point}`);
    const h = harness({ [point]() { throw primary; } });
    await assert.rejects(h.run(), error => error === primary);
    assertClosed(h.log);
    assert.equal(h.log.finalized, 0);
  }
});

test('Lỗi callback encoder hoặc muxer không được trả thành video thành công', async () => {
  for (const kind of ['video', 'audio']) {
    for (const point of ['encode', 'flush', 'chunk']) {
      const primary = new Error(`Lỗi callback ${kind} ${point}`);
      const h = harness({
        audio: true,
        [point](currentKind, encoder) {
          if (currentKind !== kind) return Promise.resolve();
          if (point === 'chunk') throw primary;
          encoder.callbacks.error(primary);
          return Promise.resolve();
        },
      });
      await assert.rejects(h.run(), error => error === primary);
      assert.equal(h.log.finalized, 0);
      assertClosed(h.log);
    }
  }
});

test('Hủy trước khi bắt đầu không dò codec hay tạo encoder', async () => {
  const h = harness();
  h.controller.abort();
  await assert.rejects(h.run(), /Đã huỷ/);
  assert.equal(h.log.probes.length, 0);
  assert.equal(h.log.video.length, 0);
  assertClosed(h.log);
});

test('Hủy khi chờ codec, settle, prepare hoặc flush chưa hoàn tất phải dừng có giới hạn', async () => {
  for (const point of ['probe', 'settle', 'prepare', 'flush']) {
    for (const kind of point === 'probe' || point === 'flush' ? ['video', 'audio'] : ['video']) {
      const hook = (...args) => {
        if (point === 'probe' || point === 'flush') {
          if (args[0] !== kind) return Promise.resolve({ supported: true });
        }
        setTimeout(() => args.at(-1).abort(), 0);
        return new Promise((_, reject) => { if (point === 'flush') args[1].rejectFlush = reject; });
      };
      const h = harness({
        audio: true, [point]: hook,
        close(_, encoder) { if (encoder.rejectFlush) encoder.rejectFlush(new Error('Flush bị đóng')); },
      });
      await assert.rejects(bounded(h.run()), /Đã huỷ/, `${point} ${kind}`);
      assert.equal(h.log.finalized, 0);
      assertClosed(h.log);
    }
  }
});

test('Hủy hoặc lỗi trong hàng đợi video/audio phải dừng và dọn tài nguyên', async t => {
  for (const kind of ['video', 'audio']) {
    for (const mode of ['abort', 'error']) {
      const primary = new Error(`Lỗi hàng đợi ${kind}`);
      let blocked = true;
      let scheduled = false;
      t.after(() => { blocked = false; });
      const h = harness({
        audio: true,
        queue(currentKind, encoder, controller) {
          if (currentKind !== kind || !blocked) return 0;
          if (!scheduled) {
            scheduled = true;
            setTimeout(() => mode === 'abort' ? controller.abort() : encoder.callbacks.error(primary), 0);
          }
          return 100;
        },
      });
      await assert.rejects(bounded(h.run()), error => mode === 'abort' ? /Đã huỷ/.test(error.message) : error === primary);
      assert.equal(h.log.finalized, 0);
      assertClosed(h.log);
    }
  }
});

test('Lỗi encoder khi flush vẫn pending phải trả lỗi và đóng encoder', async () => {
  for (const kind of ['video', 'audio']) {
    const primary = new Error(`Lỗi flush ${kind}`);
    const h = harness({
      audio: true,
      flush(currentKind, encoder) {
        if (currentKind !== kind) return Promise.resolve();
        setTimeout(() => encoder.callbacks.error(primary), 0);
        return new Promise((_, reject) => { encoder.rejectFlush = reject; });
      },
      close(_, encoder) { if (encoder.rejectFlush) encoder.rejectFlush(new Error('Flush bị đóng')); },
    });
    await assert.rejects(bounded(h.run()), error => error === primary);
    assert.equal(h.log.finalized, 0);
    assertClosed(h.log);
  }
});

test('Hủy ở tiến độ cuối không được flush/finalize thành công', async () => {
  const h = harness({ duration: 1 / 30, progress(controller) { controller.abort(); } });
  await assert.rejects(h.run(), /Đã huỷ/);
  assert.equal(h.log.finalized, 0);
  assertClosed(h.log);
});

test('Lỗi callback lúc chờ settle/prepare phải ngắt chờ và không tạo frame', async () => {
  for (const point of ['settle', 'prepare']) {
    const primary = new Error(`Lỗi mã hóa lúc ${point}`);
    const h = harness({
      [point]() {
        setTimeout(() => h.log.video[0].callbacks.error(primary), 0);
        return new Promise(() => {});
      },
    });
    await assert.rejects(bounded(h.run()), error => error === primary);
    assert.equal(h.log.frames.length, 0);
    assert.equal(h.log.finalized, 0);
    assertClosed(h.log);
  }
});

test('Hủy trong vòng âm thanh hoặc ngay trước finalize không được thành công', async () => {
  for (const point of ['encode', 'close']) {
    const h = harness({
      audio: true,
      [point](kind) { if (kind === 'audio') h.controller.abort(); },
    });
    await assert.rejects(h.run(), /Đã huỷ/);
    if (point === 'encode') assert.equal(h.log.samples.length, 1);
    assert.equal(h.log.finalized, 0);
    assertClosed(h.log);
  }
});

function audioBuffer(value = 1, duration = 0.25, sampleRate = 48000) {
  const samples = new Float32Array(Math.ceil(duration * sampleRate)).fill(value);
  return { sampleRate, length: samples.length, numberOfChannels: 1, getChannelData: () => samples };
}

function mixHarness(options = {}) {
  const log = { contexts: [], loops: [], effects: [] };
  class Param {
    value = 1;
    events = [];
    event(kind, value, time) {
      assert.ok(Number.isFinite(value));
      assert.ok(Number.isFinite(time) && time >= 0);
      assert.ok(!this.events.length || time >= this.events.at(-1).time, 'Gain envelope không được quay ngược thời gian');
      this.events.push({ kind, value, time });
    }
    setValueAtTime(value, time) { this.event('set', value, time); }
    linearRampToValueAtTime(value, time) { this.event('linear', value, time); }
    at(time) {
      let last = { value: this.value, time: 0 };
      for (const event of this.events) {
        if (time < event.time) {
          return event.kind === 'linear' ? last.value + (event.value - last.value) * (time - last.time) / (event.time - last.time) : last.value;
        }
        last = event;
      }
      return last.value;
    }
  }
  class Context {
    constructor(channels, length, sampleRate) {
      Object.assign(this, { channels, length, sampleRate, sources: [], gains: [], destination: {} });
      log.contexts.push(this);
    }
    createGain() {
      const gain = { gain: new Param(), connect: dest => dest };
      this.gains.push(gain);
      return gain;
    }
    createBufferSource() {
      const source = {
        loop: false,
        connect(gain) { this.gain = gain.gain; return gain; },
        start(time) { this.time = time; },
      };
      this.sources.push(source);
      return source;
    }
    async startRendering() {
      if (options.render) return options.render(this);
      const data = new Float32Array(this.length);
      for (const src of this.sources) {
        const samples = src.buffer.getChannelData(0), start = Math.round(src.time * this.sampleRate);
        for (let i = start; i < data.length; i++) {
          let n = Math.floor((i - start) * src.buffer.sampleRate / this.sampleRate);
          if (n >= samples.length && !src.loop) break;
          if (src.loop) n %= samples.length;
          data[i] += samples[n] * src.gain.at(i / this.sampleRate);
        }
      }
      return { sampleRate: this.sampleRate, length: this.length, numberOfChannels: this.channels, getChannelData: () => data };
    }
  }
  const { mixAudio } = runInNewContext(`${source}\n;({ mixAudio });`, {
    OfflineAudioContext: Context,
    MUSIC_TRACKS: Object.fromEntries(['studio', 'cinema', 'bright', 'calm', 'modern', 'warm'].map(id => [id, {}])),
    async musicLoop(...args) { log.loops.push(args); return options.loop ? options.loop(...args) : audioBuffer(0.1, 1); },
    synthSfx(ctx, gain, scenes) { log.effects.push({ ctx, gain, scenes }); },
  });
  return { mixAudio, log };
}

test('Trộn narration đúng start tuyệt đối, chồng đoạn và cắt đúng thời lượng video', async () => {
  const h = mixHarness();
  const result = await h.mixAudio({
    duration: 1.1, voiceDelay: 0.7, voiceVolume: 0.5,
    narration: [
      { buffer: audioBuffer(0.4, 0.4, 44100), start: 0.6 },
      { buffer: audioBuffer(0.2, 0.3), start: 0.2 },
      { buffer: audioBuffer(0.6, 1), start: 0.9 },
    ],
  });
  assert.equal(result.length, Math.ceil(1.1 * 48000));
  const data = result.getChannelData(0);
  for (const [time, expected] of [[0.1, 0], [0.3, 0.1], [0.55, 0], [0.7, 0.2], [0.95, 0.5], [1.05, 0.3]]) {
    assert.ok(Math.abs(data[Math.round(time * 48000)] - expected) < 1e-6, `Mẫu lời đọc tại ${time}s`);
  }
  assert.deepEqual(h.log.contexts[0].sources.map(s => s.time), [0.6, 0.2, 0.9]);
  assert.equal(h.log.contexts[0].sources.some(s => s.loop), false);
});

test('Giọng đọc cũ vẫn dùng voiceDelay; narration dùng start riêng và chung voiceVolume', async () => {
  const h = mixHarness();
  const result = await h.mixAudio({
    duration: 1, voice: audioBuffer(0.2, 0.2), voiceDelay: 0.5, voiceVolume: 0.5,
    narration: [{ buffer: audioBuffer(0.4, 0.1), start: 0.1 }],
  });
  const data = result.getChannelData(0);
  assert.equal(data[0], 0);
  assert.ok(Math.abs(data[4800] - 0.2) < 1e-6);
  assert.ok(Math.abs(data[24000] - 0.1) < 1e-6);
  assert.deepEqual(h.log.contexts[0].sources.map(s => s.time), [0.5, 0.1]);
});

test('musicTrack chuyển đúng bài; nhạc tải lên ưu tiên và narration làm nhỏ nhạc/SFX như voice cũ', async () => {
  for (const uploaded of [false, true]) for (const narration of [[], [{ buffer: audioBuffer(), start: 0.3 }]]) {
    const h = mixHarness(), music = uploaded ? audioBuffer(0.1, 0.01) : null;
    const scenes = [{ name: 'intro', start: 0, dur: 1 }];
    await h.mixAudio({ duration: 4, music, bgm: true, musicTrack: 'warm', musicVolume: 0.4, narration, sfx: scenes });
    assert.deepEqual(h.log.loops, uploaded ? [] : [[48000, 'warm']]);
    const background = h.log.contexts[0].sources[0];
    assert.equal(background.loop, true);
    assert.equal(background.time, 0);
    if (uploaded) assert.equal(background.buffer, music);
    const full = 0.4 * (uploaded ? 1 : 2.5);
    assert.ok(Math.abs(background.gain.at(2) - full) < 1e-9, 'Ngoài lời đọc nhạc giữ đủ mức');
    assert.equal(h.log.effects[0].scenes, scenes);
    assert.equal(h.log.effects[0].gain.gain.value, narration.length ? 0.6 : 0.9);
  }
  const h = mixHarness();
  await h.mixAudio({ duration: 0.1, bgm: true });
  assert.deepEqual(h.log.loops, [[48000, 'studio']]);
});

test('Nhạc tự hạ còn 40% khi có lời đọc, lên lại sau lời và không phập phồng giữa hai câu gần nhau', async () => {
  const h = mixHarness();
  await h.mixAudio({ duration: 12, music: audioBuffer(0.1, 0.01), musicVolume: 0.5, narration: [
    { buffer: audioBuffer(0.2, 1), start: 2 }, { buffer: audioBuffer(0.2, 1), start: 3.8 }, { buffer: audioBuffer(0.2, 1), start: 8 },
  ] });
  const { gain } = h.log.contexts[0].sources[0];
  for (const [time, expected] of [[1.5, 0.5], [2, 0.2], [2.9, 0.2], [3.4, 0.2], [4.7, 0.2], [5.4, 0.5], [7, 0.5], [8.5, 0.2], [9.6, 0.5], [12, 0]]) {
    assert.ok(Math.abs(gain.at(time) - expected) < 1e-9, `Mức nhạc tại ${time}s là ${gain.at(time)}, cần ${expected}`);
  }
});

test('Fade nhạc ngắn vẫn tăng rồi giảm trong duration, kể cả video một mẫu', async () => {
  for (const duration of [1 / 48000, 0.01, 0.3, 1, 2]) {
    const h = mixHarness();
    const result = await h.mixAudio({ duration, music: audioBuffer(0.1, 0.001) });
    const events = h.log.contexts[0].sources[0].gain.events;
    assert.equal(events[0].time, 0);
    assert.equal(events.at(-1).time, duration);
    assert.equal(events.at(-1).value, 0);
    assert.ok(events.every(e => e.time <= duration));
    if (duration > 1 / 48000) assert.ok(result.getChannelData(0).some(v => v > 0), 'Không bị fade ngược thành im lặng');
    assert.equal(result.length, Math.ceil(duration * 48000));
  }
});

test('Không có âm thanh trả null; dữ liệu trộn sai phải báo lỗi trước khi dựng', async () => {
  const h = mixHarness();
  assert.equal(await h.mixAudio({ duration: 2 }), null);
  assert.equal(await h.mixAudio({ duration: 2, narration: [], sfx: [] }), null);
  for (const bad of [
    { duration: 0 }, { duration: NaN }, { duration: -1 }, { duration: Infinity },
    { voiceDelay: -0.1 }, { voiceVolume: Infinity }, { musicVolume: -1 },
    { narration: null }, { narration: {} }, { narration: [null] },
    { narration: [{ start: -1, buffer: audioBuffer() }] },
    { narration: [{ start: NaN, buffer: audioBuffer() }] },
    { narration: [{ start: 0, buffer: {} }] },
    { voice: false }, { music: {} }, { bgm: 'yes' }, { sfx: {} },
    { musicTrack: 'missing' }, { musicTrack: '__proto__' },
  ]) await assert.rejects(h.mixAudio({ duration: 2, ...bad }), /hợp lệ|hữu hạn|danh sách|boolean/);
  assert.equal(h.log.contexts.length, 0);
});

test('Lỗi tổng hợp/trộn giữ nguyên lỗi gốc và cho phép gọi lại', async () => {
  const primary = new Error('Không dựng được nhạc');
  let failed = false;
  const h = mixHarness({ loop() { if (!failed) { failed = true; throw primary; } return audioBuffer(); } });
  await assert.rejects(h.mixAudio({ duration: 1, bgm: true }), error => error === primary);
  assert.equal(h.log.contexts.length, 0);
  assert.ok(await h.mixAudio({ duration: 1, bgm: true }));
  const broken = mixHarness({ render() { throw primary; } });
  await assert.rejects(broken.mixAudio({ duration: 1, voice: audioBuffer() }), error => error === primary);
});
