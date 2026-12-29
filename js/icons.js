// Bộ biểu tượng nét tự vẽ (khung 24×24) dùng chung cho video (canvas) và giao diện (SVG).
// Cú pháp: M L H V C Q Z tuyệt đối như SVG, thêm "O cx cy r" cho hình tròn.
const GLYPHS = {
  home: 'M3 11L12 4L21 11 M5.5 9.5V20H18.5V9.5 M10 20V14H14V20',
  pin: 'M12 21C7 15.5 5 12.5 5 9.5C5 5.5 8 3 12 3C16 3 19 5.5 19 9.5C19 12.5 17 15.5 12 21Z O12 9.5 2.4',
  kinder: 'M4 13H11V20H4Z M13 13H20V20H13Z M8.5 4H15.5V11H8.5Z',
  school: 'M4 20V11L12 7L20 11V20Z M12 7V3H16V5.5H12 M10 20V15H14V20 M7 14V16 M17 14V16',
  university: 'M2 9L12 4.5L22 9L12 13.5Z M6 11V16C8 18.5 16 18.5 18 16V11 M22 9V15',
  hospital: 'M4 20V5H20V20Z M12 7.5V13.5 M9 10.5H15 M10 20V16.5H14V20',
  clinic: 'M6 4V9C6 15 14 15 14 9V4 M10 13.5V16C10 21 18 21 18 16V14 O18 12 2',
  market: 'M3 10H21L19 20H5Z M8 10L11 4 M16 10L13 4 M9 13.5V17 M12 13.5V17 M15 13.5V17',
  supermarket: 'M3 4H5.5L8 15H18L20.5 7.5H6.3 O9 19 1.5 O17 19 1.5',
  mall: 'M5 8H19L20 20H4Z M8.5 11V7C8.5 3 15.5 3 15.5 7V11',
  bank: 'M3 9L12 4L21 9Z M6 9V17 M10 9V17 M14 9V17 M18 9V17 M3 20H21',
  park: 'M12 21V12 M12 3C7 3 5 7 6.5 9.5C3.5 11 5 16 9 16H15C19 16 20.5 11 17.5 9.5C19 7 17 3 12 3Z',
  admin: 'M3 20H21 M5.5 20V11H18.5V20 M12 11V3L17 5L12 7 M9.5 14V17 M14.5 14V17',
  transport: 'M5 4H19V17H5Z M5 11H19 M8 17V20 M16 17V20 M8 14H8.6 M15.4 14H16',
  worship: 'M12 3V5 M6 9C9 9 11 7 12 5C13 7 15 9 18 9 M8 9V13 M16 9V13 M4 14.5C7 14.5 8 13 8 13H16C16 13 17 14.5 20 14.5 M7 14.5V20H17V14.5 M12 20V17',
  fuel: 'M5 20V5H14V20 M3.5 20H15.5 M5 10H14 M14 12H16.5V17C16.5 19 20 19 20 17V9L17 6',
  industrial: 'M3 20V11L8 14V11L13 14V11L17 13.5V5H21V20Z',
  pharmacy: 'M6 14L14 6C18 2 22 6 18 10L10 18C6 22 2 18 6 14Z M10 10L14 14',
  sports: 'M4 9V15 M7 7V17 M17 7V17 M20 9V15 M7 12H17',
  entertain: 'M4 5H20V19H4Z M8 5V19 M16 5V19 M4 12H8 M16 12H20',
  police: 'M12 3L20 6V12C20 17 16 20 12 21C8 20 4 17 4 12V6Z M9 12L11.3 14.3L15.5 9.5',
  post: 'M3 6H21V18H3Z M3 7L12 13.5L21 7',
  convenience: 'M4 10V20H20V10 M3 10L5 4H19L21 10Z M10 20V14H14V20',
  food: 'M5 9H17V15C17 20 5 20 5 15Z M17 10.5H19.5C22 10.5 22 15 17 15 M9 3V6 M13 3V6',
  hotel: 'M3 5V19 M3 15H21V19 M21 15V12C21 10 19 9 17 9H10V15 O6.5 11.5 1.7',
  road: 'M8 4L4 20 M16 4L20 20 M12 5V8 M12 11V14 M12 17V20',
  city: 'M3 20V9H9V20 M9 20V4H16V20 M16 11H21V20 M2 20H22 M12 8H13 M12 12H13 M12 16H13',
  plane: 'M12 3C13 3 13.5 4.5 13.5 6V10L21 14V16L13.5 14V18L16 20V21L12 20L8 21V20L10.5 18V14L3 16V14L10.5 10V6C10.5 4.5 11 3 12 3Z',
  train: 'M6 4H18V16H6Z M6 10H18 M9 13H9.6 M14.4 13H15 M8 16L6 20 M16 16L18 20',
  anchor: 'O12 5 2 M12 7V20 M5 13C5 18 8 20 12 20C16 20 19 18 19 13 M8 11H16',
  traffic: 'M8 3H16V18H8Z O12 6.7 1.3 O12 10.5 1.3 O12 14.3 1.3 M12 18V21',
  cone: 'M4 20H20 M6.5 20L11 4H13L17.5 20 M9.2 11H14.8 M8 15.5H16',
};

// Dữ liệu cũ (kể cả dự án đã lưu) ghi biểu tượng bằng emoji: quy về nét vẽ tương ứng.
const FROM_EMOJI = {
  '🧸': 'kinder', '🏫': 'school', '🎓': 'university', '🏥': 'hospital', '🩺': 'clinic', '🧺': 'market', '🛒': 'supermarket',
  '🛍️': 'mall', '🏦': 'bank', '🌳': 'park', '🏛️': 'admin', '🚉': 'transport', '🛕': 'worship', '⛽': 'fuel', '🏭': 'industrial',
  '💊': 'pharmacy', '🏟️': 'sports', '🎬': 'entertain', '🚓': 'police', '📮': 'post', '🏪': 'convenience', '☕': 'food', '🏨': 'hotel',
  '📍': 'pin', '🏠': 'home', '🏙️': 'city', '🏢': 'city', '✈️': 'plane', '⚓': 'anchor', '🚆': 'train', '🚌': 'transport',
  '🚦': 'traffic', '🚧': 'cone', '🛣️': 'road',
};

export function glyphName(icon) {
  if (Object.hasOwn(GLYPHS, icon)) return icon;
  return Object.hasOwn(FROM_EMOJI, icon) ? FROM_EMOJI[icon] : 'pin';
}

function commands(name) {
  return [...GLYPHS[name].matchAll(/([MLHVCQZO])([^MLHVCQZO]*)/g)]
    .map(([, op, rest]) => [op, ...(rest.match(/-?[\d.]+/g) || []).map(Number)]);
}
const PARSED = Object.fromEntries(Object.keys(GLYPHS).map((name) => [name, commands(name)]));

// Vẽ biểu tượng canh giữa (cx, cy); màu nét lấy từ strokeStyle hiện tại nếu không truyền paint.
export function drawIcon(ctx, icon, cx, cy, size, paint = null, weight = 2) {
  const k = size / 24, X = (v) => cx + (v - 12) * k, Y = (v) => cy + (v - 12) * k;
  ctx.save();
  if (paint) ctx.strokeStyle = paint;
  ctx.lineWidth = weight * k;
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  ctx.beginPath();
  let x = 0, y = 0;
  for (const [op, ...n] of PARSED[glyphName(icon)]) {
    if (op === 'M') { [x, y] = n; ctx.moveTo(X(x), Y(y)); }
    else if (op === 'L') { [x, y] = n; ctx.lineTo(X(x), Y(y)); }
    else if (op === 'H') { [x] = n; ctx.lineTo(X(x), Y(y)); }
    else if (op === 'V') { [y] = n; ctx.lineTo(X(x), Y(y)); }
    else if (op === 'C') { ctx.bezierCurveTo(X(n[0]), Y(n[1]), X(n[2]), Y(n[3]), X(n[4]), Y(n[5])); [x, y] = n.slice(4); }
    else if (op === 'Q') { ctx.quadraticCurveTo(X(n[0]), Y(n[1]), X(n[2]), Y(n[3])); [x, y] = n.slice(2); }
    else if (op === 'Z') ctx.closePath();
    else { ctx.moveTo(X(n[0] + n[2]), Y(n[1])); ctx.arc(X(n[0]), Y(n[1]), n[2] * k, 0, Math.PI * 2); }
  }
  ctx.stroke();
  ctx.restore();
}

// Cùng nét vẽ cho giao diện. Nội dung chỉ lấy từ bảng ở trên nên chèn thẳng vào trang an toàn.
export function iconSvg(icon) {
  const d = PARSED[glyphName(icon)].map(([op, ...n]) => (op === 'O'
    ? `M${n[0] - n[2]} ${n[1]}a${n[2]} ${n[2]} 0 1 0 ${2 * n[2]} 0a${n[2]} ${n[2]} 0 1 0 ${-2 * n[2]} 0`
    : op + n.join(' '))).join('');
  return `<svg class="glyph" viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;
}
