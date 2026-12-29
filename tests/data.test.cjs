const assert = require('node:assert/strict');
const { readFile } = require('node:fs/promises');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');

const categoriesURL = `data:text/javascript;base64,${readFileSync(path.join(__dirname, '..', 'js', 'categories.js')).toString('base64')}`;

async function moduleDataUrl(file) {
  let source = await readFile(file, 'utf8');
  source = source.replace("from './categories.js'", () => `from '${categoriesURL}'`);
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
  const near = point(106.70025, 10.9);
  const nearer = point(106.70005, 10.9);
  const far = point(106.703, 10.9);
  const pois = mergePois([
    { id: 'tile/one', name: 'Trường A', cat: 'school', lngLat: near, dist: 30 },
    { id: 'photon/way/2', name: 'Trường A', cat: 'school', lngLat: nearer, dist: 6 },
    { id: 'tile/two', name: 'Trường A', cat: 'school', lngLat: far, dist: 320 },
    { id: 'tile/clinic', name: 'Trường A', cat: 'clinic', lngLat: nearer, dist: 6 },
  ]);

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

test('Tên khu vực lấy phường/xã và tỉnh/thành, bỏ khu phố không phải đơn vị hành chính', async () => {
  const { placeNameFromAddress } = await dataP;
  assert.equal(placeNameFromAddress({ road: 'Đường DA8', quarter: 'Hoà Lân 2', suburb: 'Phường Thuận Giao', city: 'Thành phố Hồ Chí Minh' }), 'Phường Thuận Giao, TP. Hồ Chí Minh');
  assert.equal(placeNameFromAddress({ village: 'Xã Phước Thái', state: 'Tỉnh Đồng Nai' }), 'Xã Phước Thái, Đồng Nai');
  assert.equal(placeNameFromAddress({ quarter: 'Hoà Lân 2', city: 'Thành phố Hồ Chí Minh' }), 'TP. Hồ Chí Minh');
  assert.equal(placeNameFromAddress(undefined), '');
});
