const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test, beforeEach } = require('node:test');

const read = (name) => fs.readFileSync(path.join(__dirname, '..', 'js', name), 'utf8');
const url = (source) => `data:text/javascript;base64,${Buffer.from(source).toString('base64')}`;
// geo.js chỉ nạp proj4 từ CDN khi đổi toạ độ VN-2000, phần hình học chạy độc lập
const geoURL = url(read('geo.js')), geoP = import(geoURL);
const routingP = import(url(read('routing.js').replace("'./geo.js'", JSON.stringify(geoURL))));

const M = 1 / 111320; // độ/mét quanh xích đạo
const at = (x, y) => [106 + x * M, y * M];
const encode = (coords) => {
  let out = '', pa = 0, po = 0;
  const put = (v) => { let n = v < 0 ? ~(v << 1) : v << 1; while (n >= 32) { out += String.fromCharCode((32 | (n & 31)) + 63); n >>= 5; } out += String.fromCharCode(n + 63); };
  for (const [lon, lat] of coords) { const a = Math.round(lat * 1e6), o = Math.round(lon * 1e6); put(a - pa); put(o - po); pa = a; po = o; }
  return out;
};
const trip = (coords, km, time, names) => ({ summary: { length: km, time }, legs: [{ shape: encode(coords), maneuvers: names.map((name, i) => ({ street_names: name ? [name] : undefined, begin_shape_index: i, end_shape_index: Math.min(i + 1, coords.length - 1) })) }] });
const ok = (json) => ({ ok: true, json: async () => json });
const osrm = ok({ routes: [{ geometry: { coordinates: [at(0, 0), at(500, 0)] }, distance: 500, duration: 60 }] });

let warn;
beforeEach(async (t) => {
  const r = await routingP;
  const restore = r.__setRouteTestConfig({ timeoutMs: 15, minIntervalMs: 0, sleep: async () => {} });
  r.__resetRouteStateForTests();
  warn = console.warn; console.warn = () => {};
  const oldFetch = globalThis.fetch;
  t.after(() => { restore(); r.__resetRouteStateForTests(); console.warn = warn; globalThis.fetch = oldFetch; });
});

test('Đọc đúng hình tuyến Valhalla và hỏi đúng phương tiện', async () => {
  const { fetchRoute, decodeShape } = await routingP;
  const coords = [at(0, 0), at(300, 0), at(300, 400)];
  for (const [i, q] of decodeShape(encode(coords)).entries()) assert.ok(Math.abs(q[0] - coords[i][0]) < 1e-6 && Math.abs(q[1] - coords[i][1]) < 1e-6);
  const bodies = [];
  globalThis.fetch = async (_u, o) => { bodies.push(JSON.parse(o.body)); return ok({ trip: trip(coords, 0.7, 90, ['Đường A', 'Đại lộ B', '']) }); };
  const route = await fetchRoute(at(0, 0), at(300, 400));
  await fetchRoute(at(0, 0), at(300, 400), { mode: 'auto' });
  assert.deepEqual(bodies.map((b) => b.costing), ['motor_scooter', 'auto'], 'Đổi phương tiện phải hỏi lại');
  assert.deepEqual([route.road, route.source, route.via, route.distance], [true, 'Valhalla', 'Đại lộ B', 700]);
});

test('Tên đường: ưu tiên tên quen gọi hơn số hiệu', async () => {
  const { streetName } = await routingP;
  assert.equal(streetName(['QL.13', 'Đại lộ Bình Dương']), 'Đại lộ Bình Dương');
  assert.equal(streetName(['ĐT 743A']), 'ĐT 743A'); assert.equal(streetName(undefined), '');
});

test('Chọn tuyến ít rẽ khi chênh ít, không nhận đường vòng xa', async () => {
  const { pickRoute } = await routingP;
  const r = (id, distance, duration, turns) => ({ id, distance, duration, steps: Array(turns + 2) });
  assert.equal(pickRoute([r('ngoằn ngoèo', 1000, 200, 10), r('thẳng', 1080, 220, 2)]).id, 'thẳng');
  assert.equal(pickRoute([r('ngắn', 1000, 200, 6), r('vòng xa', 1900, 150, 0)]).id, 'ngắn');
  assert.equal(pickRoute([r('duy nhất', 1000, 200, 6)]).id, 'duy nhất');
});

test('Khu có ranh: tuyến dừng ở lối vào, chạy sát ranh chưa tính là vào', async () => {
  const { fetchRoute } = await routingP, { haversine } = await geoP;
  const area = [[at(-500, -100), at(1500, -100), at(1500, -2000), at(-500, -2000), at(-500, -100)]];
  const coords = [at(0, 0), at(0, -95), at(400, -105), at(400, -1000)]; // đoạn giữa men theo ranh, lấn 5 m
  globalThis.fetch = async () => ok({ trip: trip(coords, 1.39, 300, ['Đường A', 'Đường B', 'Đường C']) });
  const route = await fetchRoute(at(0, 0), at(400, -1000), { area });
  const gate = route.coords.at(-1);
  assert.ok(haversine(gate, at(400, -115)) < 8, JSON.stringify(gate));
  assert.ok(route.clipped && route.distance > 480 && route.distance < 530, String(route.distance));
  assert.ok(Math.abs(route.duration / 300 - route.distance / 1390) < 1e-9);
  const inside = await fetchRoute(at(400, -900), at(400, -1000), { area });
  assert.equal(inside.clipped, undefined, 'Lô nằm trong khu thì giữ nguyên tuyến');
});

test('Nối ra đường chính: chọn chỗ ra nhanh nhất và dừng ngay khi chạm đường', async () => {
  const { connectRoad } = await routingP, { haversine } = await geoP;
  const road = [[at(-1000, -300), at(1000, -300)]], asked = [];
  globalThis.fetch = async (u, o) => {
    const body = JSON.parse(o.body); asked.push(u.split('/').pop());
    if (u.endsWith('sources_to_targets')) return ok({ sources_to_targets: [body.targets.map((t, i) => ({ to_index: i, time: haversine([t.lon, t.lat], at(-400, -300)) }))] });
    const end = [body.locations[1].lon, body.locations[1].lat];
    assert.ok(haversine(end, at(-400, -300)) < 60);
    return ok({ trip: trip([at(0, 0), at(-400, 0), at(-400, -300), at(0, -300)], 1.1, 200, ['Đường A', 'Đường B', 'Đại lộ']) });
  };
  const c = await connectRoad(at(0, 0), road);
  assert.deepEqual(asked, ['sources_to_targets', 'route']);
  assert.ok(haversine(c.point, at(-400, -300)) < 20, 'Không chạy ngược dọc đại lộ');
  assert.ok(c.distance > 670 && c.distance < 705, String(c.distance));
  const facing = await connectRoad(at(0, -290), road);
  assert.equal(facing.distance < 25, true); assert.equal(asked.length, 2, 'Mặt tiền đường thì không cần hỏi máy chủ');
});

test('Valhalla lỗi/treo: huỷ yêu cầu, chuyển OSRM, tạm nghỉ rồi thử lại; hỏng cả hai thì ước tính', async () => {
  const { fetchRoute, __setRouteTestConfig } = await routingP;
  let now = 0, signal; const hosts = [];
  __setRouteTestConfig({ now: () => now });
  globalThis.fetch = (u, o) => {
    const host = u.includes('valhalla') ? 'V' : 'O'; hosts.push(host);
    if (host === 'O') return Promise.resolve(osrm);
    signal = o.signal; return new Promise(() => {});
  };
  const first = await fetchRoute(at(0, 0), at(500, 0));
  assert.equal(signal.aborted, true); assert.deepEqual([first.road, first.source], [true, 'OSRM']);
  await fetchRoute(at(0, 0), at(501, 0));
  assert.deepEqual(hosts, ['V', 'O', 'O'], 'Không chờ lại nguồn đang hỏng cho từng tiện ích');
  now = 61000;
  await fetchRoute(at(0, 0), at(502, 0));
  assert.equal(hosts[3], 'V');
  globalThis.fetch = async () => ({ ok: false, status: 500 });
  now = 200000;
  const fallback = await fetchRoute(at(0, 0), at(503, 0));
  assert.equal(fallback.road, false); assert.match(fallback.warning, /OSRM/); assert.equal(fallback.coords.length, 2);
  globalThis.fetch = async () => osrm;
  assert.equal((await fetchRoute(at(0, 0), at(503, 0))).road, true, 'Tuyến ước tính không bị nhớ');
});

test('Một điểm không có đường (400) không làm nghỉ Valhalla cho các điểm khác', async () => {
  const { fetchRoute } = await routingP; const hosts = [];
  globalThis.fetch = async (u) => { hosts.push(u.includes('valhalla') ? 'V' : 'O'); return hosts.length === 1 ? { ok: false, status: 400 } : u.includes('valhalla') ? ok({ trip: trip([at(0, 0), at(500, 0)], 0.5, 60, ['A']) }) : osrm; };
  await fetchRoute(at(0, 0), at(500, 0)); await fetchRoute(at(0, 0), at(600, 0));
  assert.deepEqual(hosts, ['V', 'O', 'V']);
});

test('Gộp lời gọi trùng, nhớ tuyến thành công và giữ 1 yêu cầu/giây', async () => {
  const { fetchRoute, __setRouteTestConfig } = await routingP; const waits = []; let calls = 0;
  __setRouteTestConfig({ minIntervalMs: 1000, sleep: async (ms) => waits.push(ms) });
  globalThis.fetch = async () => { calls++; return ok({ trip: trip([at(0, 0), at(500, 0)], 0.5, 60, ['A']) }); };
  const [a, b] = await Promise.all([fetchRoute(at(0, 0), at(500, 0)), fetchRoute(at(0, 0), at(500, 0))]);
  await fetchRoute(at(0, 0), at(700, 0));
  assert.equal(a, b); assert.equal(await fetchRoute(at(0, 0), at(500, 0)), a);
  assert.equal(calls, 2); assert.ok(waits.some((ms) => ms >= 900), String(waits));
});

test('Khoảng cách tới khu rộng tính tới mép; đọc được ranh nhiều mảnh', async () => {
  const { areaRings, poiDistance, haversine } = await geoP;
  const square = (x) => [at(x, -100), at(x + 200, -100), at(x + 200, -900), at(x, -900), at(x, -100)];
  const area = areaRings({ type: 'MultiPolygon', coordinates: [[square(-100)], [square(900)]] });
  assert.equal(area.length, 2);
  assert.ok(Math.abs(poiDistance(at(0, 0), { lngLat: at(0, -500), area }) - 100) < 1);
  assert.equal(poiDistance(at(0, -300), { lngLat: at(0, -500), area }), 0);
  assert.equal(poiDistance(at(0, 0), { lngLat: at(0, -500) }), haversine(at(0, 0), at(0, -500)));
  assert.equal(areaRings({ type: 'Point', coordinates: [1, 2] }), null); assert.equal(areaRings(undefined), null);
});

test('Nguồn dự phòng vẫn cho thời gian sát thực tế theo phương tiện', async () => {
  const { fetchRoute } = await routingP;
  globalThis.fetch = async (u) => (u.includes('valhalla') ? { ok: false, status: 400 } : osrm); // OSRM: 500 m, 60 giây đường vắng
  assert.equal((await fetchRoute(at(0, 0), at(500, 0))).duration, 120);
  assert.equal(Math.round((await fetchRoute(at(0, 0), at(500, 0), { mode: 'pedestrian' })).duration), 375);
  globalThis.fetch = async () => ({ ok: false, status: 400 });
  const guess = await fetchRoute(at(0, 0), at(900, 0));
  assert.equal(guess.road, false); assert.ok(Math.abs(guess.duration - (guess.distance / 20) * 3.6) < 1e-6);
});

test('Bảng thời gian: một yêu cầu cho mọi tiện ích, khu rộng tính tới mép, lỗi mạng thì trả rỗng', async () => {
  const { tripTimes } = await routingP; const asked = [];
  const area = [[at(100, -100), at(300, -100), at(300, 100), at(100, 100), at(100, -100)]];
  const pois = [{ id: 'cho', lngLat: at(500, 0) }, { id: 'kcn', lngLat: at(200, 0), area }];
  globalThis.fetch = async (_u, o) => { asked.push(JSON.parse(o.body)); return ok({ sources_to_targets: [[{ to_index: 0, time: 90, distance: 0.6 }, { to_index: 1, time: null, distance: null }]] }); };
  const times = await tripTimes(at(0, 0), pois);
  assert.deepEqual([...times], [['cho', { distance: 600, duration: 90 }]]);
  assert.ok(Math.abs(asked[0].targets[1].lon - at(100, 0)[0]) < 1e-6);
  await tripTimes(at(0, 0), pois); assert.equal(asked.length, 1);
  globalThis.fetch = async () => ({ ok: false, status: 500 });
  assert.equal((await tripTimes(at(9, 9), pois)).size, 0);
  assert.equal((await tripTimes(at(0, 0), [])).size, 0);
});
