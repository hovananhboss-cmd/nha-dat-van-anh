const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const { runInNewContext } = require('node:vm');

const source = readFileSync(path.join(__dirname, '..', 'js', 'sound.js'), 'utf8').replace(/^export /gm, '');

class BufferMock {
  constructor({ numberOfChannels, length, sampleRate }) {
    this.numberOfChannels = numberOfChannels;
    this.length = length;
    this.sampleRate = sampleRate;
    this.duration = length / sampleRate;
    this.channels = Array.from({ length: numberOfChannels }, () => new Float32Array(length));
  }
  getChannelData(c) { return this.channels[c]; }
}

function harness(options = {}) {
  const contexts = [];
  class Param {
    value = 0;
    events = [];
    event(kind, value, time) {
      assert.ok(Number.isFinite(value));
      assert.ok(Number.isFinite(time) && time >= 0, `Mốc âm thanh sai: ${time}`);
      assert.ok(!this.events.length || time >= this.events.at(-1).time, 'Envelope phải theo thứ tự thời gian');
      if (kind === 'exp') assert.ok(value > 0);
      this.events.push({ kind, value, time });
    }
    setValueAtTime(v, t) { this.event('set', v, t); }
    linearRampToValueAtTime(v, t) { this.event('linear', v, t); }
    exponentialRampToValueAtTime(v, t) { this.event('exp', v, t); }
  }
  class Node {
    constructor(kind) {
      this.kind = kind;
      this.connections = [];
      this.frequency = new Param();
      this.detune = new Param();
      this.gain = new Param();
      this.Q = new Param();
    }
    connect(node) { this.connections.push(node); return node; }
    start(time, offset = 0) {
      assert.ok(Number.isFinite(time) && time >= 0);
      this.startTime = time;
      this.offset = offset;
    }
    stop(time) { assert.ok(time >= this.startTime); this.stopTime = time; }
  }
  class Context {
    constructor(channels = 2, length = 48000, sampleRate = 48000) {
      if (options.construct) options.construct();
      Object.assign(this, { channels, length, sampleRate, nodes: [], destination: {} });
      contexts.push(this);
    }
    createNode(kind) { const node = new Node(kind); this.nodes.push(node); return node; }
    createOscillator() { return this.createNode('oscillator'); }
    createBufferSource() { return this.createNode('buffer'); }
    createGain() { return this.createNode('gain'); }
    createBiquadFilter() { return this.createNode('filter'); }
    createBuffer(numberOfChannels, length, sampleRate) { return new BufferMock({ numberOfChannels, length, sampleRate }); }
    startRendering() {
      if (options.render) return options.render(this);
      return Promise.resolve(new BufferMock({ numberOfChannels: this.channels, length: this.length, sampleRate: this.sampleRate }));
    }
  }
  const api = runInNewContext(`${source}\n;({ MUSIC_TRACKS, synthMusic, musicLoop, synthSfx });`, {
    OfflineAudioContext: Context, AudioBuffer: BufferMock,
    Math: Object.assign(Object.create(Math), { random() { throw new Error('Không được dùng Math.random'); } }),
  });
  return { ...api, Context, contexts };
}

function score(ctx) {
  return ctx.nodes.map(node => ({
    kind: node.kind, type: node.type, frequency: node.frequency.value,
    notes: node.frequency.events, start: node.startTime, stop: node.stopTime,
    gain: node.gain.events, offset: node.offset,
  }));
}

test('Mười bài có nhịp, hòa âm và cách phối riêng; lời gọi cũ vẫn dùng Studio', () => {
  const h = harness(), scores = new Map();
  for (const id of Object.keys(h.MUSIC_TRACKS)) {
    const ctx = new h.Context();
    h.synthMusic(ctx, ctx.destination, 24, true, id);
    scores.set(id, score(ctx));
    assert.ok(ctx.nodes.some(n => n.kind === 'oscillator'));
    for (const meta of ['label', 'description', 'mood']) assert.ok(h.MUSIC_TRACKS[id][meta].length > 5);
  }
  assert.equal(scores.size, 10);
  for (const [id, events] of scores) for (const [other, otherEvents] of scores) {
    if (id === other) continue;
    assert.notDeepEqual(events, otherEvents, `${id}/${other}: không chỉ đổi tên bài`);
    const pitches = events.filter(n => n.kind === 'oscillator').map(n => n.notes[0]?.value || n.frequency);
    const otherPitches = otherEvents.filter(n => n.kind === 'oscillator').map(n => n.notes[0]?.value || n.frequency);
    assert.notDeepEqual(pitches, otherPitches, `${id}/${other}: hòa âm khác`);
    assert.notDeepEqual(events.filter(n => n.kind === 'oscillator').map(n => n.start), otherEvents.filter(n => n.kind === 'oscillator').map(n => n.start), `${id}/${other}: tiết tấu khác`);
  }
  const legacy = new h.Context(), explicit = new h.Context();
  h.synthMusic(legacy, legacy.destination, 4);
  h.synthMusic(explicit, explicit.destination, 4, false, 'studio');
  assert.deepEqual(score(legacy), score(explicit));
  assert.equal(scores.get('calm').some(n => n.kind === 'buffer'), false, 'Bài thư thái không có trống noise');
  assert.equal(scores.get('modern').some(n => n.type === 'square'), true);
});

test('Các bài mới giữ nhịp lơi, gảy dây, nền ngân và trống bốn phách riêng', () => {
  const h = harness(), contexts = {};
  for (const id of ['luxury', 'acoustic', 'ambient', 'upbeat']) {
    const ctx = contexts[id] = new h.Context();
    h.synthMusic(ctx, ctx.destination, 12, true, id);
  }
  const percussion = id => contexts[id].nodes.filter(n => n.kind === 'buffer').map(n => n.startTime);
  const kickTimes = id => contexts[id].nodes.filter(n => n.kind === 'oscillator' && n.frequency.events[0]?.value === 130).map(n => n.startTime);
  const closeTo = (a, b) => Math.abs(a - b) < 1e-9;
  const luxuryBeat = 60 / h.MUSIC_TRACKS.luxury.bpm;
  assert.ok(percussion('luxury').some(t => closeTo(t, luxuryBeat * 2 / 3)), 'Nhịp lơi chia ba thay vì chia đôi');
  assert.equal(percussion('luxury').some(t => closeTo(t, luxuryBeat / 2)), false);
  const acousticBeat = 60 / h.MUSIC_TRACKS.acoustic.bpm;
  const strum = contexts.acoustic.nodes.filter(n => n.kind === 'oscillator' && n.type === 'triangle' && n.frequency.events[0]?.value > 100);
  for (let j = 0; j < 4; j++) assert.ok(strum.some(n => closeTo(n.startTime, acousticBeat * 1.5 + j * 0.018)), 'Quạt bốn dây có độ trễ giữa dây');
  assert.equal(kickTimes('acoustic').length, 0, 'Nhạc mộc dùng gõ thân đàn thay trống kick');
  assert.ok(contexts.acoustic.nodes.some(n => n.kind === 'filter' && n.type === 'lowpass' && n.frequency.events[0]?.value === 650));
  assert.equal(percussion('ambient').length, 0, 'Ambient không có bộ gõ');
  assert.ok(contexts.ambient.nodes.some(n => n.kind === 'oscillator' && n.stopTime - n.startTime > 8), 'Ambient có nền âm ngân qua nhiều phách');
  const upbeatBeat = 60 / h.MUSIC_TRACKS.upbeat.bpm;
  assert.deepEqual(kickTimes('upbeat').slice(0, 4), [0, upbeatBeat, 2 * upbeatBeat, 3 * upbeatBeat]);
  const first = contexts.upbeat.nodes.find(n => n.kind === 'oscillator');
  assert.equal(first.startTime, upbeatBeat / 2, 'Hợp âm đồng xuất hiện ngoài phách');
});

test('Nhạc cực ngắn vẫn có envelope hợp lệ, không tạo nốt sau duration', () => {
  const h = harness();
  for (const duration of [1 / 48000, 0.02, 0.3]) for (const id of Object.keys(h.MUSIC_TRACKS)) {
    const ctx = new h.Context();
    h.synthMusic(ctx, ctx.destination, duration, true, id);
    for (const n of ctx.nodes.filter(n => n.startTime !== undefined)) assert.ok(n.startTime < duration);
  }
});

test('Bản phối mới xác định dù dựng xen kẽ và noise dùng chung theo sample rate', () => {
  const a = harness(), b = harness();
  for (const id of ['luxury', 'acoustic', 'ambient', 'upbeat']) {
    const first = new a.Context(), other = new b.Context();
    a.synthMusic(first, first.destination, 12, true, id);
    const interleaved = new a.Context();
    a.synthMusic(interleaved, interleaved.destination, 5, true, 'modern');
    b.synthMusic(other, other.destination, 12, true, id);
    assert.deepEqual(score(first), score(other), id);
  }
  const noise = a.contexts.flatMap(ctx => ctx.nodes.filter(n => n.kind === 'buffer').map(n => n.buffer));
  assert.ok(noise.length > 1);
  assert.ok(noise.every(buffer => buffer === noise[0]), 'Các bài không nhân bản bộ đệm noise cùng rate');
});

test('Noise và điểm bắt đầu SFX xác định, không phụ thuộc số lần dựng trước đó', () => {
  const scenes = [{ name: 'intro', start: 0, dur: 2 }, { name: 'poi', start: 2, dur: 4, pings: [0.2, 0.7] }];
  const first = harness(), second = harness();
  const a = new first.Context(), b = new first.Context(), c = new second.Context();
  first.synthSfx(a, a.destination, scenes);
  first.synthMusic(b, b.destination, 2, true, 'modern');
  first.synthSfx(b, b.destination, scenes);
  second.synthSfx(c, c.destination, scenes);
  assert.deepEqual(score(a), score(c));
  const noiseA = a.nodes.filter(n => n.kind === 'buffer');
  const noiseB = b.nodes.filter(n => n.kind === 'buffer').slice(-noiseA.length);
  const noiseC = c.nodes.filter(n => n.kind === 'buffer');
  assert.deepEqual(noiseA.map(n => n.offset), noiseB.map(n => n.offset));
  assert.deepEqual(noiseA[0].buffer.getChannelData(0), noiseC[0].buffer.getChannelData(0));
  assert.ok(noiseA[0].buffer.getChannelData(0).some(n => n !== 0));
});

test('Cache chia sẻ yêu cầu đồng thời, tách theo sample rate và bản nhạc', async () => {
  const h = harness();
  const a = h.musicLoop(), same = h.musicLoop(48000, 'studio');
  assert.equal(a, same);
  const [studio48, studio44, calm48] = await Promise.all([a, h.musicLoop(44100, 'studio'), h.musicLoop(48000, 'calm')]);
  assert.equal(h.contexts.length, 3);
  assert.equal(studio48.sampleRate, 48000);
  assert.equal(studio44.sampleRate, 44100);
  assert.notEqual(studio48, studio44);
  assert.notEqual(studio48, calm48);
  for (let i = 0; i < 50; i++) assert.equal(await h.musicLoop(), studio48, 'Không giới hạn lượt dùng cache');
  assert.equal(h.contexts.length, 3);
});

test('Metadata khớp độ dài loop và đuôi âm được cộng đúng số mẫu ở từng rate', async () => {
  let end;
  const h = harness({ render(ctx) {
    const out = new BufferMock({ numberOfChannels: 2, length: ctx.length, sampleRate: ctx.sampleRate });
    out.getChannelData(0)[0] = 0.25;
    out.getChannelData(0)[end] = 0.5;
    out.getChannelData(1)[end + 1] = -0.25;
    return Promise.resolve(out);
  } });
  for (const sr of [44100, 48000]) for (const [id, meta] of Object.entries(h.MUSIC_TRACKS)) {
    const beats = Number(meta.meter.split('/')[0]);
    const duration = 60 / meta.bpm * beats * 8;
    end = Math.round(duration * sr);
    const buffer = await h.musicLoop(sr, id);
    assert.equal(buffer.length, end);
    assert.equal(buffer.numberOfChannels, 2);
    assert.equal(buffer.getChannelData(0)[0], 0.75);
    assert.equal(buffer.getChannelData(1)[1], -0.25);
    const ctx = h.contexts.at(-1);
    assert.ok(ctx.nodes.every(n => n.stopTime === undefined || n.stopTime <= ctx.length / sr), 'Render giữ đủ đuôi âm');
  }
});

test('Cache LRU giữ dưới 64 MiB, ưu tiên bài mới dùng và chia sẻ cả khi đang dựng', async () => {
  const releases = [];
  const h = harness({ render(ctx) {
    return new Promise(resolve => releases.push(() => resolve(new BufferMock({ numberOfChannels: 2, length: ctx.length, sampleRate: ctx.sampleRate }))));
  } });
  async function finish(pending) {
    await Promise.resolve();
    releases.shift()();
    return pending;
  }
  const studio = h.musicLoop(48000, 'studio');
  await finish(studio);
  const cinema = h.musicLoop(48000, 'cinema');
  await finish(cinema);
  await finish(h.musicLoop(48000, 'bright'));
  await finish(h.musicLoop(48000, 'calm'));
  await finish(h.musicLoop(48000, 'modern'));
  await finish(h.musicLoop(48000, 'warm'));
  await finish(h.musicLoop(48000, 'luxury'));
  await finish(h.musicLoop(48000, 'acoustic'));
  assert.equal(h.musicLoop(48000, 'studio'), studio, 'Đọc cache làm bài Studio mới dùng nhất');
  const ambient = h.musicLoop(48000, 'ambient');
  assert.equal(h.musicLoop(48000, 'ambient'), ambient);
  await finish(ambient);
  assert.equal(h.musicLoop(48000, 'studio'), studio);
  const cinemaAgain = h.musicLoop(48000, 'cinema');
  assert.notEqual(cinemaAgain, cinema, 'Loại bài ít dùng nhất khi tổng PCM vượt 64 MiB');
  await finish(cinemaAgain);

  const long = h.musicLoop(96000, 'ambient');
  await Promise.resolve();
  const short = h.musicLoop(96000, 'upbeat');
  await Promise.resolve();
  releases.pop()();
  await short;
  assert.equal(h.musicLoop(96000, 'ambient'), long, 'Không loại tác vụ đang dựng');
  releases.shift()();
  await long;
});

test('Đổi nhiều sample rate không giữ vô hạn bộ đệm noise', () => {
  const h = harness(), buffers = [];
  for (const sr of [8000, 12000, 16000, 24000, 32000, 8000]) {
    const ctx = new h.Context(2, sr, sr);
    h.synthMusic(ctx, ctx.destination, 2, true, 'upbeat');
    buffers.push(ctx.nodes.find(n => n.kind === 'buffer').buffer);
  }
  assert.notEqual(buffers[0], buffers.at(-1), 'Noise cũ được giải phóng khỏi cache khi đổi quá bốn rate');
  assert.deepEqual(buffers[0].getChannelData(0), buffers.at(-1).getChannelData(0), 'Dựng lại vẫn ra cùng noise');
});

test('Lỗi constructor/render không bị lưu cache và không xóa cache bài khác', async () => {
  for (const point of ['construct', 'render']) {
    const primary = new Error(`Lỗi ${point}`);
    let fail = false;
    const h = harness({ [point](ctx) {
      if (fail) { fail = false; throw primary; }
      if (point === 'render') return Promise.resolve(new BufferMock({ numberOfChannels: 2, length: ctx.length, sampleRate: ctx.sampleRate }));
    } });
    const good = h.musicLoop(44100, 'calm');
    await good;
    fail = true;
    const bad = h.musicLoop(48000, 'bright');
    assert.equal(h.musicLoop(48000, 'bright'), bad);
    await assert.rejects(bad, error => error === primary);
    assert.equal(h.musicLoop(44100, 'calm'), good);
    const retry = h.musicLoop(48000, 'bright');
    assert.notEqual(retry, bad);
    assert.equal((await retry).sampleRate, 48000);
  }
});

test('Lỗi render bất đồng bộ cho phép thử lại; ID/rate/duration sai báo lỗi rõ', async () => {
  let attempts = 0;
  const primary = new Error('Lỗi dựng bất đồng bộ');
  const h = harness({ render(ctx) {
    if (++attempts === 1) return Promise.reject(primary);
    return Promise.resolve(new BufferMock({ numberOfChannels: 2, length: ctx.length, sampleRate: ctx.sampleRate }));
  } });
  await assert.rejects(h.musicLoop(), error => error === primary);
  assert.ok(await h.musicLoop());
  for (const id of ['unknown', 'toString', '__proto__', null, 1]) {
    await assert.rejects(h.musicLoop(48000, id), /Bản nhạc không hợp lệ/);
    assert.throws(() => h.synthMusic({}, {}, 1, false, id), /Bản nhạc không hợp lệ/);
  }
  for (const sr of [0, -1, 48000.5, NaN, Infinity, '48000']) await assert.rejects(h.musicLoop(sr), /Tần số lấy mẫu/);
  for (const duration of [0, -1, NaN, Infinity, '2']) assert.throws(() => h.synthMusic({}, {}, duration), /Thời lượng nhạc/);
  assert.equal(attempts, 2);
});
