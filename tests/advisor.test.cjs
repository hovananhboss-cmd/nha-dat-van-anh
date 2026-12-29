const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');

const read = (name) => fs.readFileSync(path.join(__dirname, '..', 'js', name), 'utf8');
const url = (source) => `data:text/javascript;base64,${Buffer.from(source).toString('base64')}`;
const geoURL = url(read('geo.js')), catsURL = url(read('categories.js'));
const geoP = import(geoURL), catsP = import(catsURL);
const advisorP = import(url(read('advisor.js').replace("'./geo.js'", JSON.stringify(geoURL)).replace("'./categories.js'", JSON.stringify(catsURL))));

const poi = (id, cat, name, dist, minutes) => ({ id, cat, name, dist, lngLat: [106, 10], ...(minutes ? { trip: { distance: dist * 1.3, duration: minutes * 60 } } : {}) });

test('Số phút: theo thời gian thật của tuyến, hoặc theo tốc độ tự đặt; đi lâu thì làm tròn 5 phút', async () => {
  const { tripMinutes } = await geoP;
  const route = { distance: 3480, duration: 770 };
  assert.equal(tripMinutes(route), 13);
  assert.equal(tripMinutes(route, 30), 7);
  assert.equal(tripMinutes({ distance: 1000, duration: null }), 3, 'Thiếu thời gian thì ước 20 km/h');
  assert.equal(tripMinutes({ distance: 20, duration: 4 }), 1);
  assert.equal(tripMinutes({ distance: 27100, duration: 66.4 * 60 }), 65);
});

test('Lọc nhãn bản đồ gắn nhầm và nhận ra tên chưa rõ', async () => {
  const { fixCategory, unclearName, catOfTag, catOfValue } = await catsP;
  for (const [cat, name] of [['supermarket', 'GIẶT SẤY TỰ ĐỘNG D11'], ['mall', 'Trà sữa mid'], ['clinic', 'bác sĩ thú y'], ['bank', '  '], [null, 'A']]) assert.equal(fixCategory(cat, name), null, name);
  assert.equal(fixCategory('supermarket', 'AEON Mall Bình Dương Canary'), 'mall');
  assert.equal(fixCategory('mall', 'Chợ Bến Thành'), 'market');
  assert.equal(fixCategory('school', 'Trường Mầm non Hoa Mai'.normalize('NFD')), 'kinder', 'Tên gõ kiểu tổ hợp vẫn nhận');
  assert.equal(unclearName({ cat: 'mall', name: 'Cẩm Tiên' }), true);
  assert.equal(unclearName({ cat: 'mall', name: 'Cẩm Tiên', renamed: true }), false);
  assert.equal(unclearName({ cat: 'bank', name: 'Vietcombank' }), false);
  assert.equal(catOfTag('landuse', 'industrial'), 'industrial');
  assert.equal(catOfValue('industrial'), null, 'Giá trị quá chung thì không đoán');
});

test('Gợi ý theo thời gian đi thật và tên rõ, không theo đường chim bay', async () => {
  const { pickPois, shortlist } = await advisorP;
  const pois = [
    poi('truong-gan-ma-vong', 'school', 'Trường A', 900, 14), poi('truong-xa-ma-nhanh', 'school', 'Trường B', 1100, 5),
    poi('cam-tien', 'mall', 'Cẩm Tiên', 300, 2), poi('benh-vien', 'hospital', 'Bệnh viện C', 1900, 9),
    poi('khach-san', 'hotel', 'Khách sạn D', 800, 4), poi('cho-qua-xa', 'market', 'Chợ E', 7900, 40),
  ];
  assert.deepEqual(pickPois(pois), ['truong-xa-ma-nhanh', 'benh-vien']);
  assert.deepEqual(pickPois(pois, 1), ['truong-xa-ma-nhanh']);
  assert.deepEqual(pickPois([poi('a', 'school', 'Trường A', 500)]), ['a'], 'Chưa có thời gian thật vẫn gợi ý được');
  assert.ok(!shortlist(pois).some((p) => p.id === 'cam-tien'));
  const many = Array.from({ length: 9 }, (_, i) => poi('s' + i, 'school', 'Trường ' + i, 900 - i * 100));
  assert.deepEqual(shortlist(many).map((p) => p.id), ['s8', 's7', 's6'], 'Chỉ hỏi vài điểm gần nhất mỗi loại');
});

test('Kiểm tra trước khi xuất: báo đúng chỗ cần sửa, dự án ổn thì im lặng', async () => {
  const { reviewProject } = await advisorP;
  const road = (distance, minutes) => ({ road: true, distance, duration: minutes * 60 });
  const good = {
    center: [106, 10], plotCenter: [106, 10], plot: [[106, 10], [106.0001, 10], [106.0001, 10.0001]], area: 130, areaText: '130 m²',
    pois: [{ ...poi('a', 'school', 'Trường A', 900), route: road(1200, 4) }], roads: [{ name: 'QL 13', connector: road(300, 1) }], duration: 74,
  };
  assert.deepEqual(reviewProject(good), []);
  assert.deepEqual(reviewProject({}), [], 'Chưa có vị trí thì chưa rà');
  const texts = (change) => reviewProject({ ...good, ...change }).map((x) => `${x.step} ${x.text}`).join('\n');
  assert.match(texts({ plot: [] }), /^1 Chưa có ranh/);
  assert.match(texts({ plotCenter: [106.01, 10] }), /^1 Ranh đất cách ghim/);
  assert.match(texts({ areaText: '150 m2' }), /^3 Diện tích đã nhập \(150 m2\).*130 m²/);
  assert.equal(texts({ areaText: '129,5 m²' }), '');
  assert.match(texts({ pois: [] }), /^2 Chưa chọn tiện ích/);
  assert.match(texts({ pois: [poi('b', 'mall', 'Cẩm Tiên', 300)] }), /xác minh: “Cẩm Tiên” \(trung tâm thương mại\)/);
  assert.match(texts({ pois: [{ ...poi('c', 'market', 'Chợ C', 300), route: { ...road(390, 1), road: false } }] }), /ước tính/);
  assert.match(texts({ pois: [{ ...poi('d', 'market', 'Chợ D', 600), route: road(2600, 9) }] }), /vòng 2,6 km/);
  assert.match(texts({ pois: [{ ...poi('e', 'market', 'Chợ E', 9000), route: road(11000, 40) }] }), /40 phút/);
  assert.match(texts({ clean: false }), /số điện thoại/); assert.equal(texts({ clean: false, phone: '0900' }), '');
  assert.match(texts({ duration: 135 }), /2 phút 15 giây/);
});
