// Vẽ chữ, thẻ thông tin, ghim tiện ích lên lớp canvas phủ trên bản đồ
export const FONT = '"Be Vietnam Pro", "Segoe UI", Roboto, Arial, sans-serif';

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
  const styled = look && look.id !== 'signature';
  const family = styled ? look[`${role}Font`] || look.bodyFont : FONT;
  const emphasis = styled ? role === 'title' ? look.titleWeight : weight >= 700 ? look.bodyWeight : weight : weight;
  ctx.font = `${emphasis} ${Math.round(size)}px ${family}`;
}

export function lookMotif(ctx, x, y, w, h, u, look, t = 0) {
  if (!look || look.id === 'signature') return;
  ctx.save();
  ctx.strokeStyle = look.theme;
  ctx.fillStyle = look.theme;
  ctx.lineWidth = 2 * u;
  ctx.beginPath();
  switch (look.motif) {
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

export function lookPanel(ctx, x, y, w, h, u, look, options = {}) {
  const accent = options.accent || look.theme;
  ctx.save();
  ctx.fillStyle = options.fill || look.panel;
  ctx.strokeStyle = accent;
  ctx.lineWidth = 1.5 * u;
  if (look.motif === 'slashes') {
    const cut = Math.min(22 * u, h / 4, w / 4);
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + w - cut, y); ctx.lineTo(x + w, y + cut);
    ctx.lineTo(x + w, y + h); ctx.lineTo(x + cut, y + h); ctx.lineTo(x, y + h - cut); ctx.closePath();
  } else if (look.motif === 'leaf') {
    const r = Math.min(look.radius * u, h / 2, w / 2);
    ctx.beginPath(); ctx.moveTo(x + r, y); ctx.lineTo(x + w, y); ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h); ctx.lineTo(x, y + h); ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y); ctx.closePath();
  } else rrect(ctx, x, y, w, h, look.radius * u);
  if (look.motif === 'ribbon') shadow(ctx, 18 * u, hexA(accent, 0.3));
  ctx.fill(); noShadow(ctx);
  if (look.motif !== 'line') ctx.stroke();
  if (look.motif === 'rules') {
    ctx.fillStyle = look.ink; ctx.fillRect(x, y, w, 4 * u); ctx.fillRect(x, y + h - 7 * u, w, u);
  } else if (look.motif === 'line') {
    ctx.fillStyle = accent; ctx.fillRect(x, y + h - 2 * u, w, 2 * u);
  } else if (look.motif === 'slashes') {
    ctx.fillStyle = accent; ctx.fillRect(x + 6 * u, y + 10 * u, 5 * u, Math.max(0, h - 20 * u));
  } else if (look.motif === 'grid') {
    const d = Math.min(11 * u, h / 4, w / 4);
    ctx.setLineDash([4 * u, 5 * u]); ctx.strokeRect(x + d, y + d, w - d * 2, h - d * 2); ctx.setLineDash([]);
    for (const [cx, cy] of [[x, y], [x + w, y + h]]) {
      ctx.beginPath(); ctx.moveTo(cx - 7 * u, cy); ctx.lineTo(cx + 7 * u, cy);
      ctx.moveTo(cx, cy - 7 * u); ctx.lineTo(cx, cy + 7 * u); ctx.stroke();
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

// Ghim vị trí lô đất (giọt nước + ngôi nhà) với vòng sóng lan toả
export function plotMarker(ctx, x, y, u, t, color, label = 'VỊ TRÍ', look = null) {
  if (look && look.id !== 'signature') {
    ctx.save();
    const pulse = 1 + Math.sin(t * 3) * 0.06;
    ctx.strokeStyle = color; ctx.lineWidth = 3 * u;
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y - 35 * u); ctx.stroke();
    lookPanel(ctx, x - 27 * u * pulse, y - 89 * u, 54 * u * pulse, 54 * u, u, look);
    font(ctx, 28 * u, 700, look, 'title');
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = look.ink;
    ctx.fillText('⌂', x, y - 62 * u);
    if (label) pill(ctx, x, y - 112 * u, u, label, look.panel, look.ink, 20, 'center', look);
    ctx.restore();
    return;
  }
  // sóng
  for (let k = 0; k < 2; k++) {
    const ph = ((t * 0.8 + k * 0.5) % 1);
    ctx.beginPath();
    ctx.arc(x, y, (14 + ph * 70) * u, 0, Math.PI * 2);
    ctx.strokeStyle = hexA(color, (1 - ph) * 0.8);
    ctx.lineWidth = 4 * u;
    ctx.stroke();
  }
  const h = 78 * u, r = 30 * u;
  const cy = y - h + r;
  shadow(ctx, 14 * u, 'rgba(0,0,0,.45)', 6 * u);
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.bezierCurveTo(x - r * 0.6, y - h * 0.35, x - r, cy + r * 0.5, x - r, cy);
  ctx.arc(x, cy, r, Math.PI, 0);
  ctx.bezierCurveTo(x + r, cy + r * 0.5, x + r * 0.6, y - h * 0.35, x, y);
  ctx.fillStyle = color;
  ctx.fill();
  noShadow(ctx);
  ctx.lineWidth = 4 * u;
  ctx.strokeStyle = '#fff';
  ctx.stroke();
  font(ctx, 30 * u);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('🏠', x, cy + 1 * u);
  if (label) {
    font(ctx, 20 * u, 800);
    const w = ctx.measureText(label).width + 22 * u;
    const ly = cy - r - 30 * u;
    shadow(ctx, 8 * u);
    rrect(ctx, x - w / 2, ly - 16 * u, w, 32 * u, 16 * u);
    ctx.fillStyle = '#fff';
    ctx.fill();
    noShadow(ctx);
    ctx.fillStyle = color;
    ctx.fillText(label, x, ly + 1 * u);
  }
}

export function poiPin(ctx, x, y, u, cat, scale = 1, look = null) {
  if (scale <= 0.01) return;
  const r = 36 * u * scale;
  if (look && look.id !== 'signature') {
    ctx.save();
    lookPanel(ctx, x - r, y - r, 2 * r, 2 * r, u * scale, look, { accent: cat.color });
    font(ctx, 34 * u * scale, 700, look);
    ctx.fillStyle = look.ink; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(cat.icon, x, y + 2 * u * scale);
    ctx.restore();
    return;
  }
  // quầng sáng theo màu loại tiện ích
  const g = ctx.createRadialGradient(x, y, r * 0.6, x, y, r * 2.1);
  g.addColorStop(0, hexA(cat.color, 0.55));
  g.addColorStop(1, hexA(cat.color, 0));
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y, r * 2.1, 0, Math.PI * 2);
  ctx.fill();
  shadow(ctx, 14 * u, 'rgba(0,0,0,.45)', 5 * u);
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  noShadow(ctx);
  ctx.beginPath();
  ctx.arc(x, y, r - 5 * u * scale, 0, Math.PI * 2);
  ctx.fillStyle = cat.color;
  ctx.fill();
  font(ctx, 34 * u * scale);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(cat.icon, x, y + 2 * u * scale);
}

// Đốm sáng chạy ở đầu đường dẫn
export function comet(ctx, x, y, u, color, t = 0) {
  const pulse = 1 + 0.15 * Math.sin(t * 12);
  const R = 52 * u * pulse;
  const g = ctx.createRadialGradient(x, y, 0, x, y, R);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.25, hexA(color, 0.95));
  g.addColorStop(1, hexA(color, 0));
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y, R, 0, Math.PI * 2);
  ctx.fill();
}

// Thẻ tên tiện ích: trả về hộp đã vẽ để tránh chồng lấn
export const CARD = { title: 31, sub: 26, lh: 38, subH: 36, pad: 20, gap: 54, tag: 19, tagH: 30 };

// tag: dòng nhỏ phía trên tên cho biết loại tiện ích (VD "🧺 CHỢ") – đọc lướt vẫn hiểu
export function measureCard(ctx, u, title, sub, maxW, tag = '', look = null) {
  font(ctx, CARD.title * u, 700, look, 'title');
  const lines = wrap(ctx, title, maxW, 2);
  let w = Math.max(0, ...lines.map((l) => ctx.measureText(l).width));
  let subLine = '', tagLine = '';
  if (sub) {
    font(ctx, CARD.sub * u, 700, look);
    subLine = wrap(ctx, sub, maxW, 1)[0] || '';
    w = Math.max(w, ctx.measureText(subLine).width);
  }
  if (tag) {
    font(ctx, CARD.tag * u, 800, look);
    tagLine = wrap(ctx, tag, maxW, 1)[0] || '';
    w = Math.max(w, ctx.measureText(tagLine).width);
  }
  const pad = CARD.pad * u;
  const h = (tagLine ? CARD.tagH * u : 0) + lines.length * CARD.lh * u + (subLine ? CARD.subH * u : 0) + pad * 1.3;
  return { lines, sub: subLine, tag: tagLine, w: w + pad * 2 + 8 * u, h };
}

// Vị trí hộp thẻ quanh ghim (dùng chung cho vẽ và chống chồng lấn)
export function cardBox(x, y, u, m, place) {
  let bx = x - m.w / 2, by = y - CARD.gap * u - m.h;
  if (place === 'bottom') by = y + CARD.gap * u;
  if (place === 'left') { bx = x - CARD.gap * u - m.w; by = y - m.h / 2; }
  if (place === 'right') { bx = x + CARD.gap * u; by = y - m.h / 2; }
  const d = CARD.gap * 0.75 * u;
  if (place === 'tr') { bx = x + d; by = y - d - m.h; }
  if (place === 'tl') { bx = x - d - m.w; by = y - d - m.h; }
  if (place === 'br') { bx = x + d; by = y + d; }
  if (place === 'bl') { bx = x - d - m.w; by = y + d; }
  return { x: bx, y: by, w: m.w, h: m.h };
}

export function poiCard(ctx, x, y, u, cat, title, sub, alpha = 1, opts = {}) {
  if (alpha <= 0.01) return null;
  const maxW = Math.min(opts.maxW || 500 * u,
    opts.bounds ? opts.bounds.x1 - opts.bounds.x0 - (CARD.pad * 2 + 8) * u : Infinity);
  const tag = opts.tag ? opts.tag.toLocaleUpperCase('vi') : '';
  const look = opts.look && opts.look.id !== 'signature' ? opts.look : null;
  const m = measureCard(ctx, u, title, sub, maxW, tag, look);
  const place = opts.place || 'top';
  let { x: bx, y: by } = cardBox(x, y, u, m, place);
  if (opts.bounds) {
    const b = opts.bounds;
    bx = clamp(bx, b.x0, b.x1 - m.w);
    by = clamp(by, b.y0, b.y1 - m.h);
  }
  ctx.save();
  ctx.globalAlpha *= alpha;
  const pad = CARD.pad * u;
  if (look) lookPanel(ctx, bx, by, m.w, m.h, u, look, { accent: cat.color });
  else {
    shadow(ctx, 22 * u, hexA(cat.color, 0.55), 0);
    rrect(ctx, bx, by, m.w, m.h, 18 * u);
    ctx.fillStyle = 'rgba(12,18,32,.84)';
    ctx.fill();
    noShadow(ctx);
    ctx.lineWidth = 3 * u;
    ctx.strokeStyle = hexA(cat.color, 0.9);
    ctx.stroke();
    ctx.fillStyle = cat.color;
    rrect(ctx, bx, by, 10 * u, m.h, 5 * u);
    ctx.fill();
  }
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  const tx = bx + pad + 8 * u;
  let ty = by + pad * 0.65;
  if (m.tag) {
    font(ctx, CARD.tag * u, 800, look);
    ctx.fillStyle = look ? look.muted : tint(cat.color);
    ctx.fillText(m.tag, tx, ty + 2 * u);
    ty += CARD.tagH * u;
  }
  font(ctx, CARD.title * u, 700, look, 'title');
  ctx.fillStyle = look ? look.ink : '#ffffff';
  m.lines.forEach((l, i) => ctx.fillText(l, tx, ty + i * CARD.lh * u));
  if (m.sub) {
    font(ctx, CARD.sub * u, 700, look);
    ctx.fillStyle = look ? look.muted : tint(cat.color);
    ctx.fillText(m.sub, tx, ty + m.lines.length * CARD.lh * u + 4 * u);
  }
  ctx.restore();
  return { x: bx, y: by, w: m.w, h: m.h };
}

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
    ctx.fillStyle = '#0b1220'; ctx.fillRect(0, 0, width, height);
    const scale = Math.min(width / 640, height / 420);
    ctx.translate((width - 640 * scale) / 2, (height - 420 * scale) / 2);
    ctx.scale(scale, scale);
    ctx.textAlign = 'left'; ctx.textBaseline = 'top';
    lookPanel(ctx, 24, 24, 592, 140, 1, look);
    ctx.fillStyle = look.muted;
    font(ctx, 16, 700, look);
    ctx.fillText('BẤT ĐỘNG SẢN NỔI BẬT', 48, 42);
    lookMotif(ctx, 510, 40, 76, 24, 1, look, 0);
    font(ctx, 34 * (look.titleScale || 1), 800, look, 'title');
    ctx.fillStyle = look.ink;
    wrap(ctx, 'Nhà phố sân vườn, không gian sống gần tiện ích trung tâm', 544, 2)
      .forEach((line, i) => ctx.fillText(line, 48, 76 + i * 42));
    for (const [x, label, value] of [[24, 'GIÁ BÁN', '3,2 tỷ đồng'], [328, 'DIỆN TÍCH', '130 m²']]) {
      lookPanel(ctx, x, 178, 288, 84, 1, look);
      ctx.fillStyle = look.muted; font(ctx, 16, 700, look);
      ctx.fillText(label, x + 24, 190);
      ctx.fillStyle = look.ink; font(ctx, 32, 800, look, 'number');
      ctx.fillText(wrap(ctx, value, 240, 1)[0] || '', x + 24, 218);
    }
    const u = 0.88, maxW = 592 - (CARD.pad * 2 + 8) * u;
    font(ctx, CARD.title * u, 700, look, 'title');
    const title = wrap(ctx, 'Trường học và công viên trung tâm gần khu dân cư', maxW, 1)[0] || '';
    poiCard(ctx, 320, 276 - CARD.gap * u, u, { color: look.theme }, title, '850 m · 3 phút', 1, {
      look, maxW, tag: 'Tiện ích xung quanh', place: 'bottom', bounds: { x0: 24, y0: 276, x1: 616, y1: 396 },
    });
  } finally {
    ctx.restore();
  }
}

export function pill(ctx, x, y, u, text, bg, fg = '#fff', size = 22, align = 'center', look = null) {
  font(ctx, size * u, 700, look);
  const w = ctx.measureText(text).width + 24 * u;
  const h = (size + 16) * u;
  let bx = x - w / 2;
  if (align === 'left') bx = x;
  if (align === 'right') bx = x - w;
  if (look && look.id !== 'signature') lookPanel(ctx, bx, y - h / 2, w, h, u, look, { fill: bg });
  else {
    rrect(ctx, bx, y - h / 2, w, h, h / 2);
    ctx.fillStyle = bg;
    ctx.fill();
  }
  ctx.fillStyle = fg;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, bx + w / 2, y + 1 * u);
  return { x: bx, y: y - h / 2, w, h };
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
