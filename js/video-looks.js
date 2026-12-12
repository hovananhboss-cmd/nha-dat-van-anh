// Bộ nhận diện đồ họa tự thiết kế; dùng phông hệ thống, không tải tài sản bên ngoài.
const SANS = '"Be Vietnam Pro", "Segoe UI", Roboto, Arial, sans-serif';

export const VIDEO_LOOKS = {
  signature: {
    label: 'Dấu ấn', description: 'Ghim sáng, thẻ bo tròn và chữ đậm quen thuộc.', theme: '#e11d48',
    bodyFont: SANS, titleFont: SANS, numberFont: SANS, titleWeight: 800, bodyWeight: 700,
    panel: 'rgba(12,18,32,.86)', ink: '#ffffff', muted: '#cbd5e1', radius: 24, motif: 'glow', layout: 'classic',
  },
  aurora: {
    label: 'Cực quang', description: 'Chữ mềm, thẻ kính chia ô và những dải sáng uốn cong.', theme: '#67e8f9',
    bodyFont: '"Trebuchet MS", "Segoe UI", sans-serif', titleFont: '"Trebuchet MS", "Segoe UI", sans-serif',
    numberFont: '"Trebuchet MS", sans-serif', titleWeight: 700, bodyWeight: 600,
    panel: 'rgba(14,30,56,.92)', ink: '#f0fdff', muted: '#b7dce9', secondary: '#c4b5fd', radius: 34,
    motif: 'ribbon', layout: 'tiles', titleScale: 1.04,
  },
  editorial: {
    label: 'Tạp chí', description: 'Tiêu đề serif, giấy ngà, đường kẻ và bố cục tạp chí.', theme: '#af5738',
    bodyFont: '"Segoe UI", Arial, sans-serif', titleFont: 'Georgia, "Times New Roman", serif',
    numberFont: 'Georgia, serif', titleWeight: 500, bodyWeight: 500,
    panel: 'rgba(255,248,233,.97)', ink: '#28251f', muted: '#736659', secondary: '#e8d8c3', radius: 0,
    motif: 'rules', layout: 'ledger', titleScale: 1.12,
  },
  minimal: {
    label: 'Tinh giản', description: 'Chữ nhẹ, nhiều khoảng thở, thẻ phẳng và một nét nhấn.', theme: '#475569',
    bodyFont: 'Arial, "Segoe UI", sans-serif', titleFont: 'Arial, "Segoe UI", sans-serif',
    numberFont: 'Arial, sans-serif', titleWeight: 500, bodyWeight: 500,
    panel: 'rgba(255,255,255,.96)', ink: '#152331', muted: '#52616f', secondary: '#cbd5e1', radius: 4,
    motif: 'line', layout: 'lines', titleScale: 0.94,
  },
  garden: {
    label: 'Nhà vườn', description: 'Chữ thanh lịch, thẻ vòm màu kem và nhánh lá vẽ tay.', theme: '#8bbf86',
    bodyFont: '"Segoe UI", Arial, sans-serif', titleFont: '"Palatino Linotype", "Book Antiqua", Georgia, serif',
    numberFont: 'Georgia, serif', titleWeight: 600, bodyWeight: 600,
    panel: 'rgba(248,246,229,.97)', ink: '#243d2c', muted: '#526d51', secondary: '#d8b777', radius: 40,
    motif: 'leaf', layout: 'organic', titleScale: 1.06,
  },
  pulse: {
    label: 'Nhịp phố', description: 'Chữ khối, góc cắt, số lớn và vạch nhịp tương phản mạnh.', theme: '#e7fb57',
    bodyFont: 'Arial, "Segoe UI", sans-serif', titleFont: 'Impact, "Arial Black", Arial, sans-serif',
    numberFont: 'Impact, "Arial Black", sans-serif', titleWeight: 900, bodyWeight: 800,
    panel: 'rgba(23,24,29,.96)', ink: '#ffffff', muted: '#c7cbd2', secondary: '#ff7c66', radius: 0,
    motif: 'slashes', layout: 'steps', titleScale: 1.1,
  },
  blueprint: {
    label: 'Bản vẽ', description: 'Chữ mono, khung kỹ thuật, lưới và dấu chuẩn kích thước.', theme: '#8bd8ff',
    bodyFont: 'Consolas, "Courier New", monospace', titleFont: 'Consolas, "Courier New", monospace',
    numberFont: 'Consolas, "Courier New", monospace', titleWeight: 700, bodyWeight: 500,
    panel: 'rgba(13,39,65,.95)', ink: '#eaf8ff', muted: '#a8c9dd', secondary: '#f1d599', radius: 0,
    motif: 'grid', layout: 'spec', titleScale: 0.88,
  },
};

export function resolveVideoLook(id = 'signature') {
  if (!Object.hasOwn(VIDEO_LOOKS, id)) throw new RangeError(`Phong cách video không hợp lệ: ${id}`);
  return { id, ...VIDEO_LOOKS[id] };
}
