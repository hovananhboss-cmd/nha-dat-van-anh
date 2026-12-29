// Bảy bộ nhận diện đồ hoạ cho video. Cùng một bố cục, khác nhau ở phông chữ, chất liệu khung và màu.
// Phông tải từ Google Fonts (đủ dấu tiếng Việt), luôn có phông hệ thống dự phòng.
const BODY = '"Be Vietnam Pro", "Segoe UI", Roboto, Arial, sans-serif';

export const VIDEO_LOOKS = {
  signature: {
    label: 'Ánh kim', description: 'Kim loại vàng, xanh, đỏ ruby trên kính đêm. Hợp nền vệ tinh.', theme: '#e9b13c',
    bodyFont: BODY, titleFont: `"Saira Condensed", ${BODY}`, numberFont: `"Saira Condensed", ${BODY}`,
    titleWeight: 800, bodyWeight: 600, panel: 'rgba(10,15,28,.9)', panelTop: 'rgba(30,40,64,.88)',
    ink: '#ffffff', muted: '#b9c4d8', radius: 22, motif: 'glow', layout: 'classic', material: 'metal', titleScale: 1.12,
  },
  aurora: {
    label: 'Cực quang', description: 'Kính xanh sâu, chữ tròn hiện đại và dải sáng uốn cong.', theme: '#5fe0d0',
    bodyFont: `"Lexend", ${BODY}`, titleFont: `"Lexend", ${BODY}`, numberFont: `"Lexend", ${BODY}`,
    titleWeight: 700, bodyWeight: 500, panel: 'rgba(8,26,44,.9)', panelTop: 'rgba(24,62,84,.86)',
    ink: '#f0fdff', muted: '#a9d3dd', radius: 34, motif: 'ribbon', layout: 'tiles', material: 'metal', titleScale: 0.92,
  },
  editorial: {
    label: 'Tạp chí', description: 'Tiêu đề có chân, nền giấy ngà và đường kẻ mảnh như trang in.', theme: '#af5738',
    bodyFont: BODY, titleFont: `"Fraunces", Georgia, ${BODY}`, numberFont: `"Fraunces", Georgia, ${BODY}`,
    titleWeight: 600, bodyWeight: 500, panel: 'rgba(250,244,232,.97)', panelTop: 'rgba(255,251,243,.98)',
    ink: '#28251f', muted: '#736659', radius: 0, motif: 'rules', layout: 'ledger', material: 'paper', titleScale: 1,
  },
  minimal: {
    label: 'Tinh giản', description: 'Thẻ trắng, chữ gọn, một vạch nhấn. Nhẹ và dễ đọc nhất.', theme: '#2f5d8a',
    bodyFont: BODY, titleFont: BODY, numberFont: BODY,
    titleWeight: 600, bodyWeight: 500, panel: 'rgba(255,255,255,.95)', panelTop: 'rgba(255,255,255,.98)',
    ink: '#152331', muted: '#52616f', radius: 10, motif: 'line', layout: 'lines', material: 'paper', titleScale: 0.9,
  },
  garden: {
    label: 'Nhà vườn', description: 'Xanh lá trầm trên nền kem, thẻ vòm và nhánh lá vẽ tay.', theme: '#4d8a55',
    bodyFont: BODY, titleFont: `"Bricolage Grotesque", ${BODY}`, numberFont: `"Bricolage Grotesque", ${BODY}`,
    titleWeight: 700, bodyWeight: 500, panel: 'rgba(244,243,228,.97)', panelTop: 'rgba(252,251,241,.98)',
    ink: '#243d2c', muted: '#526d51', radius: 40, motif: 'leaf', layout: 'organic', material: 'paper', titleScale: 1,
  },
  pulse: {
    label: 'Nhịp phố', description: 'Chữ khối cao, góc cắt, vàng chanh trên than chì. Mạnh, trẻ.', theme: '#e7fb57',
    bodyFont: `"Saira Condensed", ${BODY}`, titleFont: `"Big Shoulders Display", Impact, ${BODY}`, numberFont: `"Big Shoulders Display", Impact, ${BODY}`,
    titleWeight: 900, bodyWeight: 600, panel: 'rgba(20,21,26,.96)', panelTop: 'rgba(34,35,42,.96)',
    ink: '#ffffff', muted: '#c7cbd2', radius: 0, motif: 'slashes', layout: 'steps', material: 'flat', titleScale: 1.16,
  },
  blueprint: {
    label: 'Bản vẽ', description: 'Chữ kỹ thuật, khung lưới và dấu chuẩn như bản vẽ quy hoạch.', theme: '#8bd8ff',
    bodyFont: '"JetBrains Mono", Consolas, "Courier New", monospace', titleFont: '"JetBrains Mono", Consolas, "Courier New", monospace',
    numberFont: '"JetBrains Mono", Consolas, monospace', titleWeight: 700, bodyWeight: 500,
    panel: 'rgba(10,34,60,.95)', panelTop: 'rgba(16,48,82,.95)', ink: '#eaf8ff', muted: '#a8c9dd', radius: 0,
    motif: 'grid', layout: 'spec', material: 'flat', titleScale: 0.8,
  },
};

export function resolveVideoLook(id = 'signature') {
  if (!Object.hasOwn(VIDEO_LOOKS, id)) throw new RangeError(`Phong cách video không hợp lệ: ${id}`);
  return { id, ...VIDEO_LOOKS[id] };
}

// Các phông cần nạp trước khi vẽ lên canvas (canvas không tự vẽ lại khi phông về muộn)
export function lookFonts(id) {
  const look = resolveVideoLook(id), first = (family) => family.split(',')[0].trim();
  return [...new Set([
    ...[500, 600, 700].map((weight) => `${weight} 20px ${first(look.bodyFont)}`),
    ...[600, 700, look.titleWeight].flatMap((weight) => [look.titleFont, look.numberFont].map((family) => `${weight} 20px ${first(family)}`)),
  ])];
}
