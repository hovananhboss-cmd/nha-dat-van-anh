const assert = require('node:assert/strict');
const { readFile } = require('node:fs/promises');
const path = require('node:path');
const { test } = require('node:test');

const geo = readFile(path.join(__dirname, '..', 'js', 'geo.js'), 'utf8')
  .then(source => import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`));
const gps = [106.7212813, 10.9402770];

function near(actual, expected, tolerance = 1e-9) {
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} phải gần ${expected} (±${tolerance})`);
}

test('Đọc GPS lat trước lng và các dấu phân cách nhập tay', async () => {
  const { parseLatLng } = await geo;
  for (const text of [
    '10.9402770, 106.7212813',
    '10.9402770; 106.7212813',
    '10.9402770 106.7212813',
    '10,9402770; 106,7212813',
    '10,9402770 106,7212813',
    '(10.9402770, +106.7212813)',
  ]) assert.deepEqual(parseLatLng(text), gps, text);
  assert.deepEqual(parseLatLng('-10.9402770, -106.7212813'), gps.map(n => -n));
});

test('Ưu tiên ghim/query Google trước tâm khung @', async () => {
  const { parseLatLng } = await geo;
  const viewport = '@10.9410000,106.7190000,17z';
  assert.deepEqual(parseLatLng(`https://www.google.com/maps/place/test/${viewport}/data=!3d10.9402770!4d106.7212813!16sabc`), gps);
  for (const key of ['q', 'query', 'll', 'center', 'destination', 'daddr', 'sll']) {
    assert.deepEqual(parseLatLng(`https://www.google.com/maps/${viewport}?${key}=10.9402770%2C%20106.7212813`), gps, key);
  }
  assert.deepEqual(parseLatLng(`https://www.google.com/maps/${viewport}?q=loc:10.9402770,+106.7212813`), gps);
  for (const kind of ['place', 'search']) {
    assert.deepEqual(parseLatLng(`https://www.google.com/maps/${kind}/10.9402770,+106.7212813/${viewport}`), gps);
  }
  assert.deepEqual(parseLatLng(`https://www.google.com/maps/${viewport}`), [106.719, 10.941]);
});

test('Từ chối trọn token sai, không lấy chuỗi con hoặc tự đảo lng trước lat', async () => {
  const { parseLatLng } = await geo;
  for (const text of [
    '110.9402770, 106.7212813',
    '106.7212813, 10.9402770',
    '-110.9402770, 106.7212813',
    '10.9402770, 180.7212813',
    '10.9402770, -180.7212813',
    'a10.9402770, 106.7212813',
    '10.9402770, 106.7212813abc',
    '1.10.9402770, 106.7212813',
    '--10.9402770, 106.7212813',
    '1e10.9402770, 106.7212813',
    '10.9402770, 106.7212813.4',
    '110,9402770; 106,7212813',
    'https://www.google.com/maps/@110.9402770,106.7212813,17z',
    'https://www.google.com/maps/@10.9410000,106.7190000,17z/data=!3d110.9402770!4d106.7212813',
    'https://www.google.com/maps/@10.9410000,106.7190000,17z?q=110.9402770,106.7212813',
  ]) assert.equal(parseLatLng(text), null, text);
  assert.deepEqual(parseLatLng('90.0000, 180.0000'), [180, 90]);
  assert.deepEqual(parseLatLng('10.9402770, 6.7212813'), [6.7212813, 10.9402770]);
});

test('Giữ định dạng độ phút giây và hướng Nam/Tây', async () => {
  const { parseLatLng } = await geo;
  const expected = [106 + 42 / 60 + 3.2 / 3600, 10 + 46 / 60 + 36.8 / 3600];
  assert.deepEqual(parseLatLng('10°46\'36.8"N 106°42\'03.2"E'), expected);
  assert.deepEqual(parseLatLng('10°46′36.8″S+106°42′03.2″W'), expected.map(n => -n));
  assert.equal(parseLatLng('10°60\'00"N 106°42\'03.2"E'), null);
  assert.equal(parseLatLng('110°46\'36.8"N 106°42\'03.2"E'), null);
});

test('Khoảng cách tới giữa đoạn dài thay vì đỉnh', async () => {
  const { nearestOnLine, pointToLineDist } = await geo;
  const line = [[-0.02, 0.0001], [0.02, 0.0001]];
  const original = JSON.stringify(line);
  assert.deepEqual(nearestOnLine([0, 0], line), [0, 0.0001]);
  near(pointToLineDist([0, 0], line), 11.119508, 0.001);
  assert.equal(JSON.stringify(line), original);
});

test('Chiếu metric đúng tỷ lệ kinh/vĩ trên tuyến ở Việt Nam và xét mọi đoạn', async () => {
  const { nearestOnLine, pointToLineDist, haversine } = await geo;
  const a = [105, 22], b = [105.02, 22.02], p = [105.02, 22];
  const q = nearestOnLine(p, [a, b]);
  const k = Math.cos(22.01 * Math.PI / 180);
  const t = k * k / (1 + k * k);
  near(q[0], 105 + 0.02 * t);
  near(q[1], 22 + 0.02 * t);
  assert.ok(q[0] < 105.01);
  near(pointToLineDist(p, [a, b]), haversine(p, q));
  assert.deepEqual(nearestOnLine([0, 0], [[-0.02, 0.02], [-0.02, 0.0001], [0.02, 0.0001]]), [0, 0.0001]);
});

test('Clamp đầu/cuối đoạn; xử lý đoạn trùng, đường một điểm và đường rỗng', async () => {
  const { nearestOnLine, pointToLineDist, haversine } = await geo;
  const a = [106, 11], b = [106.01, 11];
  assert.deepEqual(nearestOnLine([105.99, 11], [a, b]), a);
  assert.deepEqual(nearestOnLine([106.02, 11], [a, b]), b);
  assert.deepEqual(nearestOnLine([106.005, 11], [a, a, b, b]), [106.005, 11]);
  assert.deepEqual(nearestOnLine([106.005, 11.001], [a, a]), a);
  near(pointToLineDist([106.005, 11.001], [a, a]), haversine([106.005, 11.001], a));
  assert.deepEqual(nearestOnLine([106.005, 11], [a]), a);
  assert.equal(nearestOnLine([106.005, 11], []), undefined);
  assert.equal(pointToLineDist([106.005, 11], []), Infinity);
});

test('Giữ nguyên đọc số VN-2000, kinh tuyến và diện tích trực tiếp X/Y', async () => {
  const { parseCornerRows, extractNumbers, parseLon0, polygonArea, edgeLengths } = await geo;
  const text = `1210022,957 605979,2481
1210017,957 605979,2231
1210018,086 605953,2231
1210023,086 605953,2481`;
  const rows = parseCornerRows(`${text}\n1210022,957 605979,2481`);
  assert.deepEqual(rows, { vn: [
    { X: 1210022.957, Y: 605979.2481 },
    { X: 1210017.957, Y: 605979.2231 },
    { X: 1210018.086, Y: 605953.2231 },
    { X: 1210023.086, Y: 605953.2481 },
  ], gps: [] });
  assert.deepEqual(extractNumbers('1.210.022,957 605.979,2481'), [1210022.957, 605979.2481]);
  for (const lon0 of ["105°45'", '105 45', '105.75', '105,75', 'KTT 105°45′']) assert.equal(parseLon0(lon0), 105.75);
  // Dịch gốc trước phép shoelace để giữ phần thập phân của số trên sổ.
  const origin = rows.vn[0];
  const xy = rows.vn.map(({ X, Y }) => [X - origin.X, Y - origin.Y]);
  const area = Math.abs(xy.reduce((sum, p, i) => {
    const q = xy[(i + 1) % xy.length];
    return sum + p[0] * q[1] - q[0] * p[1];
  }, 0)) / 2;
  near(area, 130.003225, 1e-6);
  const vnEdges = rows.vn.map((p, i) => {
    const q = rows.vn[(i + 1) % rows.vn.length];
    return Math.hypot(q.X - p.X, q.Y - p.Y);
  }).sort((a, b) => a - b);
  near(vnEdges[0], 5, 0.01);
  near(vnEdges[1], 5, 0.01);
  near(vnEdges[2], 26, 0.01);
  near(vnEdges[3], 26, 0.01);
  assert.deepEqual(parseCornerRows('10.9402770, 106.7212813').gps, [gps]);
  const plot = [[106.7212813, 10.940277], [106.7213313, 10.940277], [106.7213313, 10.940017], [106.7212813, 10.940017]];
  assert.ok(polygonArea(plot) > 150 && polygonArea(plot) < 165);
  const edges = edgeLengths(plot);
  assert.ok(edges[0] > 5 && edges[0] < 6);
  assert.ok(edges[1] > 28 && edges[1] < 30);
});
