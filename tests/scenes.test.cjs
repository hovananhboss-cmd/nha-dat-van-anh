const assert = require('node:assert/strict');
const { readFile } = require('node:fs/promises');
const path = require('node:path');
const { test } = require('node:test');

const dataURL = source => `data:text/javascript;base64,${Buffer.from(source).toString('base64')}`;
const modules = Promise.all(['geo', 'overlay', 'categories', 'scenes', 'video-looks', 'icons'].map(name =>
  readFile(path.join(__dirname, '..', 'js', `${name}.js`), 'utf8')
)).then(async ([geoSource, overlaySource, dataSource, scenesSource, looksSource, iconsSource]) => {
  const geoURL = dataURL(geoSource);
  const iconsURL = dataURL(iconsSource);
  const overlayURL = dataURL(overlaySource.replace("'./icons.js'", JSON.stringify(iconsURL)));
  const looksURL = dataURL(looksSource);
  const cats = dataSource.match(/export const CATS = \{[\s\S]*?\n\};/);
  assert.ok(cats, 'Đọc danh mục thật mà không tải tiles/CDN hoặc gọi dịch vụ');
  const source = scenesSource.replace("'./icons.js'", JSON.stringify(iconsURL)).replace("'./geo.js'", JSON.stringify(geoURL))
    .replace("'./overlay.js'", JSON.stringify(overlayURL))
    .replace("'./video-looks.js'", JSON.stringify(looksURL))
    .replace("'./categories.js'", JSON.stringify(dataURL(cats[0])));
  return { ...await import(geoURL), ...await import(overlayURL), ...await import(looksURL), ...await import(dataURL(source)) };
});

const ORBITS = [0, 90, 180, 360];
const ASPECTS = [[1080, 1920], [1920, 1080], [1080, 1080]];
const PACES = [0.8, 1, 1.25];
const MODES = ['flyover', 'radar'];
const NOPAD = { top: 0, bottom: 0, left: 0, right: 0 };
const angularDelta = (a, b) => ((b - a + 540) % 360 + 360) % 360 - 180;
const near = (actual, expected, tolerance = 1e-8) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} phải gần ${expected}`);

const mercator = ([lng, lat]) => [
  (lng + 180) / 360,
  (1 - Math.log(Math.tan(Math.PI / 4 + lat * Math.PI / 360)) / Math.PI) / 2,
];
const unmercator = ([x, y]) => [x * 360 - 180, Math.atan(Math.sinh(Math.PI * (1 - y * 2))) * 180 / Math.PI];

// Mock fit WebMercator 2D (tile 512px), có padding bất đối xứng và maxZoom.
// Không mô phỏng phép chiếu phối cảnh/pitch, GPU, tile hay settle của MapLibre:
// parent vẫn cần nghiệm thu khung hình và xuất video thật trong trình duyệt.
function mockStage(width, height) {
  const stage = {
    camera: null,
    paint: null,
    apply(ms) { this.paint = structuredClone(ms); },
  };
  stage.map = {
    getContainer: () => ({ clientWidth: width, clientHeight: height }),
    jumpTo(camera) { stage.camera = structuredClone(camera); },
    cameraForBounds(bounds, { padding = NOPAD, maxZoom = 24 }) {
      const a = mercator(bounds[0]), b = mercator(bounds[1]);
      const availableW = width - padding.left - padding.right;
      const availableH = height - padding.top - padding.bottom;
      assert.ok(availableW > 0 && availableH > 0, 'Lề phải để lại vùng bản đồ hữu hạn');
      const zoom = Math.min(maxZoom, Math.log2(Math.min(
        availableW / (512 * Math.abs(b[0] - a[0])),
        availableH / (512 * Math.abs(b[1] - a[1])),
      )));
      const scale = 512 * 2 ** zoom;
      const center = unmercator([
        (a[0] + b[0]) / 2 + (padding.right - padding.left) / (2 * scale),
        (a[1] + b[1]) / 2 + (padding.bottom - padding.top) / (2 * scale),
      ]);
      return { center: { toArray: () => center }, zoom };
    },
    project(ll) {
      const camera = stage.camera;
      const point = mercator(ll), center = mercator(camera.center);
      const scale = 512 * 2 ** camera.zoom, pad = camera.padding || NOPAD;
      return {
        x: width / 2 + (point[0] - center[0]) * scale + (pad.left - pad.right) / 2,
        y: height / 2 + (point[1] - center[1]) * scale + (pad.top - pad.bottom) / 2,
      };
    },
    getPitch: () => stage.camera.pitch,
  };
  return stage;
}

function fixture(geo, { orbit = 180, aspect = ASPECTS[0], pace = 0.8, mode = 'flyover', clean = true, radius = 5000 } = {}) {
  const center = [106.7212813, 10.9402770];
  const point = (meters, bearing) => geo.destPoint(center, meters, bearing);
  const route = (meters, bearing) => [center, point(meters * 0.12, bearing - 18), point(meters * 0.56, bearing + 7), point(meters, bearing)];
  const pois = [250, 1350, 3600].map((dist, i) => ({
    name: `Tiện ích ${i + 1}`, cat: ['school', 'market', 'hospital'][i], dist,
    lngLat: point(dist, 30 + i * 120),
    route: { coords: route(dist, 30 + i * 120), distance: dist * 1.15, road: true },
  }));
  return {
    stage: mockStage(...aspect), center,
    plot: [[-2.5, -13], [2.5, -13], [2.5, 13], [-2.5, 13]].map(([x, y]) => [
      center[0] + x / (111195 * Math.cos(center[1] * Math.PI / 180)), center[1] + y / 111195,
    ]),
    plotArea: 130, plotEdges: [5, 26, 5, 26], pois,
    roads: [12, 700].map((dist, i) => ({
      name: `Đường ${i + 1}`, lines: [[point(dist, 90), point(dist + 500, 90)]],
      connector: { coords: route(dist, 90), point: point(dist, 90), distance: dist, road: true },
    })),
    iso: [800, 1600, 2800].map((r, i) => ({
      type: 'Feature', properties: { minutes: (i + 1) * 5 },
      geometry: { type: 'Polygon', coordinates: [geo.circlePolygon(center, r)] },
    })),
    landmarks: [18000, 45000].map((dist, i) => ({
      name: `Kết nối ${i + 1}`, short: `Mốc ${i + 1}`, color: '#22c55e', icon: 'A',
      lngLat: point(dist, 130 + i * 90), dist,
      route: { coords: route(dist, 130 + i * 90), distance: dist * 1.2, duration: dist / 15, road: true },
    })),
    infra: [2000, 10000].map((dist, i) => ({
      name: `Hạ tầng ${i + 1}`, color: '#facc15',
      segments: [[0, [point(dist, 90), point(75000, 110 + i * 45)]]],
      nearest: { point: point(dist, 90), dist },
    })),
    media: [{ type: 'image', el: { width: 800, height: 600 } }],
    info: { title: 'Lô đất mẫu', area: '130 m²', price: 'Giá mẫu', contact: 'Liên hệ mẫu' },
    opts: { orbit, pace, mode, clean, radius, theme: '#e11d48', showDims: true, speedKmh: 30 },
    credit: '© OpenStreetMap © Esri',
  };
}

function renderContext() {
  const texts = [], commands = [], stack = [];
  const state = { globalAlpha: 1, font: '10px sans-serif', fillStyle: '#000', strokeStyle: '#000', lineWidth: 1, letterSpacing: '0px' };
  const draw = (name, args) => {
    for (const value of args) if (typeof value === 'number') assert.ok(Number.isFinite(value), `${name}: ${value}`);
    commands.push([name, ...args]);
  };
  const ctx = new Proxy(state, {
    get(target, key) {
      if (key in target) return target[key];
      if (key === 'save') return () => { stack.push({ ...state }); draw('save', []); };
      if (key === 'restore') return () => {
        assert.ok(stack.length, 'Canvas restore phải có save tương ứng');
        const saved = stack.pop();
        for (const key of Object.keys(state)) if (!Object.hasOwn(saved, key)) delete state[key];
        Object.assign(state, saved); draw('restore', []);
      };
      if (key === 'measureText') return text => ({ width: Array.from(String(text)).length * parseFloat(state.font.match(/([\d.]+)px/)[1]) * 0.54 });
      if (key === 'fillText' || key === 'strokeText') return (text, ...args) => {
        if (key === 'fillText') texts.push(String(text));
        draw(key, [String(text), ...args, state.font, state.textAlign, state.textBaseline, state.letterSpacing]);
      };
      if (key === 'createLinearGradient' || key === 'createRadialGradient') return (...args) => {
        draw(key, args);
        return { addColorStop(offset) { assert.ok(Number.isFinite(offset) && offset >= 0 && offset <= 1); } };
      };
      return (...args) => {
        if (key === 'arc' || key === 'arcTo') assert.ok(args[key === 'arc' ? 2 : 4] >= 0, 'Bán kính canvas không âm');
        draw(key, args);
      };
    },
    set(target, key, value) {
      if (key === 'globalAlpha') assert.ok(Number.isFinite(value) && value >= 0 && value <= 1, `Alpha ${value}`);
      target[key] = value;
      return true;
    },
  });
  return { texts, commands, ctx, stack };
}

test('Quỹ đạo đạt đủ góc đối xứng, về Bắc trong plot và giữ lô đất giữa cả 3 khung hình', async () => {
  const geo = await modules;
  for (const orbit of ORBITS) for (const aspect of ASPECTS) for (const clean of [true, false]) {
    const S = fixture(geo, { orbit, aspect, clean });
    const timeline = geo.buildTimeline(S), sc = timeline.scenes.find(s => s.name === 'plot');
    const bearings = [];
    for (let i = 0; i <= 1000; i++) {
      const p = i / 1000, camera = sc.cam(p);
      bearings.push(camera.bearing);
      near(camera.center[0], S.center[0]); near(camera.center[1], S.center[1]);
      assert.deepEqual(camera.pad || NOPAD, NOPAD, `orbit=${orbit}, clean=${clean}`);
    }
    near(angularDelta(0, sc.cam(0).bearing), 0);
    near(angularDelta(0, sc.cam(0.999).bearing), 0);
    near(angularDelta(0, sc.cam(1).bearing), 0);
    if (orbit === 360) {
      near(bearings.at(-1) - bearings[0], 360);
      assert.ok(bearings.every((b, i) => !i || b >= bearings[i - 1]), '360° quay liên tục đúng một vòng');
    } else {
      near(Math.min(...bearings), -orbit / 2);
      near(Math.max(...bearings), orbit / 2);
    }
    for (const p of [0, 0.25, 0.5, 0.75, 0.999]) {
      timeline.applyMap(sc.start + p * sc.dur);
      const projected = S.stage.map.project(S.center);
      near(projected.x, aspect[0] / 2); near(projected.y, aspect[1] / 2);
    }
  }
});

test('Ma trận 4 orbit × 3 aspect × 3 pace × 2 mode: Bắc, hữu hạn và delta 30fps', async t => {
  const geo = await modules;
  const failures = [], maximum = { zoom: 0, pitch: 0, bearing: 0 };
  for (const orbit of ORBITS) for (const aspect of ASPECTS) for (const pace of PACES) for (const mode of MODES) {
    const S = fixture(geo, { orbit, aspect, pace, mode });
    const timeline = geo.buildTimeline(S);
    const times = [];
    for (let frame = 0; frame / 30 < timeline.duration; frame++) times.push(frame / 30);
    times.push(timeline.duration);
    for (const [i, sc] of timeline.scenes.entries()) {
      for (const p of [0, 0.14, 0.18, 0.2, 0.24, 0.25, 0.3, 0.35, 0.4, 0.45, 0.66, 0.72, 0.76, 1]) {
        if (sc.name !== 'plot') near(angularDelta(0, sc.cam(p).bearing), 0);
      }
      if (i) {
        const before = timeline.scenes[i - 1].cam(1), after = sc.cam(0);
        near(before.zoom, after.zoom); near(before.pitch, after.pitch);
        near(angularDelta(before.bearing, after.bearing), 0);
        before.center.forEach((n, k) => near(n, after.center[k]));
        assert.deepEqual(before.pad || NOPAD, after.pad || NOPAD);
        timeline.applyMap(sc.start - 1e-7);
        const previous = structuredClone(S.stage.camera);
        timeline.applyMap(sc.start + 1e-7);
        near(previous.zoom, S.stage.camera.zoom, 1e-5);
        near(previous.pitch, S.stage.camera.pitch, 1e-5);
        near(angularDelta(previous.bearing, S.stage.camera.bearing), 0, 1e-5);
      }
    }
    let previous, previousScene;
    for (const time of times) {
      timeline.applyMap(time);
      const c = S.stage.camera;
      assert.ok([...c.center, c.zoom, c.pitch, c.bearing, ...Object.values(c.padding)].every(Number.isFinite));
      const scene = timeline.scenes.find(s => time < s.start + s.dur) || timeline.scenes.at(-1);
      if (scene.name !== 'plot') near(angularDelta(0, c.bearing), 0);
      if (previous) {
        const delta = { zoom: Math.abs(c.zoom - previous.zoom), pitch: Math.abs(c.pitch - previous.pitch), bearing: Math.abs(angularDelta(previous.bearing, c.bearing)) };
        for (const key of Object.keys(delta)) maximum[key] = Math.max(maximum[key], delta[key]);
        if (delta.zoom > 0.3 + 1e-9 || delta.pitch > 6 + 1e-9 || delta.bearing > 12 + 1e-9) {
          if (failures.length < 16) failures.push({ orbit, aspect: aspect.join('×'), pace, mode, time, scenes: `${previousScene}→${scene.name}`, ...delta });
        }
      }
      previous = c; previousScene = scene.name;
    }
    const seekTimes = timeline.scenes.flatMap(sc => [0, 0.17, 0.5, 0.99].map(p => sc.start + p * sc.dur));
    const capture = time => { timeline.applyMap(time); return { camera: structuredClone(S.stage.camera), paint: structuredClone(S.stage.paint) }; };
    const expected = seekTimes.map(capture);
    for (let i = seekTimes.length - 1; i >= 0; i--) assert.deepEqual(capture(seekTimes[i]), expected[i]);
  }
  t.diagnostic(`Delta lớn nhất/khung: ${JSON.stringify(maximum)}`);
  assert.equal(failures.length, 0, JSON.stringify(failures, null, 2));
});

test('Radar cả hai mode dùng bán kính chọn cho vòng, nhãn và khung camera; thiếu/sai dùng 3 km', async () => {
  const geo = await modules;
  for (const mode of MODES) for (const radius of [1000, 8000, undefined, 0, -1, NaN, Infinity]) {
    const expected = Number.isFinite(radius) && radius > 0 ? radius : 3000;
    const S = fixture(geo, { mode, radius, clean: false });
    S.opts.radius = radius;
    const timeline = geo.buildTimeline(S), sc = timeline.scenes.find(s => s.name === (mode === 'radar' ? 'radar' : 'scan'));
    const { ctx, texts } = renderContext(), projected = [];
    sc.draw(ctx, mode === 'radar' ? 1 : 0.5, 2, {
      W: 1080, H: 1920, u: 1, t: 2, safe: { x0: 0, y0: 0, x1: 1080, y1: 1920 },
      project: ll => { projected.push(ll); return [540 + (ll[0] - S.center[0]) * 10000, 960 - (ll[1] - S.center[1]) * 10000]; },
    });
    assert.ok(texts.some(text => text.includes(`bán kính ${geo.fmtDist(expected)}`)), texts.join('\n'));
    if (mode === 'radar') {
      for (const q of sc.ms(1).radar.features[0].geometry.coordinates[0]) near(geo.haversine(S.center, q), expected, 1e-5);
    } else {
      const ring = projected.filter(ll => !S.pois.some(poi => poi.lngLat === ll));
      near(Math.max(...ring.map(ll => geo.haversine(S.center, ll))), expected, 1e-5);
    }
    const wide = sc.cam(mode === 'radar' ? 1 : 0.5);
    const pad = mode === 'radar' ? { top: 1920 * 0.2, bottom: 1920 * 0.45, left: 1080 * 0.12, right: 1080 * 0.12 } : { top: 1920 * 0.18, bottom: 1920 * 0.3, left: 1080 * 0.05, right: 1080 * 0.05 };
    const fitted = S.stage.map.cameraForBounds(geo.bboxOf(geo.circlePolygon(S.center, expected, 24)), { padding: pad, maxZoom: 17 });
    near(wide.zoom, fitted.zoom);
  }
});

test('Seek ngược/khác thứ tự và giãn theo giọng đọc cho cùng camera/lớp; giữ thứ tự cảnh, nhãn, ghi công', async () => {
  const geo = await modules;
  const S = fixture(geo);
  S.voiceDuration = 160;
  const timeline = geo.buildTimeline(S);
  near(timeline.duration, 161.3);
  assert.deepEqual(timeline.scenes.map(s => s.name), ['intro', 'zoomlot', 'plot', 'road', 'road', 'iso', 'scan', 'poi', 'poi', 'poi', 'overview', 'region', 'region', 'region-all', 'infra', 'media', 'outro']);
  const times = timeline.scenes.flatMap(sc => [0, 0.17, 0.5, 0.99].map(p => sc.start + p * sc.dur));
  const capture = time => { timeline.applyMap(time); return { camera: structuredClone(S.stage.camera), paint: structuredClone(S.stage.paint) }; };
  const expected = times.map(capture);
  for (let i = times.length - 1; i >= 0; i--) assert.deepEqual(capture(times[i]), expected[i]);
  for (let i = 0; i < times.length; i++) { capture(timeline.duration - times[i]); assert.deepEqual(capture(times[i]), expected[i]); }
  const orbit = timeline.scenes.find(s => s.name === 'plot');
  near(capture(orbit.start - 0.01).paint.labels, 1);
  near(capture(orbit.start + orbit.dur * 0.5).paint.labels, 0);
  near(capture(orbit.start + orbit.dur + 1.1).paint.labels, 1);
  const { ctx, texts } = renderContext();
  timeline.applyMap(0); timeline.drawOverlay(ctx, 1080, 1920, 0);
  assert.ok(texts.includes(S.credit));
  assert.ok(!texts.includes(S.info.title) && !texts.includes(S.info.price) && !texts.includes(S.info.contact));
});

test('Không có tiện ích/đường và không có polygon: plot vẫn khép quỹ đạo, cảnh sau hướng Bắc', async () => {
  const geo = await modules;
  for (const orbit of ORBITS) for (const withPlot of [true, false]) {
    const S = fixture(geo, { orbit });
    S.pois = []; S.roads = []; S.iso = []; S.landmarks = []; S.infra = []; S.media = [];
    if (!withPlot) { S.plot = null; S.plotArea = 0; S.info = {}; }
    const timeline = geo.buildTimeline(S), sc = timeline.scenes.find(s => s.name === 'plot');
    timeline.applyMap(sc.start + sc.dur + 0.5);
    near(angularDelta(0, S.stage.camera.bearing), 0);
    assert.deepEqual(timeline.scenes.map(s => s.name), withPlot ? ['intro', 'zoomlot', 'plot', 'outro'] : ['intro', 'plot', 'outro']);
  }
});

test('Bỏ đường/vùng thời gian: plot sang scan hoặc radar không mang góc xoay theo và vẫn mượt 30fps', async () => {
  const geo = await modules;
  for (const orbit of ORBITS) for (const mode of MODES) for (const radius of [1000, 8000]) {
    const S = fixture(geo, { orbit, mode, radius });
    S.roads = []; S.iso = [];
    const timeline = geo.buildTimeline(S), plot = timeline.scenes.find(s => s.name === 'plot');
    const next = timeline.scenes[timeline.scenes.indexOf(plot) + 1];
    assert.equal(next.name, mode === 'radar' ? 'radar' : 'scan');
    timeline.applyMap(next.start + 0.5);
    near(angularDelta(0, S.stage.camera.bearing), 0);
    let previous;
    for (let frame = 0; frame / 30 <= timeline.duration; frame++) {
      timeline.applyMap(frame / 30);
      const c = S.stage.camera;
      if (previous) {
        assert.ok(Math.abs(c.zoom - previous.zoom) <= 0.3 + 1e-9, `orbit=${orbit}, mode=${mode}, radius=${radius}, frame=${frame}`);
        assert.ok(Math.abs(c.pitch - previous.pitch) <= 6 + 1e-9);
        assert.ok(Math.abs(angularDelta(previous.bearing, c.bearing)) <= 12 + 1e-9);
      }
      previous = c;
    }
  }
});

test('Cả 7 phong cách thay hình học và typography của mở đầu, thẻ, chương và kết; signature giữ mặc định', async () => {
  const geo = await modules;
  const ids = ['signature', 'aurora', 'editorial', 'minimal', 'garden', 'pulse', 'blueprint'];
  const fingerprints = Object.fromEntries(['intro', 'plot', 'chapter', 'outro'].map(key => [key, new Set()]));
  const families = new Set();
  for (const id of ids) {
    const S = fixture(geo, { clean: false });
    S.opts.videoLook = id;
    S.info.agent = 'Môi giới mẫu'; S.info.phone = '0866.739.369'; S.info.address = 'Địa chỉ mẫu';
    const timeline = geo.buildTimeline(S);
    for (const [kind, name, offset] of [['intro', 'intro', null], ['plot', 'plot', null], ['chapter', 'road', 0.75], ['outro', 'outro', null]]) {
      const sc = timeline.scenes.find(s => s.name === name), time = sc.start + (offset ?? sc.dur * 0.65);
      timeline.applyMap(time);
      const { ctx, texts, commands, stack } = renderContext();
      timeline.drawOverlay(ctx, 1080, 1920, time);
      assert.equal(stack.length, 0);
      assert.ok(texts.includes(S.credit));
      if (kind === 'intro') assert.ok(texts.includes(S.info.title), id);
      if (kind === 'plot') assert.ok(texts.includes(S.info.price), id);
      if (kind === 'outro') assert.ok(texts.includes(S.info.phone), id);
      if (kind === 'chapter') assert.ok(texts.some(text => /đường chính/iu.test(text)), id);
      const geometry = commands.filter(c => !['fillText', 'strokeText'].includes(c[0]));
      fingerprints[kind].add(JSON.stringify(geometry));
      if (kind === 'intro') families.add(commands.find(c => c[0] === 'fillText' && c[1] === S.info.title).at(-4));
    }
  }
  for (const [kind, set] of Object.entries(fingerprints)) assert.equal(set.size, 7, `${kind} phải khác hình học, kể cả khi bỏ màu và chữ`);
  assert.equal(families.size, 7, 'Tiêu đề có lựa chọn phông/độ đậm/cỡ chữ thực sự khác nhau');
  const captureDefault = id => {
    const S = fixture(geo, { clean: false });
    if (id) S.opts.videoLook = id;
    const timeline = geo.buildTimeline(S), frames = [];
    for (const sc of timeline.scenes) {
      const time = sc.start + sc.dur * 0.5;
      timeline.applyMap(time);
      const { ctx, commands } = renderContext();
      timeline.drawOverlay(ctx, 1080, 1920, time);
      frames.push(commands);
    }
    return frames;
  };
  assert.deepEqual(captureDefault(), captureDefault('signature'));
  assert.throws(() => geo.buildTimeline({ ...fixture(geo), opts: { ...fixture(geo).opts, videoLook: 'unknown' } }), /Phong cách video không hợp lệ/);
});

test('Canvas 7 mẫu × 3 khung × clean: mọi cảnh vẽ hữu hạn, không rò thông tin và seek lặp lại được', async () => {
  const geo = await modules;
  for (const id of Object.keys(geo.VIDEO_LOOKS)) for (const aspect of ASPECTS) for (const clean of [false, true]) {
    const S = fixture(geo, { aspect, clean });
    S.opts.videoLook = id; S.opts.subtitles = true;
    S.script = 'Lời đọc cần ẩn khi sạch.';
    S.info.agent = 'Môi giới mẫu'; S.info.phone = '0866.739.369';
    const timeline = geo.buildTimeline(S), times = timeline.scenes.flatMap(sc => [0.05, 0.55, 0.95].map(p => sc.start + sc.dur * p));
    const capture = time => {
      timeline.applyMap(time);
      const { ctx, texts, commands, stack } = renderContext();
      timeline.drawOverlay(ctx, ...aspect, time);
      assert.equal(stack.length, 0);
      assert.ok(texts.includes(S.credit));
      if (clean) for (const forbidden of [S.info.title, S.info.price, S.info.agent, S.info.phone, S.script]) {
        assert.ok(!texts.some(text => text.includes(forbidden)), `${id}: clean không chứa ${forbidden}`);
      }
      if (clean) assert.ok(!texts.includes('01') && !texts.includes('ĐƯỜNG CHÍNH GẦN NHẤT'), 'Ẩn tiêu đề chương và đầu mục, giữ tag tiện ích');
      return commands;
    };
    const expected = times.map(capture);
    for (const i of [times.length - 1, 4, 0, 12, 4]) assert.deepEqual(capture(times[i]), expected[i]);
  }
  const S = fixture(geo); delete S.opts.clean;
  S.opts.subtitles = true; S.script = 'Ẩn mặc định.';
  const timeline = geo.buildTimeline(S), sc = timeline.scenes.find(s => s.name === 'plot');
  const { ctx, texts } = renderContext();
  timeline.applyMap(sc.start + sc.dur / 2); timeline.drawOverlay(ctx, 1080, 1920, sc.start + sc.dur / 2);
  assert.ok(!texts.includes(S.info.price)); assert.deepEqual(timeline.subs, []);
});

test('Phong cách đồ họa giữ nguyên camera và lớp bản đồ ở cả 7 lựa chọn', async () => {
  const geo = await modules;
  let expected;
  for (const videoLook of Object.keys(geo.VIDEO_LOOKS)) {
    const S = fixture(geo); S.opts.videoLook = videoLook;
    const timeline = geo.buildTimeline(S);
    const frames = timeline.scenes.flatMap(sc => [0, 0.35, 0.8, 1].map(p => {
      timeline.applyMap(sc.start + p * sc.dur);
      return { camera: structuredClone(S.stage.camera), paint: structuredClone(S.stage.paint) };
    }));
    if (expected) assert.deepEqual(frames, expected);
    expected = frames;
  }
});

test('Preview 7 mẫu khác typography/hình học, tĩnh và giữ nguyên trạng thái canvas ở mọi kích thước', async () => {
  const geo = await modules, fonts = new Set(), geometries = new Set();
  const sizes = [[640, 420], [240, 160], ...ASPECTS, [1, 1]];
  const originalRandom = Math.random;
  Math.random = () => assert.fail('Preview không dùng ngẫu nhiên');
  try {
    for (const id of Object.keys(geo.VIDEO_LOOKS)) for (const [width, height] of sizes) {
      const look = geo.resolveVideoLook(id), { ctx, texts, commands, stack } = renderContext();
      Object.assign(ctx, { globalAlpha: 0.4, globalCompositeOperation: 'multiply', font: 'italic 17px serif', letterSpacing: '9px', shadowBlur: 12 });
      const before = { ...ctx };
      geo.drawVideoLookPreview(ctx, width, height, look);
      assert.equal(stack.length, 0);
      assert.deepEqual({ ...ctx }, before, `${id}: hoàn trả trạng thái canvas`);
      assert.ok(texts.includes('3,2 tỷ đồng') && texts.includes('130 m²') && texts.includes('850 m · 3 phút'));
      assert.ok(texts.some(text => text.startsWith('Nhà phố')) && texts.includes('TIỆN ÍCH XUNG QUANH'));
      assert.ok(!commands.some(c => c[0] === 'drawImage'), 'Preview không tải bản đồ/ảnh');
      assert.deepEqual(commands[0], ['save']);
      assert.deepEqual(commands[1], ['setTransform', 1, 0, 0, 1, 0, 0]);
      assert.ok(commands.some(c => c[0] === 'clearRect' && c[3] === width && c[4] === height));
      const count = commands.length;
      geo.drawVideoLookPreview(ctx, width, height, look);
      assert.deepEqual(commands.slice(count), commands.slice(0, count), `${id}: vẽ lặp lại phải giống nhau`);
      if (width === 640 && height === 420) {
        const title = commands.find(c => c[0] === 'fillText' && c[1].startsWith('Nhà phố'));
        fonts.add(title.at(-4));
        geometries.add(JSON.stringify(commands.slice(0, count).filter(c => !['fillText', 'strokeText'].includes(c[0]))));
        for (const c of commands.slice(0, count).filter(c => c[0] === 'fillText')) {
          const size = parseFloat(c.at(-4).match(/([\d.]+)px/)[1]);
          const textW = Array.from(c[1]).length * size * 0.54;
          assert.ok(c[2] >= 24 && c[2] + textW <= 616 + 1e-8, `${id}: ${c[1]} nằm trong chiều ngang`);
          assert.ok(c[3] >= 24 && c[3] + size <= 396, `${id}: ${c[1]} nằm trong chiều dọc`);
        }
      }
    }
  } finally { Math.random = originalRandom; }
  assert.equal(fonts.size, 7, 'Bảy cách vẽ phông tiêu đề');
  assert.equal(geometries.size, 7, 'Bảy hình học khác nhau khi bỏ màu/chữ');
});

test('Preview báo lỗi kích thước/look sai trước khi vẽ và hoàn trả canvas khi renderer lỗi', async () => {
  const geo = await modules, look = geo.resolveVideoLook('aurora');
  const { ctx, commands, stack } = renderContext();
  for (const bad of [0, -1, NaN, Infinity, -Infinity, '640', null, undefined]) {
    assert.throws(() => geo.drawVideoLookPreview(ctx, bad, 420, look), /Kích thước/);
    assert.throws(() => geo.drawVideoLookPreview(ctx, 640, bad, look), /Kích thước/);
  }
  for (const bad of [undefined, null, 'aurora', {}, { ...look, radius: NaN }, { ...look, theme: '' }]) {
    assert.throws(() => geo.drawVideoLookPreview(ctx, 640, 420, bad), /resolveVideoLook/);
  }
  assert.deepEqual(commands, [], 'Không vẽ dở khung mẫu không hợp lệ');
  ctx.fillText = () => { throw new Error('Lỗi canvas để kiểm thử'); };
  const before = { ...ctx };
  assert.throws(() => geo.drawVideoLookPreview(ctx, 640, 420, look), /Lỗi canvas để kiểm thử/);
  assert.equal(stack.length, 0); assert.deepEqual({ ...ctx }, before);
});

test('Chuỗi liền chữ/tên/tag/phụ đề dài nằm trong thẻ tiện ích của cả bảy phong cách', async () => {
  const geo = await modules;
  const long = 'TrườngHọcKhuDânCư'.repeat(32), sentence = 'Công viên trường học kết nối gần khu dân cư '.repeat(16);
  for (const id of Object.keys(geo.VIDEO_LOOKS)) for (const [width, height] of [[240, 180], [420, 240], [320, 320]]) {
    const look = geo.resolveVideoLook(id), { ctx, commands, stack } = renderContext();
    const box = geo.poiCard(ctx, width / 2, 0, 0.6, { color: look.theme }, long, sentence, 1, {
      look, tag: sentence, maxW: 900, place: 'bottom', bounds: { x0: 10, y0: 10, x1: width - 10, y1: height - 10 },
    });
    assert.equal(stack.length, 0);
    assert.ok(box.x >= 10 && box.x + box.w <= width - 10);
    assert.ok(box.y >= 10 && box.y + box.h <= height - 10);
    const texts = commands.filter(c => c[0] === 'fillText');
    assert.equal(texts.length, 4, 'Tag, hai dòng tên, một dòng phụ');
    assert.ok(texts.filter(c => c[1].endsWith('…')).length >= 3, 'Tên/tag/phụ đề đều có giới hạn');
    for (const c of texts) {
      const size = parseFloat(c.at(-4).match(/([\d.]+)px/)[1]);
      assert.ok(c[2] + Array.from(c[1]).length * size * 0.54 <= box.x + box.w + 1e-8, `${id}: ${c[1]}`);
    }
    const m = geo.measureCard(ctx, 0.6, long, sentence, width - 20 - (geo.CARD.pad * 2 + 8) * 0.6, sentence.toLocaleUpperCase('vi'), look);
    assert.equal(box.w, m.w); assert.equal(box.h, m.h);
    assert.deepEqual(texts.map(c => c[1]), [m.tag, ...m.lines, m.sub], 'Chữ đo để tránh chồng lấn phải đúng chữ vẽ');
  }
  const { ctx } = renderContext();
  assert.ok(geo.wrap(ctx, 'MỘTCHUỖIRẤTDÀI', 3, 2).every(line => ctx.measureText(line).width <= 3));
});

test('Thẻ 7 dòng của các mẫu mới nằm trong canvas ở cả ba tỉ lệ khung', async () => {
  const geo = await modules;
  for (const id of Object.keys(geo.VIDEO_LOOKS).filter(id => id !== 'signature')) for (const aspect of ASPECTS) {
    const S = fixture(geo, { aspect, clean: false }); S.opts.videoLook = id;
    Object.assign(S.info, { size: '5 × 26 m', rooms: 'Một trệt hai lầu', direction: 'Đông Bắc', legal: 'Sổ riêng', extra: 'Đường ô tô' });
    const timeline = geo.buildTimeline(S), sc = timeline.scenes.find(s => s.name === 'plot'), time = sc.start + sc.dur * 0.65;
    const { ctx, commands } = renderContext();
    timeline.applyMap(time); timeline.drawOverlay(ctx, ...aspect, time);
    const heading = commands.findIndex(c => c[0] === 'fillText' && ['GIÁ BÁN', 'THÔNG TIN BẤT ĐỘNG SẢN'].includes(c[1]));
    assert.ok(heading >= 0);
    const credit = commands.findIndex((c, i) => i > heading && c[0] === 'fillText' && c[1] === S.credit);
    for (const command of commands.slice(heading, credit).filter(c => c[0] === 'fillText')) {
      assert.ok(command[2] >= 0 && command[2] < aspect[0], `${id}: chữ trong chiều ngang`);
      const height = parseFloat(command.at(-4).match(/([\d.]+)px/)[1]);
      assert.ok(command[3] >= 0 && command[3] + height <= aspect[1] * 0.92, `${id}: ${command[1]} vượt mép dưới`);
    }
  }
});

test('Lời đọc từng cảnh chỉ giãn cảnh tương ứng, đặt lại start và căn phụ đề theo sceneKey', async () => {
  const geo = await modules;
  const S = fixture(geo, { clean: false }), baseline = geo.buildTimeline(S);
  S.opts.subtitles = true; S.script = 'Kịch bản cũ không được chen vào.'; S.voiceDuration = 999;
  S.narration = [
    { sceneKey: 'intro:0', text: 'Mở đầu. Vị trí lô đất.', duration: 14 },
    { sceneKey: 'poi:1', text: 'Tiện ích thứ hai. Có đường kết nối.', duration: 18 },
    { sceneKey: 'road:1', text: 'Đường gần nhà.', duration: 0.5 },
    { sceneKey: 'outro:0', text: 'Kết thúc cùng lời đọc.', duration: 5 },
  ];
  const timeline = geo.buildTimeline(S);
  const byKey = new Map(S.narration.map(item => [item.sceneKey, item]));
  let total = 0;
  for (const [i, sc] of timeline.scenes.entries()) {
    const item = byKey.get(sc.sceneKey);
    near(sc.start, total);
    near(sc.dur, Math.max(baseline.scenes[i].dur, item ? item.duration + 0.25 : 0));
    total += sc.dur;
    const subs = timeline.subs.filter(sub => sub.sceneKey === sc.sceneKey);
    if (item) {
      near(subs[0].start, sc.start); near(subs.at(-1).end, sc.start + item.duration);
      assert.ok(subs.every(sub => sub.start >= sc.start && sub.end <= sc.start + sc.dur - 0.25 + 1e-8));
      const time = sc.start + item.duration / 3, { ctx, texts } = renderContext();
      timeline.applyMap(time); timeline.drawOverlay(ctx, 1080, 1920, time);
      assert.ok(texts.some(text => item.text.includes(text) && text.length > 6), sc.sceneKey);
    } else assert.equal(subs.length, 0);
  }
  near(timeline.duration, total);
  assert.ok(timeline.duration < 999, 'Narration mới không bị voiceDuration cũ kéo giãn tất cả cảnh');
  assert.equal(timeline.subs.some(sub => sub.text.includes('Kịch bản cũ')), false);
  assert.deepEqual(timeline.scenes.filter(sc => sc.name === 'poi').map(sc => sc.sceneKey), ['poi:0', 'poi:1', 'poi:2']);
  const times = timeline.scenes.map(sc => sc.start + sc.dur * 0.7), capture = time => {
    timeline.applyMap(time); const { ctx, commands } = renderContext();
    timeline.drawOverlay(ctx, 1080, 1920, time);
    return { commands, camera: structuredClone(S.stage.camera), paint: structuredClone(S.stage.paint) };
  };
  const frames = times.map(capture);
  for (let i = times.length - 1; i >= 0; i--) assert.deepEqual(capture(times[i]), frames[i]);
  S.opts.clean = true;
  const cleaned = geo.buildTimeline(S);
  near(cleaned.duration, timeline.duration); assert.deepEqual(cleaned.subs, []);
  S.opts.clean = false; S.opts.subtitles = false;
  assert.deepEqual(geo.buildTimeline(S).subs, []);
});

test('Lời đọc báo lỗi dữ liệu sai và giữ tương thích script, voiceDuration cũ kể cả delay bằng 0', async () => {
  const geo = await modules;
  const S = fixture(geo, { clean: false }); S.opts.subtitles = true; S.opts.voiceDelay = 0;
  S.script = 'Câu thứ nhất. Câu thứ hai.'; S.voiceDuration = 200;
  const timeline = geo.buildTimeline(S);
  near(timeline.duration, 200.8); near(timeline.subs[0].start, 0); near(timeline.subs.at(-1).end, 200);
  for (const narration of [null, {}, [null], [{ sceneKey: 'poi:0', text: 'Sai', duration: null }], [{ sceneKey: 'poi:0', text: 'Sai', duration: NaN }], [{ sceneKey: 'poi:0', text: 'Sai', duration: -1 }], [{ sceneKey: 'poi:0', text: 'Lặp', duration: 1 }, { sceneKey: 'poi:0', text: 'Lặp', duration: 2 }]]) {
    assert.throws(() => geo.buildTimeline({ ...S, narration }), /Lời đọc|lời đọc/);
  }
});

test('Đổi tập cảnh bỏ qua lời đọc không còn khớp; lời nháp thiếu duration vẫn dựng và tạo lại được', async () => {
  const geo = await modules;
  const S = fixture(geo, { clean: false });
  S.pois = S.pois.slice(0, 2);
  const baseline = geo.buildTimeline(S);
  S.opts.subtitles = true; S.script = 'Kịch bản cũ không dùng lại.'; S.voiceDuration = 999;
  S.narration = [
    { sceneKey: 'poi:2', text: 'Tiện ích đã bỏ.', duration: 40 },
    { sceneKey: 'poi:0', text: 'Lời nháp để xem trước.' },
  ];
  const timeline = geo.buildTimeline(S);
  near(timeline.duration, baseline.duration);
  assert.deepEqual(timeline.ignoredNarrationKeys, ['poi:2']);
  const sc = timeline.scenes.find(sc => sc.sceneKey === 'poi:0');
  near(timeline.subs[0].start, sc.start);
  near(timeline.subs.at(-1).end, sc.start + sc.dur - 0.25);
  assert.ok(timeline.subs.every(sub => sub.sceneKey === 'poi:0'));
  const time = sc.start + sc.dur / 2, { ctx, texts } = renderContext();
  timeline.applyMap(time); timeline.drawOverlay(ctx, 1080, 1920, time);
  assert.ok(texts.includes('Lời nháp để xem trước.'));
  S.narration = [{ sceneKey: 'poi:2', text: 'Cảnh đã bỏ.', duration: 40 }];
  const stale = geo.buildTimeline(S);
  near(stale.duration, baseline.duration);
  assert.deepEqual(stale.subs, []);
  assert.deepEqual(stale.ignoredNarrationKeys, ['poi:2']);
  S.narration = [{ sceneKey: 'poi:1', text: 'Đã tạo lại.', duration: 12 }];
  const rebuilt = geo.buildTimeline(S);
  assert.deepEqual(rebuilt.ignoredNarrationKeys, []);
  near(rebuilt.scenes.find(sc => sc.sceneKey === 'poi:1').dur, 12.25);
  S.narration = [];
  const legacy = geo.buildTimeline(S);
  near(legacy.duration, 1000.3);
});

test('Tên khu vực hiện lớn ở cảnh mở đầu cả khi bật Video sạch, tan trước khi thấy lô đất, không lặp ở cảnh khác', async () => {
  const geo = await modules, scenes = geo;
  for (const aspect of ASPECTS) {
    const S = { ...fixture(geo, { aspect }), place: 'Phường Thuận Giao, TP. Hồ Chí Minh' };
    const timeline = scenes.buildTimeline(S);
    const intro = timeline.scenes.find((s) => s.name === 'intro');
    const textsAt = (t) => { const c = renderContext(); timeline.applyMap(t); timeline.drawOverlay(c.ctx, aspect[0], aspect[1], t); return c.texts; };
    const mid = textsAt(intro.start + intro.dur * 0.4);
    for (const text of ['PHƯỜNG', 'THUẬN GIAO', 'TP. Hồ Chí Minh']) assert.ok(mid.includes(text), text);
    assert.ok(!textsAt(intro.start + intro.dur * 0.65).includes('THUẬN GIAO'));
    for (const s of timeline.scenes.slice(1)) assert.ok(!textsAt(s.start + s.dur * 0.4).includes('THUẬN GIAO'), s.name);
    const none = scenes.buildTimeline(fixture(geo, { aspect }));
    const c = renderContext(); none.applyMap(1); none.drawOverlay(c.ctx, aspect[0], aspect[1], 1);
    assert.ok(!c.texts.includes('THUẬN GIAO'));
  }
});

test('Dòng ghi công của trang chỉ hiện ở cảnh cuối khi được bật, không đè chữ khác ở mọi khung hình', async () => {
  const { buildTimeline } = await modules, line = 'Tạo bằng nhadatgiare.net';
  for (const aspect of ASPECTS) for (const clean of [true, false]) for (const madeWith of [true, false]) {
    const S = { ...fixture({ ...(await modules) }, { aspect, clean }), place: 'Phường Thuận Giao, TP. Hồ Chí Minh' };
    S.opts.madeWith = madeWith;
    const timeline = buildTimeline(S), id = [aspect, clean, madeWith].join();
    for (const s of timeline.scenes) {
      const t = s.start + s.dur * 0.8, c = renderContext();
      timeline.applyMap(t); timeline.drawOverlay(c.ctx, aspect[0], aspect[1], t);
      assert.equal(c.texts.includes(line), madeWith && s.name === 'outro', id + ' ' + s.name);
      if (s.name !== 'outro' || !madeWith) continue;
      const rows = c.commands.filter(([name]) => name === 'fillText');
      const y = rows.find(([, text]) => text === line)[3];
      for (const [, text, , other] of rows) if (text !== line && Number.isFinite(other)) assert.ok(Math.abs(other - y) > 20, id + ': ' + text);
    }
  }
});
