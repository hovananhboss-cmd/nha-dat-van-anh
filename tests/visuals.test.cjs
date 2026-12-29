const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const read = (name) => fs.readFileSync(path.join(__dirname, '..', 'js', name), 'utf8');
const load = (source) => import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
const icons = load(read('icons.js'));
const imagery = load(read('imagery.js'));

test('Mọi biểu tượng trong danh mục tiện ích và điểm mốc đều có nét vẽ riêng', async () => {
  const { glyphName, iconSvg } = await icons;
  const used = new Set([...`${read('categories.js')}\n${read('regional.js')}`.matchAll(/icon: '([^']+)'/g)].map((m) => m[1]));
  assert.ok(used.size > 10);
  const fallback = glyphName('không-có-biểu-tượng-này');
  for (const icon of used) {
    if (icon !== '📍') assert.notEqual(glyphName(icon), fallback, `Thiếu nét vẽ cho ${icon}`);
    assert.match(iconSvg(icon), /^<svg class="glyph"[\s\S]+<\/svg>$/);
  }
});

test('Đếm mây: chỉ tính điểm rất sáng, gần như không màu', async () => {
  const { cloudShare } = await imagery;
  assert.equal(cloudShare([255, 255, 255, 255, 240, 235, 230, 255]), 1);
  assert.equal(cloudShare([40, 90, 50, 255, 250, 120, 90, 255]), 0);
  assert.equal(cloudShare([]), 0);
});

test('Chọn bộ ảnh theo từng mức: dừng ngay khi Clarity không còn sạch hơn', async () => {
  const { chooseLevels, imagerySources, imageryLayers } = await imagery;
  assert.deepEqual(chooseLevels({ 14: 0.1, 15: 0.08, 16: 0.01, 17: 0.01 }, { 14: 0.02, 15: 0.02, 16: 0.2, 17: 0 }), { wide: 'clarity', wideTop: 15 });
  assert.deepEqual(chooseLevels({ 14: 0.02, 15: 0.3 }, { 14: 0.02, 15: 0 }), { wide: 'latest', wideTop: 14 });
  assert.deepEqual(chooseLevels({}, {}), { wide: 'latest', wideTop: 14 }, 'Lỗi mạng dùng ảnh mặc định');
  for (const choice of [undefined, { wide: 'clarity', wideTop: 15, maxzoom: 19 }]) {
    const sources = imagerySources(choice), layers = imageryLayers(choice);
    assert.deepEqual(new Set(layers.map((l) => l.source)), new Set(Object.keys(sources)));
    assert.equal(layers.at(-1).id, 'sat', 'Ảnh gần nằm trên cùng');
  }
  const sources = imagerySources({ wide: 'clarity', wideTop: 15, maxzoom: 19 });
  assert.equal(sources.sat.minzoom, 16, 'Khung nghiêng không kéo lại mức ảnh có mây');
  assert.equal(sources['sat-wide'].maxzoom, 15);
});

test('Cân âm lượng: bài nhỏ được đưa lên khoảng -16, đỉnh không vượt 1, im lặng giữ nguyên', async () => {
  const source = read('exporter.js').replace(/^import .*$/gm, '');
  const { levelAudio } = await load(source);
  const make = (fn) => { const data = [0, 1].map(() => Float32Array.from({ length: 48000 }, (_, i) => fn(i))); return { sampleRate: 48000, length: 48000, numberOfChannels: 2, data, getChannelData: (i) => data[i] }; };
  const level = (b) => 10 * Math.log10(b.data.reduce((s, d) => s + d.reduce((x, v) => x + v * v, 0) / d.length, 0));
  const quiet = levelAudio(make((i) => 0.04 * Math.sin(i / 12)));
  assert.ok(Math.abs(level(quiet) + 16) < 0.5, String(level(quiet)));
  const spiky = levelAudio(make((i) => (i % 4800 === 0 ? 1 : 0.02 * Math.sin(i / 9))));
  assert.ok(spiky.data.every((d) => d.every((v) => Math.abs(v) < 1)));
  const silent = levelAudio(make(() => 0));
  assert.ok(silent.data[0].every((v) => v === 0));
});

test('Vá mây: che mây và bóng mây, giữ mái tôn trắng và nhà mới xây', async () => {
  const { patchMask, softenMask, imagerySources } = await imagery;
  const px = (...rgb) => [...rgb, 255];
  const latest = [...px(240, 242, 245), ...px(20, 25, 30), ...px(235, 236, 238), ...px(180, 60, 50), ...px(90, 95, 80)];
  const clarity = [...px(110, 115, 100), ...px(110, 115, 100), ...px(225, 228, 230), ...px(90, 110, 80), ...px(100, 105, 95)];
  assert.deepEqual([...patchMask(latest, clarity)], [255, 255, 0, 0, 0]);
  const n = 8, mask = new Uint8ClampedArray(n * n); mask[3 * n + 3] = 255;
  const soft = softenMask(mask, n);
  assert.equal(soft[3 * n + 3], 255);
  assert.ok(soft[3 * n + 5] > 0 && soft[3 * n + 5] < 255, 'Mép miếng vá mềm');
  assert.equal(soft[7 * n + 7], 0);
  assert.match(imagerySources({ wide: 'clarity', wideTop: 15, maxzoom: 19 }).sat.tiles[0], /^va-khong-may:\/\/15\//);
  assert.match(imagerySources({ wide: 'latest', maxzoom: 19 }).sat.tiles[0], /^https:/, 'Khu không mây tải ảnh thẳng, không xử lý thêm');
});
