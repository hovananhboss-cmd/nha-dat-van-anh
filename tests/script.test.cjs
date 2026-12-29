const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const { runInNewContext } = require('node:vm');

const source = readFileSync(path.join(__dirname, '..', 'js', 'script.js'), 'utf8')
  .replace(/^import .*;\r?\n/gm, '')
  .replace(/^export /gm, '');
const geoSource = readFileSync(path.join(__dirname, '..', 'js', 'geo.js'), 'utf8');
const geo = import(`data:text/javascript;base64,${Buffer.from(geoSource).toString('base64')}`);
const scenesSource = readFileSync(path.join(__dirname, '..', 'js', 'scenes.js'), 'utf8')
  .replace(/^import[\s\S]*?;\r?\n/gm, '')
  .replace(/^export /gm, '');

async function sceneHarness() {
  const { fmtDist, tripMinutes } = await geo;
  const { poiSub } = runInNewContext(`${scenesSource}\n;({ poiSub });`, { fmtDist, tripMinutes });
  return runInNewContext(`${source}\n;({ generateSceneScript, describeScriptScenes });`, { fmtDist, poiSub, CATS: {} });
}

async function generate(input) {
  const { fmtDist } = await geo;
  const { generateScript } = runInNewContext(`${source}\n;({ generateScript });`, { fmtDist, CATS: {} });
  return generateScript({ info: { title: 'Lô đất A', area: '130 m²', legal: 'Sổ riêng', price: '2 tỷ' }, pois: [], ...input });
}

test('Đường cách 1,8 km chỉ là kết nối, không suy diễn mặt tiền ở mọi giọng', async () => {
  for (const tone of ['pro', 'sale', 'friendly', 'fun']) {
    const script = await generate({ tone, roads: [{ name: 'ĐT 743', dist: 1800 }] });
    assert.match(script, /kết nối tới ĐT 743/i, tone);
    assert.match(script, /1(?:,| phẩy )8 km/, tone);
    assert.doesNotMatch(script, /mặt tiền|tiếp giáp|nằm ngay|vị trí ngay/i, tone);
    assert.match(script, /Lô đất A/);
    assert.match(script, /130 mét vuông/);
    assert.match(script, /2 tỷ/);
  }
});

test('Ưu tiên khoảng cách đường nối và không suy diễn tiếp giáp dù khoảng cách bằng 0', async () => {
  const routed = await generate({ roads: [{ name: 'QL 13', dist: 1800, connector: { distance: 2500 } }] });
  assert.match(routed, /2(?:,| phẩy )5 km/);
  assert.doesNotMatch(routed, /1(?:,| phẩy )8 km/);
  const atRoad = await generate({ roads: [{ name: 'Đường A', dist: 0 }] });
  assert.match(atRoad, /0 m/);
  assert.doesNotMatch(atRoad, /mặt tiền|tiếp giáp/i);
});

test('Thiếu khoảng cách không bịa số; không có đường thì bỏ câu kết nối', async () => {
  for (const dist of [undefined, null, NaN, -10, Infinity]) {
    const script = await generate({ roads: [{ name: 'Đường A', dist }] });
    assert.match(script, /kết nối tới Đường A/i);
    assert.doesNotMatch(script, /NaN|Infinity|undefined|khoảng.*\d/);
  }
  for (const roads of [undefined, [], [{ dist: 1800 }]]) {
    const script = await generate({ roads });
    assert.doesNotMatch(script, /kết nối tới|NaN|undefined/i);
  }
});

test('Mẫu theo cảnh đồng bộ, đúng thứ tự và đếm occurrence riêng cho từng tên', async () => {
  const { generateSceneScript } = await sceneHarness();
  const names = ['intro', 'zoomlot', 'plot', 'road', 'iso', 'scan', 'radar', 'poi', 'media', 'poi',
    'overview', 'region', 'region', 'region-all', 'infra', 'media', 'outro', 'custom'];
  const scenes = Object.freeze(names.map((name) => Object.freeze({ name, dur: 4, start: 100, draw() {} })));
  const info = Object.freeze({ title: 'Lô đất A', address: 'Thuận An', area: '130 m²' });
  const input = { scenes, info };
  const result = generateSceneScript(input);
  assert.equal(typeof result.then, 'undefined');
  assert.equal(JSON.stringify(result), JSON.stringify(generateSceneScript(input)));
  assert.deepEqual(Array.from(result, (item) => item.sceneKey), [
    'intro:0', 'zoomlot:0', 'plot:0', 'road:0', 'iso:0', 'scan:0', 'radar:0', 'poi:0', 'media:0', 'poi:1',
    'overview:0', 'region:0', 'region:1', 'region-all:0', 'infra:0', 'media:1', 'outro:0', 'custom:0',
  ]);
  for (const item of result) {
    assert.deepEqual(Object.keys(item), ['sceneKey', 'text']);
    assert.ok(item.text.length > 0);
    assert.doesNotMatch(item.text, /undefined|NaN|Infinity|\.\./);
  }
  assert.match(result[0].text, /Lô đất A tại Thuận An/);
  assert.match(result[1].text, /130 mét vuông/);
  assert.deepEqual(Array.from(generateSceneScript({ scenes: [] })), []);
});

test('Mẫu gắn đúng tiện ích, đường có cảnh thực và điểm mốc theo occurrence', async () => {
  const { generateSceneScript } = await sceneHarness();
  const result = generateSceneScript({
    scenes: ['road', 'poi', 'road', 'poi', 'region', 'infra', 'scan'].map((name) => ({ name })),
    roads: [{ name: 'Đường không có cảnh', dist: 10 },
      { name: 'QL 13', dist: 1800, connector: { distance: 2500 } },
      { name: 'ĐT 743', dist: 0, connector: { distance: 0 } }],
    pois: [{ name: 'Trường A', cat: 'school', route: { distance: 1500, road: true } },
      { name: 'Chợ B', cat: 'market', dist: 700 }],
    landmarks: [{ name: 'Thành phố Hồ Chí Minh', short: 'TP.HCM', dist: 30000 }],
    infra: [{ name: 'Vành đai 3' }], scanRadius: 2000, speedKmh: 30,
  });
  assert.match(result[0].text, /QL 13, khoảng 2 phẩy 5 km/);
  assert.match(result[1].text, /Trường A.*1 phẩy 5 km.*3 phút/);
  assert.match(result[2].text, /ĐT 743, khoảng 0 m/);
  assert.match(result[3].text, /Chợ B, cách khoảng 700 m/);
  assert.match(result[4].text, /TP.HCM.*30(?: phẩy 0)? km/);
  assert.match(result[5].text, /Vành đai 3/);
  assert.match(result[6].text, /bán kính 2(?: phẩy 0)? km/);
  assert.doesNotMatch(result.map((item) => item.text).join(' '), /không có cảnh|mặt tiền|tiếp giáp|đang thi công|hoàn thành/i);
});

test('Mẫu không suy diễn pháp lý, giá, tiếp giáp hoặc cam kết phút di chuyển ở mọi giọng', async () => {
  const { generateSceneScript } = await sceneHarness();
  for (const tone of ['pro', 'sale', 'friendly', 'fun']) {
    const input = { scenes: ['intro', 'zoomlot', 'road', 'iso', 'outro'].map((name) => ({ name })),
      tone, roads: [{ name: 'Đường A', dist: 0 }], info: { title: 'Lô đất A' } };
    const text = generateSceneScript(input).map((item) => item.text).join(' ');
    assert.doesNotMatch(text, /mặt tiền|tiếp giáp|sang tên|sổ riêng|pháp lý|giá|trung tâm|đầy đủ|có hạn/i);
    const supplied = generateSceneScript({ ...input,
      info: { legal: 'Sổ riêng', price: '2 tỷ', agent: 'Văn Anh', phone: '0866.739.369' } });
    assert.match(supplied[1].text, /pháp lý theo thông tin cung cấp: Sổ riêng/);
    assert.match(supplied[4].text, /Giá theo thông tin cung cấp: 2 tỷ.*Văn Anh.*0866 739 369/);
    assert.doesNotMatch(supplied.map((item) => item.text).join(' '), /sang tên ngay|giá chỉ|khuyến mãi/i);
  }
});

test('Mẫu bỏ số liệu khoảng cách không hợp lệ và vẫn mô tả cảnh thiếu dữ kiện', async () => {
  const { generateSceneScript } = await sceneHarness();
  for (const dist of [undefined, null, NaN, Infinity, -1]) {
    const result = generateSceneScript({ scenes: [{ name: 'poi' }, { name: 'road' }],
      pois: [{ name: 'Chợ A', dist, route: { distance: dist } }], roads: [{ name: 'Đường B', dist }] });
    assert.equal(result[0].text, 'Chợ A.');
    assert.equal(result[1].text, 'Kết nối tới Đường B.');
  }
});

test('Mẫu ưu tiên ý chính, bỏ chi tiết trọn vẹn theo dur, không cắt dở tên hay CTA lặp', async () => {
  const { generateSceneScript } = await sceneHarness();
  const info = { title: 'Lô đất A', address: 'Thuận An', area: '130 m²', size: '5 x 26 m',
    direction: 'Đông', legal: 'Sổ riêng', agent: 'Văn Anh', phone: '0866.739.369', price: '2 tỷ' };
  const names = ['intro', 'zoomlot', 'plot', 'road', 'iso', 'scan', 'radar', 'poi', 'overview', 'region', 'region-all', 'infra', 'media', 'outro', 'custom'];
  const input = { info, pois: [{ name: 'Trường trung học cơ sở An Bình', dist: 700 }],
    roads: [{ name: 'ĐT 743', dist: 1200 }], landmarks: [{ name: 'Điểm mốc A', dist: 12000 }],
    infra: [{ name: 'Vành đai 3' }, { name: 'Vành đai 4' }], scanRadius: 2000 };
  for (const tone of ['pro', 'sale', 'friendly', 'fun']) {
    const long = generateSceneScript({ ...input, tone, scenes: names.map((name) => ({ name, dur: 20 })) });
    const short = generateSceneScript({ ...input, tone, scenes: names.map((name) => ({ name, dur: 2 })) });
    const tiny = generateSceneScript({ ...input, tone, scenes: names.map((name) => ({ name, dur: 0.5 })) });
    assert.equal(short[1].text, '130 mét vuông.');
    assert.match(long[1].text, /130 mét vuông.*5 x 26 m.*Đông.*Sổ riêng/);
    assert.equal(short[3].text, 'ĐT 743.');
    assert.match(long[3].text, /ĐT 743, khoảng 1 phẩy 2 km/);
    assert.match(long[7].text, /Trường trung học cơ sở An Bình.*700 m/);
    assert.doesNotMatch(short[7].text, /Trường trung học cơ sở/);
    for (let i = 0; i < names.length; i++) {
      assert.ok(short[i].text.split(/\s+/).length <= 4, `${tone}/${names[i]}: ${short[i].text}`);
      assert.ok(tiny[i].text.split(/\s+/).length <= 2, `${tone}/${names[i]}: ${tiny[i].text}`);
      assert.ok(short[i].text.length <= long[i].text.length);
      if (names[i] !== 'outro') assert.doesNotMatch(long[i].text, /Liên hệ|0866|2 tỷ|gọi ngay/i);
    }
    assert.match(long.at(-2).text, /Liên hệ Văn Anh.*0866 739 369/);
  }
});

test('Subset giữ khóa và nguồn dữ kiện của occurrence gốc, không đánh lại từ 0', async () => {
  const { generateSceneScript, describeScriptScenes } = await sceneHarness();
  const scenes = [{ name: 'poi', sceneKey: 'poi:1', dur: 8 }];
  const input = { scenes, pois: [{ name: 'Chợ A', dist: 100 }, { name: 'Trường B', dist: 700 }] };
  const result = generateSceneScript(input);
  assert.equal(result[0].sceneKey, 'poi:1');
  assert.equal(result[0].text, 'Trường B, cách khoảng 700 m.');
  const described = describeScriptScenes([...scenes, { name: 'poi' }, { name: 'road' }]);
  assert.deepEqual(Array.from(described, ({ sceneKey }) => sceneKey), ['poi:1', 'poi:2', 'road:0']);
  assert.equal(scenes[0].sceneKey, 'poi:1');
  for (const sceneKey of ['', 'road:1', 'poi:-1', 'poi:01', 'poi:1.5', 'poi:9007199254740992', null]) {
    assert.throws(() => describeScriptScenes([{ name: 'poi', sceneKey }]), /Khóa cảnh/);
  }
  assert.throws(() => describeScriptScenes([...scenes, ...scenes]), /Khóa cảnh bị trùng/);
});

test('Mẫu báo lỗi dữ liệu đầu vào và giới hạn độ dài thay vì âm thầm cắt lời đọc', async () => {
  const { generateSceneScript } = await sceneHarness();
  for (const scenes of [undefined, {}, [null], [{ name: '' }], [{ name: 'poi:0' }],
    [{ name: 'poi', dur: 0 }], [{ name: 'poi', dur: NaN }], new Array(1),
    Array.from({ length: 81 }, () => ({ name: 'intro' }))]) {
    assert.throws(() => generateSceneScript({ scenes }), /cảnh/);
  }
  const scenes = [{ name: 'intro' }];
  for (const input of [{ info: null }, { pois: null }, { roads: {} }, { tone: 'unknown' },
    { speedKmh: 0 }, { scanRadius: -1 }, { info: { title: {} } }]) {
    assert.throws(() => generateSceneScript({ scenes, ...input }));
  }
  assert.throws(() => generateSceneScript({ scenes, info: { title: 'x'.repeat(600) } }), /quá dài/);
  assert.throws(() => generateSceneScript({ scenes: Array.from({ length: 80 }, () => ({ name: 'intro' })),
    info: { title: 'x'.repeat(400) } }), /quá dài/);
});
