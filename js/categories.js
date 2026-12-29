// Danh mục tiện ích: một bảng duy nhất cho nhãn, biểu tượng, màu, thẻ OpenStreetMap và cách gợi ý.
// osm:    thẻ gốc "khoá:giá trị" · weight: mức người mua nhà quan tâm (1–10)
// expect: từ thường có trong tên loại này; tên thiếu hết các từ đó dễ là dữ liệu gắn nhầm, cần xem lại
// Màu theo nhóm nhu cầu để đọc nhanh: học tập xanh dương, sức khoẻ đỏ ruby, mua sắm đồng, cây xanh ngọc, công vụ thép.
export const CATS = {
  kinder:     { label: 'Mầm non',               icon: '🧸', color: '#3f8cf0', weight: 7.5, osm: ['amenity:kindergarten'], expect: /mầm non|mẫu giáo|nhà trẻ|trường|kinder|montessori|school/ },
  school:     { label: 'Trường học',            icon: '🏫', color: '#3f8cf0', weight: 10, osm: ['amenity:school'], expect: /trường|tiểu học|trung học|thcs|thpt|school|academy/ },
  university: { label: 'Đại học - Cao đẳng',    icon: '🎓', color: '#5b74f2', weight: 7, osm: ['amenity:university', 'amenity:college'], expect: /đại học|cao đẳng|trung cấp|học viện|trường|university|college/ },
  hospital:   { label: 'Bệnh viện',             icon: '🏥', color: '#e5405a', weight: 9.5, osm: ['amenity:hospital'], expect: /bệnh viện|y tế|đa khoa|hospital|^bv /, junk: /thú y|thú cưng/ },
  clinic:     { label: 'Phòng khám',            icon: '🩺', color: '#e5405a', weight: 5, osm: ['amenity:clinic', 'amenity:doctors'], expect: /phòng khám|y tế|đa khoa|nha khoa|bác sĩ|clinic|medical/, junk: /thú y|thú cưng/ },
  market:     { label: 'Chợ',                   icon: '🧺', color: '#ef8a3c', weight: 9, osm: ['amenity:marketplace'], expect: /chợ|market/ },
  supermarket:{ label: 'Siêu thị',              icon: '🛒', color: '#ef8a3c', weight: 8.5, osm: ['shop:supermarket'], expect: /siêu thị|mart|co\.?op|aeon|big ?c|go!|lotte|mua sắm|b[aá]ch h[oó][aá]|satra|market/, junk: /giặt|sấy|trà sữa|cà phê|coffee|karaoke|salon|tạp hoá|tạp hóa/ },
  mall:       { label: 'Trung tâm thương mại',  icon: '🛍️', color: '#d9599b', weight: 8, osm: ['shop:mall', 'shop:department_store'], expect: /trung tâm|thương mại|vincom|aeon|mall|plaza|cent(er|re)|lotte|gigamall|takashimaya|go!|big ?c/, junk: /giặt|sấy|trà sữa|cà phê|coffee|karaoke|salon|tạp hoá|tạp hóa/ },
  bank:       { label: 'Ngân hàng',             icon: '🏦', color: '#7f9cc4', weight: 4, osm: ['amenity:bank'] },
  park:       { label: 'Công viên',             icon: '🌳', color: '#2bb585', weight: 7.5, osm: ['leisure:park'], expect: /công viên|hoa viên|quảng trường|khu du lịch|vườn|park/ },
  admin:      { label: 'Hành chính - UBND',     icon: '🏛️', color: '#7f9cc4', weight: 6, osm: ['amenity:townhall', 'office:government', 'amenity:courthouse'], expect: /uỷ ban|ủy ban|ubnd|hành chính|phường|^xã |^sở |chi cục|^cục |to[àa] án|tòa án/ },
  transport:  { label: 'Bến xe - Ga - Sân bay', icon: '🚉', color: '#22aecb', weight: 6.5, osm: ['amenity:bus_station', 'railway:station', 'aeroway:aerodrome'] },
  worship:    { label: 'Chùa - Nhà thờ',        icon: '🛕', color: '#d9a83a', weight: 3.5, osm: ['amenity:place_of_worship'] },
  fuel:       { label: 'Cây xăng',              icon: '⛽', color: '#8fa1b8', weight: 3, osm: ['amenity:fuel'] },
  industrial: { label: 'Khu công nghiệp',       icon: '🏭', color: '#8fa1b8', weight: 8, osm: ['landuse:industrial'] },
  pharmacy:   { label: 'Nhà thuốc',             icon: '💊', color: '#e5405a', weight: 4.5, osm: ['amenity:pharmacy', 'shop:chemist'] },
  sports:     { label: 'Thể thao - Gym',        icon: '🏟️', color: '#2bb585', weight: 4.5, osm: ['leisure:sports_centre', 'leisure:fitness_centre', 'leisure:stadium', 'leisure:swimming_pool'] },
  entertain:  { label: 'Rạp phim - Giải trí',   icon: '🎬', color: '#a472ee', weight: 4.5, osm: ['amenity:cinema', 'amenity:theatre', 'leisure:water_park'] },
  police:     { label: 'Công an',               icon: '🚓', color: '#5b74f2', weight: 3, osm: ['amenity:police'] },
  post:       { label: 'Bưu điện',              icon: '📮', color: '#7f9cc4', weight: 3, osm: ['amenity:post_office'] },
  convenience:{ label: 'Cửa hàng tiện lợi',     icon: '🏪', color: '#ef8a3c', weight: 3.5, osm: ['shop:convenience'], expect: /mart|circle|gs ?25|ministop|eleven|family|b[aá]ch h[oó][aá]|tiện lợi|tạp h[oó][aá]|cửa hàng|store/ },
  food:       { label: 'Cà phê - Nhà hàng',     icon: '☕', color: '#c98a55', weight: 1.5, osm: ['amenity:cafe', 'amenity:restaurant'] },
  hotel:      { label: 'Khách sạn',             icon: '🏨', color: '#a472ee', weight: 1.5, osm: ['tourism:hotel'] },
  custom:     { label: 'Điểm khác',             icon: '📍', color: '#e9b13c', weight: 10, osm: [] },
};

// "amenity:school" → 'school'. Ô bản đồ chỉ ghi giá trị ('school') nên có thêm bảng theo giá trị;
// ga tàu, sân bay, đất công nghiệp dùng giá trị quá chung chung nên không tra theo cách đó.
const byTag = {}, byValue = {};
for (const [cat, { osm }] of Object.entries(CATS)) for (const tag of osm) {
  const [key, value] = tag.split(':');
  byTag[tag] = cat;
  if (!['railway', 'aeroway', 'landuse'].includes(key)) byValue[value] = cat;
}
export const catOfTag = (key, value) => byTag[`${key}:${value}`] || null;
export const catOfValue = (value) => byValue[value] || null;

const plainName = (name) => String(name || '').normalize('NFC').toLowerCase().replace(/\s+/g, ' ').trim();

// Sửa các nhãn OSM hay bị gắn nhầm ở Việt Nam. Trả về null để bỏ điểm.
export function fixCategory(cat, name) {
  const n = plainName(name);
  if (!cat || !n || CATS[cat]?.junk?.test(n)) return null;
  if ((cat === 'mall' || cat === 'supermarket') && /^chợ(\s|$)/.test(n)) return 'market';
  if (cat === 'supermarket' && /\bmall\b|aeon ma[li]l|vincom|trung tâm thương mại|\btttm\b/.test(n)) return 'mall';
  if ((cat === 'school' || cat === 'kinder') && /nhà sách|cửa hàng|văn phòng phẩm|book ?store|\bshop\b/.test(n)) return null;
  if (cat === 'school' && /mầm non|mẫu giáo|nhà trẻ/.test(n)) return 'kinder';
  if (cat === 'transport' && !/bến xe|nhà ga|^ga\b|sân bay|metro|station|terminal|cảng/.test(n)) return null;
  if (cat !== 'industrial' && /^(kcn|ccn|khu công nghiệp|cụm công nghiệp)(\s|$)/.test(n)) return null; // VD "KCN VSIP" gắn nhầm là TTTM
  if (cat === 'industrial' && !/khu công nghiệp|cụm công nghiệp|\bkcn\b|\bccn\b|industrial (park|zone|estate)/.test(n)) return null;
  return cat;
}

// Tên không cho biết đây là gì ("Cẩm Tiên" ghi là trung tâm thương mại): cần người dùng xác minh.
export function unclearName(poi) {
  if (poi.custom || poi.renamed) return false;
  const expect = CATS[poi.cat]?.expect;
  return !!expect && !expect.test(plainName(poi.name));
}
