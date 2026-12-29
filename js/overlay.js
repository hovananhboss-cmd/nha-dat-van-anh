// Lớp đồ hoạ của video: chữ, khung kính, kim loại, ghim, thẻ – vẽ trên canvas phủ lên bản đồ.
import { drawIcon } from './icons.js';

export const FONT = '"Be Vietnam Pro", "Segoe UI", Roboto, Arial, sans-serif';
const DISPLAY = `"Saira Condensed", ${FONT}`;
// Dùng khi gọi không kèm phong cách (bằng đúng bộ "Ánh kim" mặc định)
const BASE = {
  id: 'signature', theme: '#e9b13c', bodyFont: FONT, titleFont: DISPLAY, numberFont: DISPLAY, titleWeight: 800, bodyWeight: 600,
  panel: 'rgba(10,15,28,.9)', panelTop: 'rgba(30,40,64,.88)', ink: '#ffffff', muted: '#b9c4d8', radius: 22, motif: 'glow', layout: 'classic', material: 'metal', titleScale: 1.12,
};

export const ease = {
  inOut: (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
  out: (t) => 1 - Math.pow(1 - t, 3),
  in: (t) => t * t * t,
  back: (t) => {
    const c1 = 1.70158, c3 = c1 + 1;
    return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
  },
};
export const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
export const seg = (p, a, b) => clamp((p - a) / (b - a)); // tiến độ con trong [a,b]

export function font(ctx, size, weight = 600, look = null, role = 'body') {
  const L = look || BASE;
  const emphasis = role === 'title' || role === 'number' ? Math.min(weight, L.titleWeight) : weight >= 700 ? Math.max(600, L.bodyWeight) : weight;
  ctx.font = `${emphasis} ${Math.round(size)}px ${L[`${role}Font`] || L.bodyFont}`;
}

// ---------- chất liệu ----------
function blend(hex, target, k) {
  const n = parseInt(hex.replace('#', ''), 16);
  return `rgb(${[16, 8, 0].map((s) => Math.round(((n >> s) & 255) + (target - ((n >> s) & 255)) * k)).join(',')})`;
}
export const shade = (hex, k) => blend(hex, 0, 1 - k);

// Dải kim loại dựng đứng: mép trên bắt sáng, "đường chân trời" tối ở giữa, chân hắt sáng trở lại.
export function metal(ctx, hex, y0, y1) {
  const g = ctx.createLinearGradient(0, y0, 0, y1);
  g.addColorStop(0, blend(hex, 255, 0.82));
  g.addColorStop(0.3, blend(hex, 255, 0.3));
  g.addColorStop(0.52, hex);
  g.addColorStop(0.6, shade(hex, 0.62));
  g.addColorStop(0.82, blend(hex, 255, 0.12));
  g.addColorStop(1, blend(hex, 255, 0.5));
  return g;
}

// Màu chữ nhấn theo chất liệu: ánh kim trên nền tối, màu đặc đủ tương phản trên nền giấy.
export function accentInk(ctx, look, hex, y0, y1) {
  const L = look || BASE;
  if (L.material === 'metal') return metal(ctx, hex, y0, y1);
  return L.material === 'paper' ? shade(hex, 0.72) : tint(hex, 0.3);
}

export function lookMotif(ctx, x, y, w, h, u, look, t = 0) {
  if (!look) return;
  ctx.save();
  ctx.strokeStyle = look.theme;
  ctx.fillStyle = look.theme;
  ctx.lineWidth = 2 * u;
  ctx.beginPath();
  switch (look.motif) {
    case 'glow': {
      // vệt kim loại: nét chính dày dần về giữa, kèm hạt sáng
      const cy = y + h / 2, g = ctx.createLinearGradient(x, 0, x + w, 0);
      g.addColorStop(0, hexA(look.theme, 0)); g.addColorStop(0.5, hexA(look.theme, 1)); g.addColorStop(1, hexA(look.theme, 0));
      ctx.fillStyle = g; ctx.fillRect(x, cy - u, w, 2 * u);
      ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(x + w * (0.5 + 0.3 * Math.sin(t * 0.9)), cy, 3 * u, 0, Math.PI * 2); ctx.fill();
      break;
    }
    case 'ribbon':
      for (let i = 0; i < 3; i++) {
        const dy = i * 7 * u + Math.sin(t * 0.7 + i) * 3 * u;
        ctx.moveTo(x, y + h * 0.7 + dy);
        ctx.bezierCurveTo(x + w * 0.3, y - h * 0.3 + dy, x + w * 0.6, y + h * 1.2 + dy, x + w, y + dy);
      }
      ctx.stroke();
      break;
    case 'rules':
      ctx.fillRect(x, y, w, 2 * u);
      ctx.fillRect(x, y + 7 * u, w, u);
      ctx.fillRect(x, y, 3 * u, h);
      break;
    case 'line':
      ctx.fillRect(x, y + h / 2, w * 0.45, 2 * u);
      break;
    case 'leaf':
      ctx.moveTo(x, y + h); ctx.quadraticCurveTo(x + w * 0.5, y + h, x + w, y);
      ctx.stroke();
      for (let i = 1; i <= 3; i++) {
        const px = x + w * i / 4, py = y + h * (1 - i / 4);
        ctx.beginPath(); ctx.moveTo(px, py);
        ctx.bezierCurveTo(px - 17 * u, py - 22 * u, px + 9 * u, py - 27 * u, px, py);
        ctx.bezierCurveTo(px + 22 * u, py + 9 * u, px + 28 * u, py - 10 * u, px, py);
        ctx.fill();
      }
      break;
    case 'slashes':
      for (let i = 0; i < 4; i++) {
        const px = x + w * i / 5;
        ctx.beginPath(); ctx.moveTo(px, y + h); ctx.lineTo(px + 12 * u, y);
        ctx.lineTo(px + 21 * u, y); ctx.lineTo(px + 9 * u, y + h); ctx.closePath(); ctx.fill();
      }
      break;
    case 'grid':
      for (let i = 0; i <= 4; i++) {
        ctx.moveTo(x + w * i / 4, y); ctx.lineTo(x + w * i / 4, y + h);
        ctx.moveTo(x, y + h * i / 4); ctx.lineTo(x + w, y + h * i / 4);
      }
      ctx.globalAlpha *= 0.45; ctx.stroke();
      ctx.globalAlpha /= 0.45;
      ctx.beginPath(); ctx.arc(x + w / 2, y + h / 2, Math.min(w, h) * 0.3, 0, Math.PI * 2); ctx.stroke();
      break;
  }
  ctx.restore();
}


function panelPath(ctx, x, y, w, h, u, L) {
  if (L.motif === 'slashes') {
    const cut = Math.min(22 * u, h / 4, w / 4);
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + w - cut, y); ctx.lineTo(x + w, y + cut);
    ctx.lineTo(x + w, y + h); ctx.lineTo(x + cut, y + h); ctx.lineTo(x, y + h - cut); ctx.closePath();
  } else if (L.motif === 'leaf') {
    const r = Math.min(L.radius * u, h / 2, w / 2);
    ctx.beginPath(); ctx.moveTo(x + r, y); ctx.lineTo(x + w, y); ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h); ctx.lineTo(x, y + h); ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y); ctx.closePath();
  } else rrect(ctx, x, y, w, h, L.radius * u);
}

// Khung thẻ: đổ bóng mềm, nền kính chuyển sắc, viền mảnh theo chất liệu.
export function lookPanel(ctx, x, y, w, h, u, look, options = {}) {
  const L = look || BASE, accent = options.accent || L.theme;
  ctx.save();
  panelPath(ctx, x, y, w, h, u, L);
  shadow(ctx, 30 * u, L.material === 'paper' ? 'rgba(20,24,32,.35)' : 'rgba(0,0,0,.5)', 10 * u);
  if (options.fill) ctx.fillStyle = options.fill;
  else {
    const g = ctx.createLinearGradient(0, y, 0, y + h);
    g.addColorStop(0, L.panelTop || L.panel); g.addColorStop(1, L.panel);
    ctx.fillStyle = g;
  }
  ctx.fill(); noShadow(ctx);
  ctx.lineWidth = 2 * u;
  if (L.material === 'metal') { ctx.strokeStyle = metal(ctx, accent, y, y + h); ctx.stroke(); }
  else if (L.motif === 'grid' || L.motif === 'slashes') { ctx.strokeStyle = accent; ctx.stroke(); }
  if (L.motif === 'rules') {
    ctx.fillStyle = L.ink; ctx.fillRect(x, y, w, 4 * u); ctx.fillRect(x, y + 8 * u, w, u);
  } else if (L.motif === 'line') {
    ctx.fillStyle = accent; ctx.fillRect(x + L.radius * u, y + h - 4 * u, Math.min(96 * u, w * 0.3), 4 * u);
  } else if (L.motif === 'slashes') {
    ctx.fillStyle = accent; ctx.fillRect(x + 7 * u, y + 12 * u, 6 * u, Math.max(0, h - 34 * u));
  } else if (L.motif === 'grid') {
    const d = Math.min(9 * u, h / 4, w / 4);
    ctx.globalAlpha *= 0.4; ctx.lineWidth = u;
    ctx.setLineDash([4 * u, 5 * u]); ctx.strokeRect(x + d, y + d, w - d * 2, h - d * 2); ctx.setLineDash([]);
    ctx.globalAlpha /= 0.4; ctx.lineWidth = 2 * u;
    for (const [cx, cy] of [[x, y], [x + w, y], [x, y + h], [x + w, y + h]]) {
      ctx.beginPath(); ctx.moveTo(cx - 8 * u, cy); ctx.lineTo(cx + 8 * u, cy);
      ctx.moveTo(cx, cy - 8 * u); ctx.lineTo(cx, cy + 8 * u); ctx.stroke();
    }
  }
  ctx.restore();
}

export function rrect(ctx, x, y, w, h, r) {
  r = Math.min(r, h / 2, w / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export function wrap(ctx, text, maxW, maxLines = 3) {
  const words = String(text || '').split(/\s+/).filter(Boolean);
  const lines = [];
  let cur = '';
  for (const w of words) {
    const test = cur ? cur + ' ' + w : w;
    if (ctx.measureText(test).width <= maxW) { cur = test; continue; }
    if (cur) { lines.push(cur); cur = ''; }
    if (ctx.measureText(w).width <= maxW) { cur = w; continue; }
    for (const char of w) {
      if (ctx.measureText(cur + char).width > maxW) {
        if (cur) lines.push(cur);
        cur = '';
        if (ctx.measureText(char).width > maxW) continue;
      }
      cur += char;
    }
  }
  if (cur) lines.push(cur);
  if (lines.length > maxLines) {
    const keep = lines.slice(0, maxLines);
    const last = Array.from(keep[maxLines - 1]);
    while (last.length && ctx.measureText(last.join('') + '…').width > maxW) last.pop();
    keep[maxLines - 1] = ctx.measureText('…').width <= maxW ? last.join('') + '…' : '';
    return keep;
  }
  return lines;
}

export function shadow(ctx, blur, color = 'rgba(0,0,0,.35)', oy = 0) {
  ctx.shadowColor = color;
  ctx.shadowBlur = blur;
  ctx.shadowOffsetY = oy;
}
export function noShadow(ctx) {
  ctx.shadowColor = 'transparent';
  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 0;
}


// ---------- ghim ----------
// Vòng sóng nằm trên mặt đất: dẹt lại theo độ nghiêng camera (tilt = cos pitch).
function groundRing(ctx, x, y, r, tilt, color, width) {
  ctx.beginPath(); ctx.ellipse(x, y, r, Math.max(1, r * tilt), 0, 0, Math.PI * 2);
  ctx.strokeStyle = color; ctx.lineWidth = width; ctx.stroke();
}

function dropPath(ctx, x, y, r, h) {
  const cy = y - h + r;
  ctx.beginPath(); ctx.moveTo(x, y);
  ctx.bezierCurveTo(x - r * 0.35, y - h * 0.3, x - r, cy + r * 0.75, x - r, cy);
  ctx.arc(x, cy, r, Math.PI, 0);
  ctx.bezierCurveTo(x + r, cy + r * 0.75, x + r * 0.35, y - h * 0.3, x, y);
  ctx.closePath();
}

// Đĩa tròn viền kim loại mang biểu tượng hoặc số thứ tự.
export function medallion(ctx, x, y, r, color, icon, look = null, number = null) {
  const L = look || BASE, k = r / 36, paper = L.material === 'paper';
  ctx.save();
  ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fillStyle = L.material === 'metal' ? metal(ctx, color, y - r, y + r) : color; ctx.fill();
  ctx.beginPath(); ctx.arc(x, y, r * 0.84, 0, Math.PI * 2);
  if (paper) ctx.fillStyle = '#ffffff';
  else {
    const g = ctx.createLinearGradient(0, y - r, 0, y + r);
    g.addColorStop(0, shade(color, 0.34)); g.addColorStop(1, shade(color, 0.12));
    ctx.fillStyle = g;
  }
  ctx.fill();
  const ink = paper ? shade(color, 0.7) : '#ffffff';
  if (number !== null) {
    font(ctx, 38 * k, 800, L, 'number');
    ctx.fillStyle = ink; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(String(number), x, y + 2 * k);
  } else drawIcon(ctx, icon, x, y, 36 * k, ink, 2.1);
  ctx.restore();
}

// Ghim lô đất: đầu nhọn luôn chạm đúng vị trí.
export function plotMarker(ctx, x, y, u, t, color, label = 'VỊ TRÍ', look = null, tilt = 0.7) {
  const L = look || BASE;
  ctx.save();
  for (let k = 0; k < 2; k++) {
    const ph = (t * 0.6 + k * 0.5) % 1;
    groundRing(ctx, x, y, (12 + ph * 78) * u, tilt, hexA(color, (1 - ph) * 0.9), 3.5 * u);
  }
  const r = 38 * u, h = 108 * u;
  shadow(ctx, 18 * u, 'rgba(0,0,0,.55)', 8 * u);
  dropPath(ctx, x, y, r, h);
  ctx.fillStyle = L.material === 'metal' ? metal(ctx, color, y - h, y) : color; ctx.fill();
  noShadow(ctx);
  ctx.lineWidth = 2 * u; ctx.strokeStyle = 'rgba(255,255,255,.85)'; ctx.stroke();
  medallion(ctx, x, y - h + r, r * 0.76, color, 'home', L);
  if (label) pill(ctx, x, y - h - 30 * u, u, label, null, null, 22, 'center', L);
  ctx.restore();
}

export const PIN = { r: 36, lift: 74 }; // bán kính đĩa và độ cao tâm đĩa so với điểm trên bản đồ
export function poiPin(ctx, x, y, u, cat, scale = 1, look = null, opts = {}) {
  if (scale <= 0.01) return;
  const k = u * scale, r = PIN.r * k, cy = y - PIN.lift * k;
  ctx.save();
  groundRing(ctx, x, y, 15 * k, opts.tilt ?? 0.7, hexA(cat.color, 0.95), 3.5 * k);
  shadow(ctx, 16 * k, 'rgba(0,0,0,.5)', 6 * k);
  dropPath(ctx, x, y, r, PIN.lift * k + r);
  ctx.fillStyle = shade(cat.color, 0.72); ctx.fill();
  noShadow(ctx);
  medallion(ctx, x, cy, r, cat.color, cat.icon, look, opts.number ?? null);
  ctx.restore();
}

// Đầu đường đang chạy: hạt sáng nhỏ, quầng màu và hai vòng toả.
export function comet(ctx, x, y, u, color, t = 0, tilt = 0.7) {
  ctx.save();
  const R = 46 * u, g = ctx.createRadialGradient(x, y, 0, x, y, R);
  g.addColorStop(0, hexA(color, 0.95)); g.addColorStop(0.35, hexA(color, 0.45)); g.addColorStop(1, hexA(color, 0));
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, R, 0, Math.PI * 2); ctx.fill();
  const ph = (t * 1.6) % 1;
  groundRing(ctx, x, y, (14 + ph * 34) * u, tilt, `rgba(255,255,255,${0.8 * (1 - ph)})`, 2.5 * u);
  ctx.beginPath(); ctx.arc(x, y, 11 * u, 0, Math.PI * 2); ctx.fillStyle = '#ffffff'; ctx.fill();
  ctx.restore();
}

// ---------- thẻ tên ----------
export const CARD = { title: 33, sub: 27, lh: 39, subH: 37, pad: 20, tag: 18, tagH: 29, top: 122, side: 50, bottom: 26 };

// tag: dòng nhỏ phía trên tên cho biết loại tiện ích – đọc lướt vẫn hiểu
export function measureCard(ctx, u, title, sub, maxW, tag = '', look = null) {
  font(ctx, CARD.title * u, 700, look, 'title');
  const lines = wrap(ctx, title, maxW, 2);
  let w = Math.max(0, ...lines.map((l) => ctx.measureText(l).width));
  let subLine = '', tagLine = '';
  if (sub) {
    font(ctx, CARD.sub * u, 700, look, 'number');
    subLine = wrap(ctx, sub, maxW, 1)[0] || '';
    w = Math.max(w, ctx.measureText(subLine).width);
  }
  if (tag) {
    font(ctx, CARD.tag * u, 700, look);
    tagLine = wrap(ctx, tag, maxW, 1)[0] || '';
    w = Math.max(w, ctx.measureText(tagLine).width);
  }
  const pad = CARD.pad * u;
  const h = (tagLine ? CARD.tagH * u : 0) + lines.length * CARD.lh * u + (subLine ? CARD.subH * u : 0) + pad * 1.2;
  return { lines, sub: subLine, tag: tagLine, w: w + pad * 2 + 8 * u, h };
}

// Vị trí hộp thẻ quanh ghim (dùng chung cho vẽ và chống chồng lấn). Đĩa ghim nằm cao hơn điểm bản đồ.
export function cardBox(x, y, u, m, place) {
  const cy = y - PIN.lift * u, side = CARD.side * u;
  let bx = x - m.w / 2, by = y - CARD.top * u - m.h;
  if (place === 'bottom') by = y + CARD.bottom * u;
  if (place === 'left') { bx = x - side - m.w; by = cy - m.h / 2; }
  if (place === 'right') { bx = x + side; by = cy - m.h / 2; }
  if (place === 'tr') { bx = x + side * 0.7; by = cy - side * 0.5 - m.h; }
  if (place === 'tl') { bx = x - side * 0.7 - m.w; by = cy - side * 0.5 - m.h; }
  if (place === 'br') { bx = x + side * 0.6; by = y - 10 * u; }
  if (place === 'bl') { bx = x - side * 0.6 - m.w; by = y - 10 * u; }
  return { x: bx, y: by, w: m.w, h: m.h };
}

export function poiCard(ctx, x, y, u, cat, title, sub, alpha = 1, opts = {}) {
  if (alpha <= 0.01) return null;
  const maxW = Math.min(opts.maxW || 500 * u,
    opts.bounds ? opts.bounds.x1 - opts.bounds.x0 - (CARD.pad * 2 + 8) * u : Infinity);
  const tag = opts.tag ? opts.tag.toLocaleUpperCase('vi') : '';
  const look = opts.look || BASE;
  const m = measureCard(ctx, u, title, sub, maxW, tag, look);
  let { x: bx, y: by } = cardBox(x, y, u, m, opts.place || 'top');
  if (opts.bounds) {
    const b = opts.bounds;
    bx = clamp(bx, b.x0, b.x1 - m.w);
    by = clamp(by, b.y0, b.y1 - m.h);
  }
  ctx.save();
  ctx.globalAlpha *= alpha;
  lookPanel(ctx, bx, by, m.w, m.h, u, look, { accent: cat.color });
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  const tx = bx + (CARD.pad + 4) * u;
  let ty = by + CARD.pad * u * 0.7;
  if (m.tag) {
    font(ctx, CARD.tag * u, 700, look);
    ctx.fillStyle = look.muted;
    ctx.fillText(m.tag, tx, ty + 2 * u);
    ty += CARD.tagH * u;
  }
  font(ctx, CARD.title * u, 700, look, 'title');
  ctx.fillStyle = look.ink;
  m.lines.forEach((l, i) => ctx.fillText(l, tx, ty + i * CARD.lh * u));
  if (m.sub) {
    font(ctx, CARD.sub * u, 700, look, 'number');
    ctx.fillStyle = look.material === 'paper' ? shade(cat.color, 0.72) : tint(cat.color, 0.5);
    ctx.fillText(m.sub, tx, ty + m.lines.length * CARD.lh * u + 3 * u);
  }
  ctx.restore();
  return { x: bx, y: by, w: m.w, h: m.h };
}

// Nhãn viên: mặc định theo chất liệu phong cách; truyền bg/fg để ép màu.
export function pill(ctx, x, y, u, text, bg = null, fg = null, size = 22, align = 'center', look = null) {
  const L = look || BASE;
  font(ctx, size * u, 700, L, 'title');
  const w = ctx.measureText(text).width + (size + 8) * u, h = (size + 18) * u;
  const bx = align === 'left' ? x : align === 'right' ? x - w : x - w / 2;
  ctx.save();
  if (bg) {
    rrect(ctx, bx, y - h / 2, w, h, Math.min(L.radius * u, h / 2));
    ctx.fillStyle = bg; ctx.fill();
  } else lookPanel(ctx, bx, y - h / 2, w, h, u * 0.8, L);
  font(ctx, size * u, 700, L, 'title');
  ctx.fillStyle = fg || L.ink;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(text, bx + w / 2, y + 1.5 * u);
  ctx.restore();
  return { x: bx, y: y - h / 2, w, h };
}

// ---------- khung mẫu cho phần chọn phong cách ----------
// Nhận resolveVideoLook(id); khung mẫu tĩnh dùng cùng helper với video, không cần bản đồ/tài sản.
export function drawVideoLookPreview(ctx, width, height, look) {
  if (!Number.isFinite(width) || width <= 0 || !Number.isFinite(height) || height <= 0) {
    throw new RangeError('Kích thước mẫu phong cách phải là số hữu hạn lớn hơn 0.');
  }
  if (!look || !['id', 'bodyFont', 'titleFont', 'numberFont', 'theme', 'panel', 'ink', 'muted', 'motif', 'layout']
    .every(key => typeof look[key] === 'string' && look[key].length > 0)
    || !Number.isFinite(look.radius) || look.radius < 0) {
    throw new TypeError('Mẫu phong cách cần nhận kết quả resolveVideoLook(id).');
  }
  ctx.save();
  try {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
    ctx.letterSpacing = '0px'; ctx.setLineDash([]); noShadow(ctx);
    ctx.clearRect(0, 0, width, height);
    const base = ctx.createLinearGradient(0, 0, 0, height);
    base.addColorStop(0, '#1b2a3a'); base.addColorStop(1, '#0a1220');
    ctx.fillStyle = base; ctx.fillRect(0, 0, width, height);
    const scale = Math.min(width / 640, height / 420);
    ctx.translate((width - 640 * scale) / 2, (height - 420 * scale) / 2);
    ctx.scale(scale, scale);
    // mặt bằng khu phố và lô đất
    ctx.strokeStyle = 'rgba(150,180,215,.2)'; ctx.lineWidth = 9;
    for (let i = -1; i < 6; i++) {
      ctx.beginPath(); ctx.moveTo(i * 150 - 20, 0); ctx.lineTo(i * 150 + 80, 420); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, i * 92 + 40); ctx.lineTo(640, i * 92 + 10); ctx.stroke();
    }
    ctx.strokeStyle = look.theme; ctx.lineWidth = 6; ctx.lineJoin = 'round';
    ctx.beginPath(); ctx.moveTo(470, 252); ctx.lineTo(470, 206); ctx.lineTo(600, 200); ctx.stroke();
    ctx.textAlign = 'left'; ctx.textBaseline = 'top';
    lookPanel(ctx, 24, 24, 592, 132, 1, look);
    ctx.fillStyle = look.muted;
    font(ctx, 16, 700, look);
    ctx.fillText('BẤT ĐỘNG SẢN NỔI BẬT', 48, 44);
    lookMotif(ctx, 500, 40, 90, 26, 1, look, 0);
    font(ctx, 34 * (look.titleScale || 1), 800, look, 'title');
    ctx.fillStyle = look.ink;
    wrap(ctx, 'Nhà phố sân vườn, gần tiện ích trung tâm', 544, 2)
      .slice(0, 2).forEach((line, i) => ctx.fillText(line, 48, 70 + i * 38));
    for (const [x, label, value] of [[24, 'GIÁ BÁN', '3,2 tỷ đồng'], [234, 'DIỆN TÍCH', '130 m²']]) {
      lookPanel(ctx, x, 176, 196, 88, 1, look);
      ctx.fillStyle = look.muted; font(ctx, 15, 700, look);
      ctx.fillText(label, x + 22, 190);
      let px = 30 * Math.min(1, look.titleScale || 1);
      font(ctx, px, 800, look, 'number');
      px *= Math.min(1, 160 / ctx.measureText(value).width);
      font(ctx, px, 800, look, 'number');
      ctx.fillStyle = accentInk(ctx, look, look.theme, 212, 246);
      ctx.fillText(value, x + 22, 214);
    }
    medallion(ctx, 556, 226, 34, look.theme, 'school', look);
    const u = 0.88, maxW = 592 - (CARD.pad * 2 + 8) * u;
    font(ctx, CARD.title * u, 700, look, 'title');
    const title = wrap(ctx, 'Trường học và công viên gần khu dân cư', maxW, 1)[0] || '';
    poiCard(ctx, 320, 284 - CARD.bottom * u, u, { color: look.theme }, title, '850 m · 3 phút', 1, {
      look, maxW, tag: 'Tiện ích xung quanh', place: 'bottom', bounds: { x0: 24, y0: 284, x1: 616, y1: 396 },
    });
  } finally {
    ctx.restore();
  }
}

// pha màu với trắng – màu tiện ích tối (VD xám KCN) vẫn đọc rõ trên nền tối
export function tint(hex, k = 0.45) {
  const n = parseInt(hex.replace('#', ''), 16);
  const m = (c) => Math.round(c + (255 - c) * k);
  return `rgb(${m((n >> 16) & 255)},${m((n >> 8) & 255)},${m(n & 255)})`;
}

export function hexA(hex, a) {
  const h = hex.replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h, 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

export function drawCover(ctx, img, W, H, zoom = 1, panX = 0, panY = 0) {
  const iw = img.videoWidth || img.naturalWidth || img.width;
  const ih = img.videoHeight || img.naturalHeight || img.height;
  if (!iw || !ih) return;
  const s = Math.max(W / iw, H / ih) * zoom;
  const w = iw * s, h = ih * s;
  ctx.drawImage(img, (W - w) / 2 + panX * (w - W) / 2, (H - h) / 2 + panY * (h - H) / 2, w, h);
}
