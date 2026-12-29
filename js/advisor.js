// Trợ lý: chọn sẵn tiện ích đáng đưa vào video và rà lỗi trước khi xuất. Chỉ tính toán, không gọi mạng.
import { CATS, unclearName } from './categories.js';
import { fmtDist, haversine, tripMinutes } from './geo.js';

const minutesTo = (poi) => tripMinutes(poi.trip || poi.route || { distance: poi.dist * 1.3 });

// Điểm đáng chọn: loại người mua quan tâm, đi nhanh tới nơi, tên rõ ràng.
function worth(poi) {
  return CATS[poi.cat].weight - minutesTo(poi) * 0.3 - (unclearName(poi) ? 6 : 0);
}

// Những điểm gần nhất của từng loại, đủ để hỏi thời gian đi thật trong một yêu cầu.
export function shortlist(pois, perCat = 3, limit = 45) {
  const count = {};
  return pois.filter((p) => !unclearName(p)).sort((a, b) => a.dist - b.dist)
    .filter((p) => (count[p.cat] = (count[p.cat] || 0) + 1) <= perCat)
    .sort((a, b) => CATS[b.cat].weight - CATS[a.cat].weight).slice(0, limit);
}

export function pickPois(pois, limit = 8) {
  const best = {};
  for (const p of pois) if (!best[p.cat] || worth(p) > worth(best[p.cat])) best[p.cat] = p;
  return Object.values(best).filter((p) => worth(p) >= 2).sort((a, b) => worth(b) - worth(a)).slice(0, limit).map((p) => p.id);
}

const metres = (text) => { const m = String(text || '').match(/\d+(?:[.,]\d+)?/); return m ? parseFloat(m[0].replace(',', '.')) : 0; };

// Các điểm nên xem lại trước khi xuất. step: bước cần mở để sửa.
export function reviewProject({ center, plot = [], plotCenter, area = 0, areaText = '', pois = [], roads = [], clean = true, phone = '', duration = 0 }) {
  const out = [], warn = (step, text) => out.push({ step, text });
  if (!center) return out;
  if (plot.length < 3) warn(1, 'Chưa có ranh lô đất nên video không hiện diện tích và kích thước cạnh.');
  else {
    const away = haversine(center, plotCenter);
    if (away > 150) warn(1, `Ranh đất cách ghim vị trí ${fmtDist(away)}. Hãy kiểm tra lại ghim hoặc kinh tuyến trục.`);
    const typed = metres(areaText);
    if (typed && area && Math.abs(typed - area) / area > 0.03) warn(3, `Diện tích đã nhập (${areaText.trim()}) khác diện tích đo theo ranh (${Math.round(area * 10) / 10} m²).`.replace(/(\d)\.(\d)/g, '$1,$2'));
  }
  if (!pois.length) warn(2, 'Chưa chọn tiện ích nào.');
  const unclear = pois.filter(unclearName);
  if (unclear.length) warn(2, `Nên xác minh: ${unclear.map((p) => `“${p.name}” (${CATS[p.cat].label.toLowerCase()})`).join(', ')}. Dữ liệu bản đồ có thể ghi nhầm loại hoặc đã cũ.`);
  const seen = new Set();
  for (const p of pois) { const key = p.name.toLowerCase(); if (seen.has(key)) warn(2, `“${p.name}” đang được chọn hai lần.`); seen.add(key); }
  const guessed = [...pois.map((p) => [p.name, p.route]), ...roads.map((r) => [r.name, r.connector])].filter(([, r]) => r && !r.road).map(([name]) => name);
  if (guessed.length) warn(2, `Chưa lấy được đường đi thật tới ${guessed.join(', ')}; video đang ghi số ước tính có dấu ~. Bấm “Dựng lại” để thử lấy lại.`);
  for (const p of pois) {
    const mins = p.route ? tripMinutes(p.route) : 0;
    if (mins > 25) warn(2, `${p.name} mất khoảng ${mins} phút, hơi xa để gọi là tiện ích xung quanh.`);
    else if (p.route?.road && p.dist > 250 && p.route.distance > p.dist * 3.5) warn(2, `Đường tới ${p.name} vòng ${fmtDist(p.route.distance)} dù chỉ cách ${fmtDist(p.dist)}. Kiểm tra lại ghim có nằm đúng bên đường, bên kênh không.`);
  }
  if (!clean && !phone.trim()) warn(3, 'Video có thẻ liên hệ nhưng chưa nhập số điện thoại.');
  if (duration > 120) warn(2, `Video dài ${Math.floor(duration / 60)} phút ${Math.round(duration % 60)} giây. Muốn gọn hơn, hãy bớt tiện ích hoặc chọn tốc độ Nhanh.`);
  return out;
}
