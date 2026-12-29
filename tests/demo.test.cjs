const assert = require('node:assert/strict');
const { readFile } = require('node:fs/promises');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');

const dataURL = source => `data:text/javascript;base64,${Buffer.from(source).toString('base64')}`;
const modules = Promise.all(['geo', 'demo', 'overlay', 'categories', 'scenes', 'video-looks', 'icons'].map(name =>
  readFile(path.join(__dirname, '..', 'js', `${name}.js`), 'utf8')
)).then(async ([geoSource, demoSource, overlaySource, dataSource, scenesSource, looksSource, iconsSource]) => {
  const geoURL = dataURL(geoSource);
  const cats = dataSource.match(/export const CATS = \{[\s\S]*?\n\};/);
  assert.ok(cats, 'Dùng danh mục thật mà không nạp tiles/CDN');
  const iconsURL = dataURL(iconsSource);
  const scenes = scenesSource.replace("'./icons.js'", JSON.stringify(iconsURL)).replace("'./geo.js'", JSON.stringify(geoURL))
    .replace("'./overlay.js'", JSON.stringify(dataURL(overlaySource.replace("'./icons.js'", JSON.stringify(iconsURL)))))
    .replace("'./video-looks.js'", JSON.stringify(dataURL(looksSource)))
    .replace("'./categories.js'", JSON.stringify(dataURL(cats[0])));
  return {
    geo: await import(geoURL), demoSource,
    ...await import(dataURL(demoSource.replace("'./geo.js'", JSON.stringify(geoURL)))),
    ...await import(dataURL(scenes)),
    cats: (await import(dataURL(cats[0]))).CATS,
  };
});

// Converter cục bộ chỉ dùng để kiểm tra contract, không thay thế phép chiếu proj4.
function stubConverter(X, Y, meridian) {
  assert.equal(meridian, 105.75);
  const scale = 111195.0802335329;
  return [
    106.72126 + (Y - 605966) / (scale * Math.cos(10.94027 * Math.PI / 180)),
    10.94027 + (X - 1210020) / scale,
  ];
}

async function sampleProject() {
  return (await modules).createDemoProject(stubConverter);
}

const near = (actual, expected, tolerance = 1e-6) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} phải gần ${expected}`);

function objectsIn(value, found = new Set()) {
  if (value && typeof value === 'object' && !found.has(value)) {
    found.add(value);
    Object.values(value).forEach(child => objectsIn(child, found));
  }
  return found;
}

function mockStage(width, height) {
  const mercator = ([lng, lat]) => [(lng + 180) / 360, (1 - Math.log(Math.tan(Math.PI / 4 + lat * Math.PI / 360)) / Math.PI) / 2];
  const unmercator = ([x, y]) => [x * 360 - 180, Math.atan(Math.sinh(Math.PI * (1 - y * 2))) * 180 / Math.PI];
  const stage = { camera: null, paint: null, apply(paint) { this.paint = structuredClone(paint); } };
  stage.map = {
    getContainer: () => ({ clientWidth: width, clientHeight: height }),
    jumpTo(camera) { stage.camera = structuredClone(camera); },
    cameraForBounds(bounds, { padding, maxZoom }) {
      const a = mercator(bounds[0]), b = mercator(bounds[1]);
      const zoom = Math.min(maxZoom, Math.log2(Math.min(
        (width - padding.left - padding.right) / (512 * Math.abs(b[0] - a[0])),
        (height - padding.top - padding.bottom) / (512 * Math.abs(b[1] - a[1])),
      )));
      const scale = 512 * 2 ** zoom;
      const center = unmercator([
        (a[0] + b[0]) / 2 + (padding.right - padding.left) / (2 * scale),
        (a[1] + b[1]) / 2 + (padding.bottom - padding.top) / (2 * scale),
      ]);
      return { center: { toArray: () => center }, zoom };
    },
    project(ll) {
      const p = mercator(ll), c = mercator(stage.camera.center), scale = 512 * 2 ** stage.camera.zoom;
      return { x: width / 2 + (p[0] - c[0]) * scale, y: height / 2 + (p[1] - c[1]) * scale };
    },
    getPitch: () => stage.camera.pitch,
  };
  return stage;
}

function renderContext() {
  const texts = [], gradient = { addColorStop() {} };
  return {
    texts,
    ctx: new Proxy({
      measureText: text => ({ width: String(text).length * 10 }),
      fillText: text => texts.push(String(text)),
      createLinearGradient: () => gradient, createRadialGradient: () => gradient,
    }, { get: (target, key) => key in target ? target[key] : () => {} }),
  };
}

test('Tạo demo bằng converter thuần không truy cập DOM, bộ nhớ, mạng, map hay bộ hẹn giờ', async () => {
  const { demoSource, geo } = await modules;
  const imports = demoSource.match(/^import\s+\{([^}]+)\}\s+from\s+'\.\/geo.js';/m);
  assert.ok(imports, 'Module chỉ phụ thuộc các helper hình học thuần');
  const context = vm.createContext(Object.fromEntries(imports[1].split(',').map(name => [name.trim(), geo[name.trim()]])));
  for (const key of ['window', 'document', 'localStorage', 'sessionStorage', 'indexedDB', 'fetch',
    'XMLHttpRequest', 'WebSocket', 'navigator', 'maplibregl', 'setTimeout', 'requestAnimationFrame']) {
    Object.defineProperty(context, key, { get() { assert.fail(`Demo không được đọc ${key}`); } });
  }
  const source = demoSource.replace(imports[0], '').replace(/^export /gm, '');
  context.convert = stubConverter;
  vm.runInContext(source + '\nglobalThis.sample = createDemoProject(convert);', context);
  assert.deepEqual(JSON.parse(JSON.stringify(context.sample)), await sampleProject());
});

test('Mặc định dùng helper VN-2000 có sẵn, chuyển đúng bốn góc theo KTT và truyền lỗi chuyển đổi', async () => {
  const { demoSource, geo, DEMO_GPS, DEMO_VN2000_ROWS, DEMO_MERIDIAN, createDemoProject } = await modules;
  const imports = demoSource.match(/^import\s+\{([^}]+)\}\s+from\s+'\.\/geo.js';/m);
  const calls = [];
  const context = vm.createContext({ ...geo, vn2000ToWgs84(X, Y, meridian) {
    calls.push({ X, Y, meridian });
    return stubConverter(X, Y, meridian);
  } });
  vm.runInContext(demoSource.replace(imports[0], '').replace(/^export /gm, '')
    + '\nglobalThis.sample = createDemoProject();', context);
  assert.deepEqual(calls, geo.parseCornerRows(DEMO_VN2000_ROWS).vn.map(row => ({ ...row, meridian: DEMO_MERIDIAN })));
  assert.equal(calls.length, 4, 'Hàng khép thứ năm không tạo thêm góc hoặc cạnh bằng 0');
  assert.equal(DEMO_VN2000_ROWS.trim().split('\n').length, 5, 'Giữ nguyên văn bản để lưu file mẫu');
  assert.deepEqual(DEMO_GPS, [106.72126, 10.94027]);
  assert.ok(Object.isFrozen(DEMO_GPS));
  assert.deepEqual(JSON.parse(JSON.stringify(context.sample)), await sampleProject());
  const error = new Error('Chưa tải thư viện proj4');
  assert.throws(() => createDemoProject(() => { throw error; }), value => value === error);
});

test('Mỗi demo có toàn bộ dữ liệu mới, sửa sâu một bản không ảnh hưởng bản khác', async () => {
  const { createDemoProject, DEMO_GPS } = await modules;
  const first = createDemoProject(stubConverter), second = createDemoProject(stubConverter), expected = structuredClone(second);
  assert.notStrictEqual(first.center, DEMO_GPS);
  assert.deepEqual(Object.keys(first).sort(), [
    'center', 'plot', 'pois', 'roads', 'landmarks', 'infra', 'info', 'opts', 'credit', 'haze', 'plotArea', 'plotEdges', 'media', 'script',
  ].sort());
  const firstObjects = objectsIn(first);
  for (const value of objectsIn(second)) assert.ok(!firstObjects.has(value), 'Không chia sẻ object/array giữa hai lần tạo');
  first.center[0] = 0;
  first.plot[0][0] = 0;
  first.pois[0].lngLat[0] = 0;
  first.pois[0].route.coords[0][0] = 0;
  first.pois[0].route.distance = 0;
  first.pois[0].name = 'Đã sửa';
  first.info.phone = 'Đã sửa';
  first.opts.clean = false;
  first.plotEdges[0] = 0;
  for (const key of ['roads', 'landmarks', 'infra', 'media']) first[key].push({ changed: true });
  assert.deepEqual(second, expected);
  assert.deepEqual(createDemoProject(stubConverter), expected);
  assert.deepEqual(JSON.parse(JSON.stringify(second)), second, 'Không chứa DOM, hàm hay tài nguyên media');
});

test('Ranh mẫu chuẩn hóa bốn góc, diện tích/cạnh chính xác từ XY và giữ GPS khác tâm ranh', async () => {
  const { createDemoProject, geo, DEMO_VN2000_ROWS, DEMO_GPS } = await modules;
  const demo = createDemoProject(stubConverter);
  const rows = geo.parseCornerRows(DEMO_VN2000_ROWS).vn;
  assert.ok(demo.center[0] > 102 && demo.center[0] < 110 && demo.center[1] > 8 && demo.center[1] < 24);
  assert.equal(demo.plot.length, 4);
  near(demo.plotArea, 130.003225);
  assert.deepEqual(demo.plot, rows.map(row => stubConverter(row.X, row.Y, 105.75)));
  near(geo.polygonArea(demo.plot), demo.plotArea, 0.01);
  const center = geo.centroid(demo.plot);
  assert.ok(geo.haversine(center, demo.center) > 0.1, 'Fixture cố ý có tâm ranh khác GPS');
  assert.deepEqual(demo.center, DEMO_GPS);
  const edges = rows.map((p, i) => {
    const q = rows[(i + 1) % rows.length];
    return Math.hypot(q.X - p.X, q.Y - p.Y);
  });
  edges.forEach((length, i) => {
    near(demo.plotEdges[i], length);
    near(length, geo.edgeLengths(demo.plot)[i], 0.01);
  });
  near(edges[0], edges[2], 0.001);
  near(edges[1], edges[3], 0.001);
  near(edges[0] * edges[1], demo.plotArea, 0.01);
  assert.equal(demo.info.area, geo.fmtArea(demo.plotArea));
  assert.match(demo.info.title, /VN-2000/);
  assert.equal(demo.info.phone, '');
  assert.equal(demo.info.agent, '');
  assert.equal(demo.info.price, '');
});

test('Tiện ích mang ID riêng, nhãn minh họa và tuyến cục bộ khớp điểm đầu/cuối, độ dài', async () => {
  const { createDemoProject, geo, cats, poiSub } = await modules;
  const demo = createDemoProject(stubConverter);
  assert.ok(demo.pois.length >= 2 && demo.pois.length <= 3);
  assert.equal(new Set(demo.pois.map(poi => poi.id)).size, demo.pois.length);
  for (const poi of demo.pois) {
    assert.match(poi.id, /^va-demo:/);
    assert.match(poi.name, /minh họa/i);
    assert.ok(cats[poi.cat]);
    assert.ok(poi.dist > 0 && poi.dist < demo.opts.radius);
    near(poi.dist, geo.haversine(demo.center, poi.lngLat));
    assert.equal(poi.routeFrom, demo.center.join(','));
    const route = poi.route;
    assert.equal(route.road, false);
    assert.ok(route.coords.length > 2);
    assert.deepEqual(route.coords[0], demo.center);
    assert.deepEqual(route.coords.at(-1), poi.lngLat);
    assert.notStrictEqual(route.coords[0], demo.center);
    assert.notStrictEqual(route.coords.at(-1), poi.lngLat);
    for (const point of route.coords) {
      assert.ok(point.length === 2 && point.every(Number.isFinite));
      assert.ok(geo.haversine(demo.center, point) <= demo.opts.radius);
    }
    near(route.distance, geo.lineLength(route.coords));
    assert.ok(route.distance > poi.dist && route.distance < poi.dist * 1.3);
    near(route.duration, route.distance / (demo.opts.speedKmh / 3.6));
    assert.match(poiSub(poi, demo.opts.speedKmh), /^~/, 'Timeline phải ghi khoảng cách/thời gian ước lượng');
  }
});

test('Spread demo vào buildTimeline giữ dữ liệu độc lập, diễn hoạt đủ cảnh và hiện nhãn trong video sạch', async t => {
  const { createDemoProject, buildTimeline } = await modules;
  const durations = [];
  for (const [width, height] of [[1080, 1920], [1920, 1080], [1080, 1080]]) {
    const realProject = createDemoProject(stubConverter);
    realProject.center = [105.85, 21.03];
    realProject.info.title = 'Dự án đang làm';
    const beforeReal = structuredClone(realProject);
    const demo = createDemoProject(stubConverter), beforeDemo = structuredClone(demo), stage = mockStage(width, height);
    const input = { ...demo, stage };
    for (const value of objectsIn(input)) assert.ok(!objectsIn(realProject).has(value));
    for (const value of objectsIn(demo)) Object.freeze(value);
    const timeline = buildTimeline(input);
    assert.equal(demo.opts.clean, true);
    assert.ok([90, 180].includes(demo.opts.orbit));
    assert.ok(!('style' in demo.opts), 'Caller lựa chọn style của stage');
    assert.ok(timeline.duration >= 20 && timeline.duration <= 65, `Thời lượng mẫu không hợp lý: ${timeline.duration}`);
    durations.push(Number(timeline.duration.toFixed(2)));
    assert.deepEqual(timeline.scenes.map(scene => scene.name), [
      'intro', 'zoomlot', 'plot', 'scan', ...demo.pois.map(() => 'poi'), 'overview', 'outro',
    ]);
    const snapshots = [];
    for (const scene of timeline.scenes) {
      for (const progress of [0, 0.5, 0.99]) {
        const time = scene.start + progress * scene.dur;
        timeline.applyMap(time);
        await timeline.prepare(time);
        const { ctx, texts } = renderContext();
        timeline.drawOverlay(ctx, width, height, time);
        assert.ok(texts.includes(demo.credit) && demo.credit.includes('Dữ liệu minh họa'));
        assert.ok(texts.every(text => !text.includes(realProject.info.title)));
        assert.ok([...stage.camera.center, stage.camera.zoom, stage.camera.pitch, stage.camera.bearing].every(Number.isFinite));
        snapshots.push({ time, camera: structuredClone(stage.camera), paint: structuredClone(stage.paint) });
      }
    }
    for (const sample of snapshots.reverse()) {
      timeline.applyMap(sample.time);
      assert.deepEqual(stage.camera, sample.camera);
      assert.deepEqual(stage.paint, sample.paint);
    }
    assert.deepEqual(demo, beforeDemo, 'Dựng/xem trước không thay đổi dữ liệu demo');
    assert.deepEqual(realProject, beforeReal, 'Dự án đang làm không bị dùng làm dữ liệu demo');
  }
  t.diagnostic(`Thời lượng dọc/ngang/vuông: ${durations.join(' / ')} giây`);
});
