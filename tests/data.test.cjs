const assert = require('node:assert/strict');
const { readFile } = require('node:fs/promises');
const path = require('node:path');
const { test } = require('node:test');

async function moduleDataUrl(file) {
  let source = await readFile(file, 'utf8');
  if (path.basename(file) === 'data.js') {
    const geo = await moduleDataUrl(path.join(__dirname, '..', 'js', 'geo.js'));
    const tiles = await moduleDataUrl(path.join(__dirname, '..', 'js', 'tiles.js'));
    source = source.replace("from './geo.js'", `from '${geo}'`).replace("from './tiles.js'", `from '${tiles}'`);
  } else if (path.basename(file) === 'tiles.js') {
    const geo = await moduleDataUrl(path.join(__dirname, '..', 'js', 'geo.js'));
    source = source.replace("from './geo.js'", `from '${geo}'`);
  }
  return `data:text/javascript;base64,${Buffer.from(source).toString('base64')}`;
}

const dataP = moduleDataUrl(path.join(__dirname, '..', 'js', 'data.js')).then((url) => import(url));
const tilesP = moduleDataUrl(path.join(__dirname, '..', 'js', 'tiles.js')).then((url) => import(url));

function point(lng, lat) {
  return [lng, lat];
}

async function withFetch(mock, fn) {
  const oldFetch = globalThis.fetch;
  globalThis.fetch = mock;
  try {
    return await fn();
  } finally {
    if (oldFetch === undefined) delete globalThis.fetch;
    else globalThis.fetch = oldFetch;
  }
}

test('Không gộp chi nhánh cùng tên ở xa, nhưng gộp bản ghi gần và giữ điểm gần tâm', async () => {
  const { mergePois, POI_MERGE_DISTANCE_M } = await dataP;
  const center = point(106.7, 10.9);
  const near = point(106.70025, 10.9);
  const nearer = point(106.70005, 10.9);
  const far = point(106.703, 10.9);
  const pois = mergePois([
    { id: 'tile/one', name: 'Trường A', cat: 'school', lngLat: near, dist: 30 },
    { id: 'photon/way/2', name: 'Trường A', cat: 'school', lngLat: nearer, dist: 6 },
    { id: 'tile/two', name: 'Trường A', cat: 'school', lngLat: far, dist: 320 },
    { id: 'tile/clinic', name: 'Trường A', cat: 'clinic', lngLat: nearer, dist: 6 },
  ], center);

  assert.equal(POI_MERGE_DISTANCE_M, 70);
  assert.deepEqual(pois.map((p) => p.id), ['photon/way/2', 'tile/clinic', 'tile/two']);
  assert.equal(new Set(pois.map((p) => p.id)).size, pois.length);
});

test('ID tiện ích ô bản đồ ổn định theo ID nguồn và phân biệt ô không có ID', async () => {
  const { poiSourceId } = await tilesP;
  assert.equal(poiSourceId(12345, 1, 2, 3), 'tile/12345');
  assert.equal(poiSourceId(12345, 9, 9, 9), 'tile/12345');
  assert.equal(poiSourceId(null, 1, 2, 3), 'tile/1/2/3');
});

test('Timeout khi fetch không trả lời sẽ abort và không chặn lời gọi kế tiếp trong queue', async () => {
  const data = await dataP;
  const restore = data.__setRouteTestConfig({ timeoutMs: 15, minIntervalMs: 0, sleep: async () => {} });
  data.__resetRouteStateForTests();
  const signals = [];
  let calls = 0;
  try {
    await withFetch((url, options) => {
      calls++;
      signals.push(options.signal);
      if (calls === 1) return new Promise(() => {});
      return Promise.resolve({
        ok: true,
        json: async () => ({ routes: [{ geometry: { coordinates: [[106.7, 10.9], [106.71, 10.91]] }, distance: 1500, duration: 120 }] }),
      });
    }, async () => {
      const first = data.fetchRoute(point(106.7, 10.9), point(106.71, 10.91));
      const second = data.fetchRoute(point(106.7, 10.9), point(106.72, 10.92));
      const [fallback, route] = await Promise.all([first, second]);
      assert.equal(calls, 2);
      assert.equal(signals[0].aborted, true);
      assert.equal(fallback.road, false);
      assert.match(fallback.warning, /OSRM/);
      assert.match(fallback.error, /quá thời gian/);
      assert.equal(route.road, true);
    });
  } finally {
    data.__resetRouteStateForTests();
    restore();
  }
});

test('Timeout khi đọc body cũng abort, xoá cache lỗi và cho phép thử lại', async () => {
  const data = await dataP;
  const restore = data.__setRouteTestConfig({ timeoutMs: 15, minIntervalMs: 0, sleep: async () => {} });
  data.__resetRouteStateForTests();
  let calls = 0;
  let bodySignal;
  try {
    await withFetch((_url, options) => {
      calls++;
      if (calls === 1) {
        bodySignal = options.signal;
        return Promise.resolve({ ok: true, json: () => new Promise(() => {}) });
      }
      return Promise.resolve({
        ok: true,
        json: async () => ({ routes: [{ geometry: { coordinates: [[106.7, 10.9], [106.71, 10.91]] }, distance: 1500, duration: 120 }] }),
      });
    }, async () => {
      const first = await data.fetchRoute(point(106.7, 10.9), point(106.71, 10.91));
      const second = await data.fetchRoute(point(106.7, 10.9), point(106.71, 10.91));
      assert.equal(first.road, false);
      assert.equal(bodySignal.aborted, true);
      assert.equal(second.road, true);
      assert.equal(calls, 2);
    });
  } finally {
    data.__resetRouteStateForTests();
    restore();
  }
});

test('Cache thành công, gộp lời gọi đồng thời và vẫn giữ khoảng nghỉ rate limit', async () => {
  const data = await dataP;
  const waits = [];
  const restore = data.__setRouteTestConfig({ timeoutMs: 50, minIntervalMs: 1000, sleep: async (ms) => waits.push(ms) });
  data.__resetRouteStateForTests();
  let calls = 0;
  try {
    await withFetch(async () => {
      calls++;
      return {
        ok: true,
        json: async () => ({ routes: [{ geometry: { coordinates: [[106.7, 10.9], [106.71, 10.91]] }, distance: 1500, duration: 120 }] }),
      };
    }, async () => {
      const a = data.fetchRoute(point(106.7, 10.9), point(106.71, 10.91));
      const b = data.fetchRoute(point(106.7, 10.9), point(106.71, 10.91));
      const [first, coalesced] = await Promise.all([a, b]);
      const other = await data.fetchRoute(point(106.7, 10.9), point(106.72, 10.92));
      const cached = await data.fetchRoute(point(106.7, 10.9), point(106.71, 10.91));
      assert.equal(first, coalesced);
      assert.equal(first, cached);
      assert.equal(other.road, true);
      assert.equal(calls, 2);
      assert.ok(waits.some((ms) => ms >= 900), waits);
    });
  } finally {
    data.__resetRouteStateForTests();
    restore();
  }
});
