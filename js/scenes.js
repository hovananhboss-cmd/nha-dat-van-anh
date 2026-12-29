// Kịch bản chuyển động: mỗi cảnh điều khiển camera bản đồ + lớp đồ hoạ phía trên
import { bboxOf, haversine, sliceLine, circlePolygon, destPoint, edgeLengths, fmtDist, polygonArea, fmtArea, lineLength, nearestOnLine, tripMinutes, feature, collection } from './geo.js';
import { CATS as CATS0 } from './categories.js';
import { resolveVideoLook } from './video-looks.js';
import {
  ease, clamp, seg, font as baseFont, wrap, shadow, noShadow, plotMarker, poiPin as basePoiPin, poiCard as basePoiCard, pill as basePill, hexA, tint, shade,
  metal, accentInk, medallion, PIN, drawCover, comet, measureCard as baseMeasureCard, cardBox, lookPanel, lookMotif,
} from './overlay.js';
import { drawIcon } from './icons.js';

const ISO_COLORS = { 5: '#2fc98a', 10: '#f0b63a', 15: '#ef7d45' };

// Độ phủ hoàng hôn của nền vệ tinh theo cảnh: cảnh lô đất giữ ảnh thật, cảnh kết nối phủ đậm cho đường sáng nổi lên.
const GRADE = { intro: 0.35, zoomlot: 0, plot: 0.08, road: 0.45, iso: 0.7, scan: 0.75, radar: 0.75, poi: 0.45, overview: 0.7, region: 0.85, 'region-all': 0.85, infra: 0.85, media: 0.5, outro: 0.35 };

const NOPAD = { top: 0, bottom: 0, left: 0, right: 0 };

function lerpPad(a = NOPAD, b = NOPAD, p) {
  const o = {};
  for (const k of ['top', 'bottom', 'left', 'right']) o[k] = (a[k] || 0) + ((b[k] || 0) - (a[k] || 0)) * p;
  return o;
}

function lerpCam(a, b, p, arc = 0) {
  const db = ((((b.bearing - a.bearing) % 360) + 540) % 360) - 180;
  // Tâm khung hình đi theo tỉ lệ zoom (giống flyTo): khi zoom mạnh, điểm đích luôn ở trong khung
  const dz = b.zoom - a.zoom;
  let c = p;
  if (Math.abs(dz) > 0.5) {
    const zl = a.zoom + dz * p;
    const w0 = Math.pow(2, -a.zoom), w1 = Math.pow(2, -b.zoom), w = Math.pow(2, -zl);
    c = clamp((w0 - w) / (w0 - w1));
  }
  return {
    center: [a.center[0] + (b.center[0] - a.center[0]) * c, a.center[1] + (b.center[1] - a.center[1]) * c],
    zoom: a.zoom + (b.zoom - a.zoom) * p - arc * Math.sin(Math.PI * p),
    pitch: a.pitch + (b.pitch - a.pitch) * p,
    bearing: a.bearing + db * p,
    pad: lerpPad(a.pad, b.pad, p),
  };
}

function arcFor(a, b, W) {
  const d = haversine(a.center, b.center);
  const z = Math.min(a.zoom, b.zoom);
  const view = (78271.517 * Math.cos((a.center[1] * Math.PI) / 180) / Math.pow(2, z)) * W;
  const r = d / view;
  return r > 0.6 ? clamp(Math.log2(r) + 0.8, 0, 3) : 0;
}

// ease.inOut có đạo hàm tối đa 3; chừa biên dưới ngưỡng 0,3 zoom/6° pitch mỗi khung 30fps.
function moveDuration(a, b, share = 1, arc = 0) {
  return Math.max(3 * (Math.abs(b.zoom - a.zoom) + Math.PI * Math.abs(arc)) / 8,
    3 * Math.abs(b.pitch - a.pitch) / 160) / share;
}

export function poiSub(poi, speedKmh) {
  const r = poi.route;
  if (!r) return `cách ~${fmtDist(poi.dist)}`;
  const mins = tripMinutes(r, speedKmh);
  return r.road ? `${fmtDist(r.distance)} · ${mins} phút` : `~${fmtDist(r.distance)} · ~${mins} phút`;
}

function splitSentences(text, maxLen = 80) {
  const out = [];
  const parts = String(text || '')
    .split(/\s*\n\s*|(?<=[.!?…])\s+/)
    .map((s) => s.replace(/\s+/g, ' ').trim())
    .filter(Boolean);
  for (const s of parts) {
    if (s.length <= maxLen) { out.push(s); continue; }
    // Câu dài: tách tiếp theo dấu ; : , rồi gộp lại thành các đoạn ngắn
    const bits = s.split(/(?<=[;:,])\s+/);
    let cur = '';
    for (const b of bits) {
      if (cur && (cur + ' ' + b).length > maxLen) { out.push(cur); cur = b; }
      else cur = cur ? cur + ' ' + b : b;
    }
    while (cur.length > maxLen * 1.4) {
      const cut = cur.lastIndexOf(' ', maxLen);
      out.push(cur.slice(0, cut > 0 ? cut : maxLen));
      cur = cur.slice(cut > 0 ? cut + 1 : maxLen);
    }
    if (cur) out.push(cur);
  }
  return out;
}

export function buildTimeline(S) {
  const map = S.stage.map;
  const cw = map.getContainer().clientWidth;
  const chh = map.getContainer().clientHeight;
  const portrait = chh > cw * 1.2;
  const landscape = cw > chh * 1.2;
  const selectedLook = resolveVideoLook(S.opts.videoLook);
  const theme = S.opts.theme || selectedLook.theme;
  const look = { ...selectedLook, theme };
  const font = (ctx, size, weight = 600, role = 'body') => baseFont(ctx, size, weight, look, role);
  const pill = (ctx, x, y, u, text, bg, fg = null, size = 22, align = 'center') =>
    basePill(ctx, x, y, u, text, bg, fg, size, align, look);
  const poiPin = (ctx, x, y, u, cat, scale = 1, opts = {}) => basePoiPin(ctx, x, y, u, cat, scale, look, opts);
  const poiCard = (ctx, x, y, u, cat, title, sub, alpha = 1, opts = {}) =>
    basePoiCard(ctx, x, y, u, cat, title, sub, alpha, { ...opts, look });
  const measureCard = (ctx, u, title, sub, maxW, tag = '') => baseMeasureCard(ctx, u, title, sub, maxW, tag, look);
  const haze = S.haze || '#0a1730'; // màu sương chân trời theo mẫu bản đồ
  const CATS = S.opts.mono ? Object.fromEntries(Object.entries(CATS0).map(([k, v]) => [k, { ...v, color: theme }])) : CATS0;
  const pace = S.opts.pace || 1;
  const center = S.center;
  const plot = S.plot && S.plot.length >= 3 ? S.plot : null;
  const pois = S.pois;
  const minutes = (route) => tripMinutes(route, S.opts.speedKmh);

  // Bố cục theo khung hình
  const L = landscape
    ? {
        plotPad: { top: chh * 0.22, bottom: chh * 0.22, left: cw * 0.1, right: cw * 0.52 },
        fitPad: { top: chh * 0.2, bottom: chh * 0.14, left: cw * 0.08, right: cw * 0.08 },
        info: { x: 0.63, y: 0.16, w: 0.33 },
        subY: 0.9,
        safe: { x0: 0.03, y0: 0.12, x1: 0.97, y1: 0.84 },
      }
    : {
        plotPad: { top: chh * 0.2, bottom: chh * (portrait ? 0.56 : 0.5), left: cw * 0.18, right: cw * 0.18 },
        fitPad: { top: chh * 0.2, bottom: chh * (portrait ? 0.45 : 0.34), left: cw * 0.12, right: cw * 0.12 }, // chừa chỗ thanh thông tin
        info: { x: 0.06, y: 0.62, w: 0.88 },
        subY: portrait ? 0.8 : 0.9,
        safe: { x0: 0.04, y0: 0.11, x1: portrait ? 0.86 : 0.96, y1: portrait ? 0.74 : 0.84 }, // khung dọc: chừa nút TikTok/Reels bên phải
      };

  map.jumpTo({ padding: NOPAD }); // cameraForBounds cần padding = 0
  const fit = (coords, pad, maxZoom = 18.4, bearing = 0) => {
    const b = bboxOf(coords);
    if (b[0][0] === b[1][0] && b[0][1] === b[1][1]) return { center: b[0], zoom: Math.min(17, maxZoom) };
    const c = map.cameraForBounds(b, { padding: pad, maxZoom, bearing });
    if (!c) return { center: center, zoom: 15 };
    const cc = c.center.toArray ? c.center.toArray() : [c.center.lng, c.center.lat];
    return { center: cc, zoom: c.zoom };
  };

  // Camera flycam xoay quanh đúng tâm lô đất, luôn đặt lô đất giữa màn hình
  const plotC = plot ? centroidOf(plot) : center;
  const plotCoords = plot || [center];
  const pc = fit(plotCoords, L.plotPad, plot ? 19 : 17.3);
  const plotPad = NOPAD;
  const zPlot = plot ? Math.min(pc.zoom - 0.5, S.tileZoom >= 19 ? 18.4 : 17.9) : 16.7;
  const camPlot = { center: plotC, zoom: zPlot, pitch: 55, bearing: 0, pad: plotPad };
  const camStart = { center: plotC, zoom: Math.max(10, zPlot - 5.5), pitch: 0, bearing: 0, pad: plotPad };

  // ===== Flycam dẫn đường: camera bám theo đầu đường đang vẽ =====
  const pointAt = (coords, f) => { const part = sliceLine(coords, f); return part[part.length - 1]; };
  // Nối liền hai đầu tuyến: bắt đầu ở mép lô đất (không phải giữa lô), kết thúc ở chân ghim.
  function joinEnds(coords, target) {
    const out = coords.slice();
    if (plot) {
      const start = coords[0], edge = nearestOnLine(start, [...plot, plot[0]]), gap = haversine(start, edge);
      if (gap > 2 && gap < 80) out.unshift(edge);
    }
    const gap = haversine(out[out.length - 1], target);
    if (gap > 2 && gap < 45) out.push(target);
    return out;
  }
  function chase(coords) {
    const len = Math.max(1, lineLength(coords));
    const lat = coords[0][1];
    const viewM = clamp(len * 0.5, 320, 26000);
    const zc = Math.log2((78271.517 * Math.cos((lat * Math.PI) / 180) * cw) / viewM);
    // Giữ hướng Bắc cố định (kiểu Vị Trí Studio): camera chỉ lia theo đầu đường, không xoay
    return { len, zc, cam: (f) => ({ center: pointAt(coords, f), zoom: zc, pitch: 45, bearing: 0, pad: NOPAD }) };
  }
  // Ghép 3 pha: tiếp cận → bám theo đầu đường → lùi ra toàn cảnh đường vừa vẽ
  function chaseCamFn(ch, a0, a1) {
    return function (p) {
      if (p < a0) return lerpCam(this.from, ch.cam(0), ease.inOut(p / a0), arcFor(this.from, ch.cam(0), cw) * 0.4);
      if (p < a1) return ch.cam(ease.inOut((p - a0) / (a1 - a0)));
      return lerpCam(ch.cam(1), this.to, ease.inOut((p - a1) / (1 - a1)));
    };
  }
  function chaseDuration(sc, ch, a0, a1) {
    const first = ch.cam(0), last = ch.cam(1);
    return Math.max(moveDuration(sc.from, first, a0, arcFor(sc.from, first, cw) * 0.4),
      moveDuration(last, sc.to, 1 - a1));
  }

  const scenes = [];
  let cam = camStart;
  const add = (sc) => {
    sc.dur *= pace;
    sc.from = sc.from || cam;
    if (sc.minDur) sc.dur = Math.max(sc.dur, sc.minDur());
    if (sc.to) cam = sc.to;
    scenes.push(sc);
  };

  const roadsSel = S.roads || [];
  const info = S.info || {};
  const placeName = String(S.place || '').trim();
  const clean = S.opts.clean !== false; // video sạch: không tiêu đề, giá, liên hệ, phụ đề
  const areaM2 = S.plotArea || (plot ? polygonArea(plot) : 0);
  const areaText = areaM2 ? fmtArea(areaM2) : (info.area || '');
  // Chiều dài các cạnh: ưu tiên số tính từ X,Y sổ đỏ (khớp số trên sổ)
  const lens = plot ? (S.plotEdges && S.plotEdges.length === plot.length ? S.plotEdges : edgeLengths(plot)) : [];
  const fmtM = (m) => (Math.round(m * 100) / 100).toLocaleString('vi-VN', { maximumFractionDigits: 2 }) + ' m';

  // Camera nhìn thẳng xuống lô đất (zoom sát để thấy rõ ranh và diện tích)
  const hasLot = !!(plot || areaText);
  // Lề vừa đủ cho nhãn cạnh và nhãn diện tích phía trên -> lô đất to, rõ số
  const fz = plot ? fit(plot, { top: chh * 0.24, bottom: chh * 0.16, left: cw * 0.16, right: cw * 0.16 }, 20.5) : { zoom: zPlot + 1 };
  // zoom sâu hơn ảnh vệ tinh hiện có sẽ vỡ hạt (tileZoom: mức nét nhất của khu vực)
  const camTop = { center: plotC, zoom: Math.min(fz.zoom, S.tileZoom ? S.tileZoom + 0.35 : 20.5), pitch: 0, bearing: camPlot.bearing, pad: NOPAD };

  // 1. Mở đầu – lao thẳng từ trên cao xuống lô đất
  add({
    name: 'intro', dur: 4.2, to: hasLot ? camTop : camPlot,
    minDur() { return moveDuration(this.from, { ...this.to, zoom: this.to.zoom + 0.5 }, 0.7); },
    // trôi nhẹ trên cao cho người xem đọc tên khu vực rồi mới lao xuống
    cam(p) {
      const dive = ease.inOut(seg(p, 0.26, 0.98)), c = lerpCam(this.from, this.to, dive);
      return { ...c, zoom: c.zoom + 0.5 * seg(p, 0, 0.6) * (1 - dive) };
    },
    ms(p, lt) { return { plot: seg(p, 0.5, 1), glow: seg(p, 0.5, 1), roads: 0 }; },
    draw(ctx, p, lt, E) {
      if (!plot) drawPlotMarker(ctx, E, lt, seg(p, 0.5, 0.8), clean ? null : 'VỊ TRÍ');
      if (!clean) drawTitle(ctx, E, ease.out(seg(p, 0.1, 0.4)));
      drawPlaceName(ctx, E, p);
      drawLotGlow(ctx, E, lt, ease.out(seg(p, 0.84, 0.97)), { spot: 0.2 * seg(p, 0.86, 1), trace: ease.inOut(seg(p, 0.84, 1)) });
    },
  });

  // 1b. Giữ khung nhìn thẳng xuống: lô đất phát sáng + hiện diện tích lớn
  if (hasLot) {
    add({
      name: 'zoomlot', dur: plot ? 3.8 : 2.2, to: { ...camTop, zoom: camTop.zoom + 0.15 },
      cam(p) { return lerpCam(this.from, this.to, ease.inOut(p)); },
      ms(p, lt) { return { plot: 1, glow: 0.65 + 0.35 * Math.sin(lt * 5), roads: 0 }; },
      draw(ctx, p, lt, E) {
        if (!plot) drawPlotMarker(ctx, E, lt, 1, null);
        drawLotGlow(ctx, E, lt, 1, { spot: 0.2 + 0.24 * ease.inOut(seg(p, 0, 0.25)) });
        // Chỉ hiện chiều dài từng cạnh + diện tích (đã bỏ thẻ THÔNG TIN BẤT ĐỘNG SẢN)
        if (plot) drawDims(ctx, E, ease.inOut(seg(p, 0.08, 0.28)), true);
        drawAreaLabel(ctx, E, ease.out(seg(p, 0.2, 0.38)), true);
      },
    });
  }

  // 2. Flycam bay vòng quanh vị trí + thông tin
  const wallOn = S.stage.plotHeight !== 0; // tuỳ chọn "khối sáng 3D"
  const orbit = [0, 90, 180, 360].includes(+S.opts.orbit) ? +S.opts.orbit : 360;
  // Vào/ra quỹ đạo ngay trong plot: 90°/180° chạm đủ hai cực rồi về Bắc trước ranh cảnh.
  const orbitDur = orbit >= 360 ? 8.4 : orbit >= 180 ? 6.8 : orbit >= 90 ? 5.4 : 4.8;
  const camOrbit = { ...camPlot, pitch: 60, bearing: 0 };
  const cardAt = orbit >= 180 ? 0.3 : 0.08; // để người xem thấy flycam trước khi hiện thẻ thông tin
  add({
    name: 'plot', dur: orbitDur + (roadsSel.length ? 0.8 : 0), to: camOrbit,
    minDur() {
      const zoom = this.from.zoom > zPlot + 0.225 ? zPlot : zPlot + 0.45;
      return moveDuration(this.from, { ...camOrbit, zoom, pitch: 64 }, 0.35) + Math.PI * 0.45 / 8;
    },
    cam(p) {
      const half = orbit / 2;
      const bearing = orbit === 360
        ? 180 * (1 - Math.cos(Math.PI * seg(p, 0.12, 0.95)))
        : p < 0.25 ? -half * ease.inOut(seg(p, 0, 0.25))
        : p < 0.75 ? -half + orbit * ease.inOut(seg(p, 0.25, 0.75))
        : half * (1 - ease.inOut(seg(p, 0.75, 0.95)));
      const orb = {
        center: plotC,
        zoom: zPlot + 0.45 * Math.sin(Math.PI * p),
        pitch: 60 + 4 * Math.sin(Math.PI * p),
        bearing,
        pad: plotPad,
      };
      // Nghiêng/zoom khi vào quỹ đạo; bearing theo hàm riêng để không hụt cực âm.
      const b = ease.inOut(seg(p, 0, 0.35));
      if (b >= 1) return orb;
      const c = lerpCam(this.from, orb, b);
      c.bearing = bearing;
      return c;
    },
    ms(p, lt) { return { plot: 0.6 + 0.4 * Math.sin(lt * 4), glow: 0.6 + 0.4 * Math.sin(lt * 4), roads: ease.out(seg(p, cardAt + 0.1, cardAt + 0.3)) }; },
    draw(ctx, p, lt, E) {
      const rise = ease.inOut(seg(p, 0.02, 0.22));
      drawLotGlow(ctx, E, lt, 1, { spot: 0.44 - 0.16 * rise, wall: wallOn ? rise : 0 });
      if (plot && S.opts.showDims) drawDims(ctx, E, ease.out(seg(p, 0.1, 0.25)));
      if (!plot) drawPlotMarker(ctx, E, lt, 1, clean ? null : 'VỊ TRÍ');
      drawAreaLabel(ctx, E, 1 - ease.out(seg(p, 0, 0.05)), true);
      drawAreaLabel(ctx, E, ease.out(seg(p, 0.08, 0.2)), false);
      if (!clean) drawInfoCard(ctx, E, ease.out(seg(p, cardAt, cardAt + 0.15)), p > 0.94 ? 1 - seg(p, 0.94, 1) : 1);
    },
  });

  // 2b. Đường chính gần nhất: đường dẫn sáng từ lô đất tới điểm gần nhất trên tuyến
  const ROAD_CAT = { color: '#f5b83d', icon: 'road' };
  roadsSel.forEach((rd, i) => {
    const cn = rd.connector;
    if (!cn) return;
    const coords = joinEnds(cn.coords.length >= 2 ? cn.coords : [center, cn.point], cn.point);
    const ctxPts = rd.lines.flat().filter((q) => haversine(q, cn.point) < 450);
    const ch = chase(coords);
    const fr = fit(coords.concat(ctxPts, [center]), L.fitPad, 18.2);
    const to = { ...fr, zoom: fr.zoom - 0.1, pitch: 40, bearing: 0, pad: NOPAD };
    const sub = cn.distance < 25 ? 'Ngay mặt tiền đường' : routeSub(cn);
    add({
      name: 'road', dur: 4, to,
      minDur() { return chaseDuration(this, ch, 0.18, 0.66); },
      cam: chaseCamFn(ch, 0.18, 0.66),
      ms(p) {
        const f = ease.inOut(seg(p, 0.18, 0.66));
        return {
          plot: 1, glow: 0.5, roads: 0.45 + 0.55 * ease.out(seg(p, 0.55, 0.8)),
          routes: collection(f > 0 ? [lineF(sliceLine(coords, f), ROAD_CAT.color, true)] : []),
          routesKey: `road${i}-${Math.round(f * 240)}`,
        };
      },
      draw(ctx, p, lt, E) {
        drawPlotMarker(ctx, E, lt, 1, null);
        const f = ease.inOut(seg(p, 0.18, 0.66));
        if (f > 0 && f < 1) drawComet(ctx, E, coords, f, ROAD_CAT.color, lt);
        const [x, y] = E.project(cn.point);
        poiPin(ctx, x, y, E.u, ROAD_CAT, ease.back(seg(p, 0.66, 0.8)));
        poiCard(ctx, x, y, E.u, ROAD_CAT, rd.name, sub, ease.out(seg(p, 0.7, 0.84)), { bounds: E.safe, place: y < E.H * 0.3 ? 'bottom' : 'top', tag: 'Đường chính' });
        drawHeader(ctx, E, 'ĐƯỜNG CHÍNH GẦN NHẤT', '', 1, true);
      },
    });
  });

  // 3. Vùng thời gian di chuyển
  if (S.iso && S.iso.length) {
    const all = [];
    for (const f of S.iso) flattenCoords(f.geometry.coordinates, all);
    const fi = fit(all, L.fitPad, 16);
    add({
      name: 'iso', dur: 4.6, to: { ...fi, pitch: 0, bearing: 0 },
      minDur() { return moveDuration(this.from, this.to, 0.45, arcFor(this.from, this.to, cw) * 0.3); },
      cam(p) { return lerpCam(this.from, this.to, ease.inOut(seg(p, 0, 0.45)), arcFor(this.from, this.to, cw) * 0.3); },
      ms(p) {
        return { plot: 1, roads: 0.5, iso: { 5: ease.out(seg(p, 0.3, 0.45)), 10: ease.out(seg(p, 0.48, 0.63)), 15: ease.out(seg(p, 0.66, 0.81)) } };
      },
      draw(ctx, p, lt, E) {
        drawPlotMarker(ctx, E, lt, 1, null);
        drawIsoLegend(ctx, E, p);
      },
    });
  }

  // 4. Tiện ích xung quanh
  const doneRoutes = [];
  const scanR = Number.isFinite(S.opts.radius) && S.opts.radius > 0 ? S.opts.radius : 3000;
  // 4a. Radar quét theo bán kính chọn tiện ích: tia quét đi qua tiện ích nào thì tiện ích đó hiện lên
  if (pois.length && S.opts.mode !== 'radar') {
    const fs = fit(circlePolygon(plotC, scanR, 24), portrait ? { top: chh * 0.18, bottom: chh * 0.3, left: cw * 0.05, right: cw * 0.05 } : L.fitPad, 17);
    const wide = { ...fs, pitch: 30, bearing: 0, pad: NOPAD };
    // quét xong thì sà xuống gần lô đất -> cảnh tiện ích đầu không phải zoom gắt
    const to = { center: plotC, zoom: Math.min(fs.zoom + 3.4, 17), pitch: 40, bearing: 0, pad: NOPAD };
    const kx = Math.cos((plotC[1] * Math.PI) / 180);
    const bs = pois.map((x) => ((Math.atan2((x.lngLat[0] - plotC[0]) * kx, x.lngLat[1] - plotC[1]) * 180) / Math.PI + 360) % 360);
    const headAt = (p) => 450 * seg(p, 0.18, 0.74); // 1 vòng + 1/4 vòng
    add({
      name: 'scan', dur: 6.6, to,
      minDur() {
        return Math.max(moveDuration(this.from, wide, 0.2, arcFor(this.from, wide, cw) * 0.3),
          moveDuration(wide, to, 0.24));
      },
      pings: bs.map((b) => 0.18 + (b / 450) * 0.56), // thời điểm (tỉ lệ cảnh) tia quét đi qua từng tiện ích – cho SFX
      cam(p) {
        if (p < 0.76) return lerpCam(this.from, wide, ease.inOut(seg(p, 0, 0.2)), arcFor(this.from, wide, cw) * 0.3);
        return lerpCam(wide, to, ease.inOut(seg(p, 0.76, 1)));
      },
      ms() { return { plot: 1, glow: 0.7, roads: 0.3 }; },
      draw(ctx, p, lt, E) {
        const head = headAt(p), out = 1 - seg(p, 0.76, 0.88);
        drawRadar(ctx, E, lt, ease.out(seg(p, 0.12, 0.24)) * out, scanR, head);
        drawPlotMarker(ctx, E, lt, 1, null);
        drawLabeled(ctx, E, pois.map((x, i) => ({ lngLat: x.lngLat, title: x.name, sub: fmtDist(x.dist), cat: CATS[x.cat], a: ease.out(clamp((head - bs[i]) / 30)) * out })), 0.78);
        drawHeader(ctx, E, 'TIỆN ÍCH XUNG QUANH', `${pois.length} tiện ích trong bán kính ${fmtDist(scanR)}`, ease.out(seg(p, 0.05, 0.2)));
      },
    });
  }
  if (pois.length && S.opts.mode === 'radar') {
    const fr = fit(circlePolygon(plotC, scanR, 24), L.fitPad, 17);
    add({
      name: 'radar', dur: 3 + pois.length * 0.45, to: { ...fr, pitch: 15, bearing: 0 },
      minDur() { return moveDuration(this.from, this.to, 0.3, arcFor(this.from, this.to, cw) * 0.4); },
      cam(p) { return lerpCam(this.from, this.to, ease.inOut(seg(p, 0, 0.3)), arcFor(this.from, this.to, cw) * 0.4); },
      ms(p) {
        const r = scanR * ease.inOut(seg(p, 0.25, 0.85));
        const q = Math.round(r / 5);
        return {
          plot: 1, roads: 0.5,
          radar: r > 1 ? collection([feature('Polygon', [circlePolygon(plotC, r)])]) : null,
          radarKey: 'r' + q,
        };
      },
      draw(ctx, p, lt, E) {
        const r = scanR * ease.inOut(seg(p, 0.25, 0.85));
        drawPlotMarker(ctx, E, lt, 1, null);
        const shown = pois.filter((x) => x.dist <= r);
        drawPoiLabels(ctx, E, shown.map((x) => ({ poi: x, a: 1 })), false, true);
        drawHeader(ctx, E, 'TIỆN ÍCH XUNG QUANH', `${pois.length} tiện ích trong bán kính ${fmtDist(scanR)}`, ease.out(seg(p, 0.05, 0.25)));
      },
    });
  } else {
    pois.forEach((poi, i) => {
      const coords = joinEnds(poi.route ? poi.route.coords : [center, poi.lngLat], poi.lngLat);
      const ch = chase(coords);
      const fp = fit(coords.concat([center, poi.lngLat]), L.fitPad, 17.6);
      const to = { ...fp, zoom: fp.zoom - 0.15, pitch: 40, bearing: 0, pad: NOPAD };
      const color = CATS[poi.cat].color;
      const prev = doneRoutes.slice();
      add({
        name: 'poi', dur: 3.2 + clamp(ch.len / 800, 0.3, 1.8), to,
        minDur() { return chaseDuration(this, ch, 0.14, 0.72); },
        cam: chaseCamFn(ch, 0.14, 0.72),
        ms(p) {
          const f = ease.inOut(seg(p, 0.14, 0.72));
          const q = Math.round(f * 300);
          const features = prev.map((r) => lineF(r.coords, r.color, false));
          if (f > 0) features.push(lineF(sliceLine(coords, f), color, true));
          return { plot: 1, roads: 0.5, routes: collection(features), routesKey: `p${i}-${q}` };
        },
        draw(ctx, p, lt, E) {
          drawPlotMarker(ctx, E, lt, 1, null);
          for (const d of prev) { const [x, y] = E.project(d.poi.lngLat); poiPin(ctx, x, y, E.u, CATS[d.poi.cat], 0.5); }
          const fr = ease.inOut(seg(p, 0.14, 0.72));
          if (fr > 0 && fr < 1) drawComet(ctx, E, coords, fr, color, lt);
          const pop = ease.back(seg(p, 0.7, 0.82));
          const [x, y] = E.project(poi.lngLat);
          poiPin(ctx, x, y, E.u, CATS[poi.cat], pop);
          drawPoiBar(ctx, E, poi, i, pois.length, ease.out(seg(p, 0.03, 0.14)) * (1 - seg(p, 0.95, 1)), fr);
        },
      });
      doneRoutes.push({ coords, color, poi });
    });
  }

  // 5. Toàn cảnh
  if (pois.length) {
    const all = pois.map((x) => x.lngLat).concat([center]);
    // chừa chỗ cho bảng chú giải: dưới (khung dọc) hoặc bên phải (khung ngang/vuông)
    const legFrac = ((92 + 58 * Math.min(pois.length, 10)) / 1080) * (Math.min(cw, chh) / chh);
    const ovPad = !portrait ? { ...L.fitPad, right: cw * (landscape ? 0.42 : 0.55), ...(landscape ? {} : { left: cw * 0.06 }) } : { ...L.fitPad, bottom: chh * (1 - L.safe.y1 + legFrac) + 24 };
    const fo = fit(all, ovPad, 17);
    const to = { ...fo, zoom: fo.zoom - 0.1, pitch: 32, bearing: 0 };
    const to2 = { ...to, zoom: to.zoom + 0.15 };
    const routesFC = collection(doneRoutes.map((r) => lineF(r.coords, r.color, false)));
    add({
      name: 'overview', dur: 4.6, to: to2,
      minDur() { return moveDuration(this.from, to, 0.4, arcFor(this.from, to, cw) * 0.3); },
      cam(p) {
        if (p < 0.4) return lerpCam(this.from, to, ease.inOut(p / 0.4), arcFor(this.from, to, cw) * 0.3);
        return lerpCam(to, to2, (p - 0.4) / 0.6);
      },
      ms() { return { plot: 1, roads: 0.5, routes: routesFC, routesKey: 'all' }; },
      draw(ctx, p, lt, E) {
        drawPlotMarker(ctx, E, lt, 1, null);
        pois.forEach((x, i) => {
          const a = ease.out(seg(p, 0.3 + i * 0.04, 0.45 + i * 0.04));
          const [px, py] = E.project(x.lngLat);
          poiPin(ctx, px, py, E.u * 0.86, CATS[x.cat], ease.back(a), { number: i + 1 }); // số khớp bảng bên dưới
        });
        drawLegend(ctx, E, p);
        drawHeader(ctx, E, 'KẾT NỐI THUẬN TIỆN', `${pois.length} tiện ích quanh khu vực`, ease.out(seg(p, 0.05, 0.25)));
      },
    });
  }

  // 5b. Kết nối vùng: vẽ lần lượt từng điểm mốc, camera bay theo, rồi cảnh tổng
  const lms = (S.landmarks || []).map((l) => (S.opts.mono ? { ...l, color: theme } : l));
  if (lms.length) {
    const lcoords = lms.map((l) => (l.route ? l.route.coords : [center, l.lngLat]));
    const lmItem = (l, a) => ({ lngLat: l.lngLat, title: l.short || l.name, sub: landmarkSub(l), cat: { color: l.color, icon: l.icon }, a });
    lms.forEach((l, i) => {
      const coords = lcoords[i];
      const ch = chase(coords);
      const fr = fit(coords.concat([center]), L.fitPad, 16);
      const to = { ...fr, zoom: fr.zoom - 0.1, pitch: 35, bearing: 0, pad: NOPAD };
      add({
        name: 'region', dur: 3.6 + clamp(ch.len / 12000, 0.6, 2.4), to,
        minDur() { return chaseDuration(this, ch, 0.24, 0.72); },
        cam: chaseCamFn(ch, 0.24, 0.72),
        ms(p) {
          const f = ease.inOut(seg(p, 0.24, 0.72));
          const features = lms.slice(0, i).map((x, k) => lineF(lcoords[k], x.color, false));
          if (f > 0) features.push(lineF(sliceLine(coords, f), l.color, true));
          return { plot: 1, glow: 0.7, roads: 0.3, routes: collection(features), routesKey: `lm${i}-${Math.round(f * 300)}` };
        },
        draw(ctx, p, lt, E) {
          drawPlotMarker(ctx, E, lt, 1, null);
          const f = ease.inOut(seg(p, 0.24, 0.72));
          if (f > 0 && f < 1) drawComet(ctx, E, coords, f, l.color, lt);
          drawLabeled(ctx, E, [lmItem(l, ease.out(seg(p, 0.74, 0.88)))], 1);
          drawHeader(ctx, E, 'KẾT NỐI VÙNG', `${i + 1}/${lms.length}`, 1, true);
        },
      });
    });
    // Cảnh tổng: tất cả điểm mốc
    const all = [center];
    lms.forEach((l, i) => { all.push(l.lngLat); all.push(...lcoords[i].filter((_, k) => k % 8 === 0)); });
    const fa = fit(all, L.fitPad, 15);
    const to = { ...fa, zoom: fa.zoom - 0.15, pitch: 30, bearing: 0, pad: NOPAD };
    const to2 = { ...to, zoom: to.zoom + 0.12 };
    const allRoutes = collection(lms.map((l, i) => lineF(lcoords[i], l.color, false)));
    add({
      name: 'region-all', dur: 3.6, to: to2,
      minDur() { return moveDuration(this.from, to, 0.35, arcFor(this.from, to, cw) * 0.3); },
      cam(p) {
        if (p < 0.35) return lerpCam(this.from, to, ease.inOut(p / 0.35), arcFor(this.from, to, cw) * 0.3);
        return lerpCam(to, to2, (p - 0.35) / 0.65);
      },
      ms() { return { plot: 1, glow: 0.7, roads: 0.3, routes: allRoutes, routesKey: 'lm-all' }; },
      draw(ctx, p, lt, E) {
        drawPlotMarker(ctx, E, lt, 1, null);
        drawLabeled(ctx, E, lms.map((l, i) => lmItem(l, ease.out(seg(p, 0.25 + i * 0.05, 0.4 + i * 0.05)))), 0.92);
        drawHeader(ctx, E, 'KẾT NỐI VÙNG', `${lms.length} điểm mốc quan trọng`, ease.out(seg(p, 0.05, 0.2)));
      },
    });
  }

  // 5c. Hạ tầng giao thông đang thi công gần nhà
  const infra = S.infra || [];
  if (infra.length) {
    const all = [center];
    infra.forEach((f) => { f.segments.forEach(([, l]) => all.push(l[0], l[l.length - 1])); all.push(f.nearest.point); });
    const fi = fit(all, L.fitPad, 14);
    const to = { ...fi, zoom: fi.zoom - 0.1, pitch: 22, bearing: 0 };
    const n = infra.length;
    const kOf = (p, i) => ease.inOut(seg(p, 0.14 + i * (0.5 / n), 0.14 + i * (0.5 / n) + 0.32));
    const lOf = (p, i) => ease.out(seg(p, 0.7 + i * 0.04, 0.84 + i * 0.04));
    add({
      name: 'infra', dur: 3.4 + n * 1.5, to,
      minDur() { return moveDuration(this.from, this.to, 0.2, arcFor(this.from, this.to, cw) * 0.6); },
      cam(p) { return lerpCam(this.from, this.to, ease.inOut(seg(p, 0, 0.2)), arcFor(this.from, this.to, cw) * 0.6); },
      ms(p) {
        const features = [];
        let key = 'inf';
        infra.forEach((f, i) => {
          const k = kOf(p, i);
          key += ',' + Math.round(k * 80);
          for (const [o, l] of f.segments) if (o <= k) features.push({ type: 'Feature', properties: { color: f.color, kind: 'line' }, geometry: { type: 'LineString', coordinates: l } });
          const lk = lOf(p, i);
          if (lk > 0) {
            const q = f.nearest.point;
            const end = [center[0] + (q[0] - center[0]) * lk, center[1] + (q[1] - center[1]) * lk];
            features.push({ type: 'Feature', properties: { color: f.color, kind: 'link' }, geometry: { type: 'LineString', coordinates: [center, end] } });
            key += 'l' + Math.round(lk * 40);
          }
        });
        return { plot: 1, glow: 0.8, roads: 0, infra: collection(features), infraKey: key };
      },
      draw(ctx, p, lt, E) {
        drawPlotMarker(ctx, E, lt, 1, null);
        drawLabeled(ctx, E, infra.map((f, i) => ({
          lngLat: f.nearest.point, title: f.name, sub: `cách ~${fmtDist(f.nearest.dist)}`, cat: { color: f.color, icon: 'cone' },
          a: ease.out(seg(lOf(p, i), 0.85, 1)),
        })), 0.9);
        drawHeader(ctx, E, 'HẠ TẦNG ĐANG THI CÔNG', 'gần khu vực', ease.out(seg(p, 0.04, 0.2)));
      },
    });
  }

  // 6. Hình ảnh / video thực tế
  const media = S.media || [];
  const holdCam = cam;
  media.forEach((m, i) => {
    const prevM = i > 0 ? media[i - 1] : null;
    const dur = m.type === 'video' ? Math.min(m.duration || 4, 6) / pace : 2.7;
    add({
      name: 'media', dur, to: holdCam, media: m,
      cam(p) { return holdCam; },
      ms() { return { plot: 1, roads: 0.5, routesKey: 'all' }; },
      async prepare(lt) {
        if (m.type === 'video') await seekVideo(m.el, Math.min(lt, (m.duration || 0) - 0.05));
      },
      draw(ctx, p, lt, E) {
        const fadeIn = ease.out(seg(lt, 0, 0.35 * pace));
        if (prevM && fadeIn < 1) drawMedia(ctx, E, prevM, 1, 1);
        ctx.save();
        ctx.globalAlpha = fadeIn;
        drawMedia(ctx, E, m, p, i % 2 ? -1 : 1);
        ctx.restore();
        const g = ctx.createLinearGradient(0, E.H * 0.55, 0, E.H);
        g.addColorStop(0, 'rgba(0,0,0,0)');
        g.addColorStop(1, 'rgba(0,0,0,.65)');
        ctx.fillStyle = g;
        ctx.globalAlpha = fadeIn;
        ctx.fillRect(0, E.H * 0.55, E.W, E.H * 0.45);
        ctx.globalAlpha = 1;
        if (!clean) pill(ctx, E.W * 0.06, E.H * 0.13, E.u, m.type === 'video' ? 'VIDEO THỰC TẾ' : 'HÌNH ẢNH THỰC TẾ', null, null, 26, 'left');
        if (info.price && !clean) {
          shadow(ctx, 14 * E.u, 'rgba(0,0,0,.7)');
          textLine(ctx, info.price, E.W * 0.06, E.H * (portrait ? 0.72 : 0.82), { size: 84 * E.u, weight: 800, role: 'number', color: '#ffffff', max: E.W * 0.76 });
          noShadow(ctx);
        }
      },
    });
  });

  // 7. Kết – liên hệ
  const camEnd = { ...camPlot, zoom: camPlot.zoom - 0.1, pitch: 52, bearing: 0, pad: NOPAD };
  add({
    name: 'outro', dur: 4.6, to: camEnd,
    minDur() { return moveDuration(this.from, this.to, 1, arcFor(this.from, this.to, cw) * 0.4); },
    cam(p) { return lerpCam(this.from, this.to, ease.inOut(p), arcFor(this.from, this.to, cw) * 0.4); },
    ms(p, lt) { return { plot: 1, glow: 0.6 + 0.4 * Math.sin(lt * 4), roads: 0.4, routesKey: 'all' }; },
    draw(ctx, p, lt, E) {
      drawPlotMarker(ctx, E, lt, clean && hasLot ? 1 - seg(p, 0.25, 0.4) : 1, null);
      if (clean) {
        const show = ease.out(seg(p, 0.3, 0.55));
        drawLotGlow(ctx, E, lt, show, { spot: 0.18, wall: wallOn ? show : 0 });
        drawClosing(ctx, E, ease.out(seg(p, 0.35, 0.6)));
      }
      else drawOutro(ctx, E, ease.out(seg(p, 0.1, 0.35)));
      if (S.opts.madeWith) drawMadeWith(ctx, E, ease.out(seg(p, 0.5, 0.7)));
    },
  });

  // Tiêu đề chương ở cảnh đầu mỗi phần
  const CHAPTERS = { road: 'Đường chính', scan: 'Tiện ích xung quanh', radar: 'Tiện ích xung quanh', iso: 'Thời gian di chuyển', region: 'Kết nối vùng', infra: 'Hạ tầng giao thông' };
  for (const [n, title] of Object.entries(CHAPTERS)) { const sc = scenes.find((x) => x.name === n); if (sc) sc.chapter = title; }

  const occurrences = new Map();
  for (const sc of scenes) {
    const occurrence = occurrences.get(sc.name) || 0;
    sc.sceneKey = `${sc.name}:${occurrence}`;
    occurrences.set(sc.name, occurrence + 1);
  }
  const narration = new Map();
  const ignoredNarrationKeys = new Set();
  if (S.narration !== undefined && !Array.isArray(S.narration)) throw new TypeError('Lời đọc theo cảnh phải là một danh sách.');
  const hasNarration = !!S.narration?.length;
  for (const item of S.narration || []) {
    if (!item || typeof item.sceneKey !== 'string' || typeof item.text !== 'string' ||
        (item.duration !== undefined && (!Number.isFinite(item.duration) || item.duration < 0))) {
      throw new TypeError('Mỗi lời đọc cần sceneKey, text; duration nếu có phải hữu hạn không âm.');
    }
    const sc = scenes.find(s => s.sceneKey === item.sceneKey);
    // Đổi tiện ích/chế độ có thể bỏ cảnh trước khi app tạo lại lời đọc.
    if (!sc) { ignoredNarrationKeys.add(item.sceneKey); continue; }
    if (narration.has(item.sceneKey)) throw new RangeError(`Trùng lời đọc cho cảnh ${item.sceneKey}`);
    narration.set(item.sceneKey, item);
    if (item.duration !== undefined) sc.dur = Math.max(sc.dur, item.duration + 0.25);
  }

  // Thời lượng & thời điểm bắt đầu
  let total = 0;
  for (const s of scenes) { s.start = total; total += s.dur; }

  // Kéo giãn theo độ dài giọng đọc nếu cần
  const voiceEnd = !hasNarration && S.voiceDuration ? S.voiceDuration + (S.opts.voiceDelay ?? 0.5) + 0.8 : 0;
  if (voiceEnd > total) {
    const k = voiceEnd / total;
    total = 0;
    for (const s of scenes) { s.dur *= k; s.start = total; total += s.dur; }
  }

  // Phụ đề
  const subs = [];
  function addSubs(text, start, end, sceneKey) {
    const sentences = splitSentences(text);
    const chars = sentences.reduce((a, s) => a + s.length + 8, 0);
    let t = start;
    for (const sentence of sentences) {
      const d = ((sentence.length + 8) / chars) * (end - start);
      subs.push({ text: sentence, start: t, end: t + d, ...(sceneKey ? { sceneKey } : {}) });
      t += d;
    }
  }
  if (S.opts.subtitles && !clean && hasNarration) {
    for (const sc of scenes) {
      const item = narration.get(sc.sceneKey);
      if (item) {
        const duration = item.duration ?? Math.max(0, sc.dur - 0.25);
        if (duration > 0) addSubs(item.text, sc.start, sc.start + duration, sc.sceneKey);
      }
    }
  } else if (S.opts.subtitles && !clean && S.script) {
    const sentences = splitSentences(S.script);
    const t0 = S.voiceDuration ? S.opts.voiceDelay ?? 0.5 : 0.4;
    const t1 = S.voiceDuration ? t0 + S.voiceDuration : total - 0.3;
    addSubs(sentences.join('\n'), t0, t1);
  }

  // ===== hàm vẽ dùng chung =====
  const paper = look.material === 'paper';
  const tiltNow = () => Math.max(0.25, Math.cos(((map.getPitch() || 0) * Math.PI) / 180));
  const inkOf = (ctx, color, y0, y1) => accentInk(ctx, look, color, y0, y1);

  // Một dòng chữ: tự co cỡ (tới 62%) rồi mới cắt "…" để luôn nằm trong bề rộng max.
  function textLine(ctx, text, x, y, { size, weight = 700, role = 'body', color = look.ink, align = 'left', max = Infinity, spacing = 0, metalInk = null }) {
    let px = size;
    font(ctx, px, weight, role);
    const w = ctx.measureText(text).width;
    if (w > max) { px = Math.max(size * 0.62, (size * 0.985 * max) / w); font(ctx, px, weight, role); }
    const line = max === Infinity ? String(text) : wrap(ctx, text, max, 1)[0] || '';
    ctx.textAlign = align; ctx.textBaseline = 'alphabetic';
    if (spacing) ctx.letterSpacing = `${spacing.toFixed(2)}px`;
    ctx.fillStyle = metalInk ? inkOf(ctx, metalInk, y - px * 0.76, y + px * 0.04) : color;
    ctx.fillText(line, x, y);
    const width = ctx.measureText(line).width;
    if (spacing) ctx.letterSpacing = '0px';
    return width;
  }

  // Dải tối chuyển mềm để chữ đọc rõ trên ảnh vệ tinh
  function scrim(ctx, E, y0, y1, alpha) {
    const g = ctx.createLinearGradient(0, y0, 0, y1);
    g.addColorStop(0, 'rgba(5,10,22,0)'); g.addColorStop(1, `rgba(5,10,22,${alpha})`);
    ctx.fillStyle = g;
    ctx.fillRect(0, Math.min(y0, y1), E.W, Math.abs(y1 - y0));
  }

  function drawPlotMarker(ctx, E, lt, a, label = 'VỊ TRÍ') {
    if (a <= 0) return;
    const [x, y] = E.project(plotC);
    ctx.save();
    ctx.globalAlpha = a;
    plotMarker(ctx, x, y, E.u, lt, theme, label, look, tiltNow());
    ctx.restore();
  }

  // Diện tích. big: con số lớn đứng riêng phía trên lô; nhỏ: lá cờ cắm từ tâm lô.
  function drawAreaLabel(ctx, E, a, big, lift = 150) {
    if (a <= 0.01 || !areaText) return;
    const u = E.u, [x, y0] = E.project(plotC);
    const top = plot ? Math.min(...plot.map((q) => E.project(q)[1])) : y0 - 40 * u;
    ctx.save();
    ctx.globalAlpha = clamp(a);
    if (big) {
      const y = Math.max(top - (S.opts.showDims === false ? 70 : 128) * u, E.H * 0.16);
      ctx.translate(x, y);
      ctx.scale(0.86 + 0.14 * a, 0.86 + 0.14 * a);
      shadow(ctx, 26 * u, 'rgba(3,8,20,.75)', 8 * u);
      textLine(ctx, areaText, 0, 0, { size: 150 * u * Math.min(1, look.titleScale), weight: 800, role: 'number', align: 'center', max: E.W * 0.8, metalInk: paper ? null : theme, color: '#ffffff' });
      noShadow(ctx);
      ctx.restore();
      return;
    }
    const size = 46 * u;
    font(ctx, size, 800, 'number');
    const w = ctx.measureText(areaText).width + 48 * u, h = 72 * u, y = Math.min(top, y0) - lift * u;
    const stem = ctx.createLinearGradient(0, y, 0, y0);
    stem.addColorStop(0, hexA(theme, 1)); stem.addColorStop(1, hexA(theme, 0.15));
    ctx.strokeStyle = stem; ctx.lineWidth = 3 * u;
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y0); ctx.stroke();
    lookPanel(ctx, x - w / 2, y - h, w, h, u, look);
    textLine(ctx, areaText, x, y - h / 2 + size * 0.33, { size, weight: 800, role: 'number', align: 'center', metalInk: theme });
    ctx.restore();
  }

  // Lô đất: tối phần xung quanh để thấy đúng mảnh đất thật, viền sáng chạy quanh, tường ánh sáng khi bay nghiêng.
  function drawLotGlow(ctx, E, lt, a, { spot = 0, wall = 0, trace = 1 } = {}) {
    if (!plot || a <= 0) return;
    const u = E.u, pts = plot.map((q) => E.project(q));
    const path = () => { pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.closePath(); };
    const sides = pts.map((q, i) => [q, pts[(i + 1) % pts.length]]);
    const length = sides.reduce((sum, [p, q]) => sum + Math.hypot(q[0] - p[0], q[1] - p[1]), 0);
    ctx.save();
    ctx.globalAlpha = a;
    ctx.lineJoin = 'round';
    if (spot > 0) {
      ctx.beginPath(); ctx.rect(0, 0, E.W, E.H); path();
      ctx.fillStyle = `rgba(5,10,22,${spot.toFixed(3)})`; ctx.fill('evenodd');
    }
    const pulse = 0.5 + 0.5 * Math.sin(lt * 3);
    ctx.beginPath(); path(); ctx.fillStyle = hexA(theme, 0.08 + 0.06 * pulse); ctx.fill();
    if (wall > 0) {
      const xs = pts.map((q) => q[0]), ys = pts.map((q) => q[1]);
      const span = Math.max(Math.max(...xs) - Math.min(...xs), (Math.max(...ys) - Math.min(...ys)) * 1.6);
      const h = clamp(span * 0.42, 40 * u, 190 * u) * wall;
      for (const [p, q] of [...sides].sort((m, n) => m[0][1] + m[1][1] - n[0][1] - n[1][1])) {
        const base = Math.max(p[1], q[1]);
        const g = ctx.createLinearGradient(0, base, 0, base - h);
        g.addColorStop(0, hexA(theme, 0.62)); g.addColorStop(0.35, hexA(theme, 0.24)); g.addColorStop(1, hexA(theme, 0));
        ctx.beginPath(); ctx.moveTo(p[0], p[1]); ctx.lineTo(q[0], q[1]); ctx.lineTo(q[0], q[1] - h); ctx.lineTo(p[0], p[1] - h); ctx.closePath();
        ctx.fillStyle = g; ctx.fill();
      }
    }
    if (trace < 1) ctx.setLineDash([Math.max(0.01, length * trace), length]);
    shadow(ctx, 30 * u, hexA(theme, 0.95));
    ctx.beginPath(); path(); ctx.strokeStyle = theme; ctx.lineWidth = 7 * u; ctx.stroke();
    noShadow(ctx);
    ctx.beginPath(); path(); ctx.strokeStyle = tint(theme, 0.75); ctx.lineWidth = 3 * u; ctx.stroke();
    ctx.setLineDash([]);
    if (trace >= 1) {
      ctx.setLineDash([length * 0.1, length * 0.9]); ctx.lineDashOffset = -((lt * 0.22) % 1) * length;
      shadow(ctx, 18 * u, '#ffffff');
      ctx.beginPath(); path(); ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 5 * u; ctx.stroke();
      noShadow(ctx); ctx.setLineDash([]); ctx.lineDashOffset = 0;
      const dot = Math.min(8 * u, length / 60); // lô nhỏ trên khung thì chấm nhỏ theo
      for (const [x, y] of pts) { // mốc góc như trên trích lục
        ctx.beginPath(); ctx.arc(x, y, dot, 0, Math.PI * 2); ctx.fillStyle = '#0a1424'; ctx.fill();
        ctx.strokeStyle = '#ffffff'; ctx.lineWidth = dot * 0.38; ctx.stroke();
      }
    }
    ctx.restore();
  }

  // Kích thước cạnh ghi kiểu bản vẽ: đường gióng, vạch chéo hai đầu, số nằm giữa.
  function drawDims(ctx, E, a, big = false) {
    if (a <= 0 || !plot || plot.length > 8) return;
    const u = E.u, pts = plot.map((q) => E.project(q));
    const cx = pts.reduce((s, q) => s + q[0], 0) / pts.length, cy = pts.reduce((s, q) => s + q[1], 0) / pts.length;
    const off = (big ? 46 : 30) * u, size = (big ? 46 : 30) * u;
    ctx.save();
    ctx.globalAlpha = clamp(a);
    ctx.lineCap = 'butt';
    pts.forEach((p1, i) => {
      const p2 = pts[(i + 1) % pts.length], dx = p2[0] - p1[0], dy = p2[1] - p1[1], len = Math.hypot(dx, dy);
      if (len < (big ? 60 : 78) * u) return;
      let nx = -dy / len, ny = dx / len;
      if (((p1[0] + p2[0]) / 2 - cx) * nx + ((p1[1] + p2[1]) / 2 - cy) * ny < 0) { nx = -nx; ny = -ny; }
      const text = fmtM(lens[i]);
      font(ctx, size, 700, 'number');
      const half = ctx.measureText(text).width / 2 + 10 * u, inside = half * 2 < len * 0.86;
      const mx = (p1[0] + p2[0]) / 2 + nx * off, my = (p1[1] + p2[1]) / 2 + ny * off, tx = dx / len, ty = dy / len;
      const reach = (len / 2) * a;
      ctx.strokeStyle = 'rgba(255,255,255,.92)'; ctx.lineWidth = 2.2 * u;
      shadow(ctx, 6 * u, 'rgba(3,8,20,.9)');
      ctx.beginPath();
      for (const [q, s] of [[p1, -1], [p2, 1]]) {
        ctx.moveTo(q[0] + nx * 14 * u, q[1] + ny * 14 * u); ctx.lineTo(q[0] + nx * (off + 12 * u), q[1] + ny * (off + 12 * u));
        const ex = mx + tx * reach * s, ey = my + ty * reach * s, gap = inside ? Math.min(half, reach) : 0;
        ctx.moveTo(ex, ey); ctx.lineTo(mx + tx * gap * s, my + ty * gap * s);
        ctx.moveTo(ex - (tx - nx) * 9 * u, ey - (ty - ny) * 9 * u); ctx.lineTo(ex + (tx - nx) * 9 * u, ey + (ty - ny) * 9 * u);
      }
      ctx.stroke();
      const shift = inside ? 0 : size * 0.9;
      ctx.translate(mx + nx * shift, my + ny * shift);
      let angle = Math.atan2(dy, dx);
      if (Math.abs(angle) > Math.PI / 2 + 0.01) angle -= Math.sign(angle) * Math.PI;
      ctx.rotate(angle);
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
      ctx.lineWidth = 8 * u; ctx.strokeStyle = 'rgba(5,10,22,.8)'; ctx.strokeText(text, 0, 2 * u);
      noShadow(ctx);
      ctx.fillStyle = '#ffffff'; ctx.fillText(text, 0, 2 * u);
      ctx.rotate(-angle);
      ctx.translate(-mx - nx * shift, -my - ny * shift);
    });
    ctx.restore();
  }

  // Tên khu vực ở cảnh mở đầu: chữ khối ánh kim có vệt sáng lướt qua, toạ độ thật bên dưới.
  function drawPlaceName(ctx, E, p) {
    // hiện sẵn từ khung đầu tiên (mạng xã hội lấy khung này làm ảnh bìa), tan trước khi lô đất hiện rõ
    const a = ease.out(seg(p, -0.09, 0.1)), out = ease.in(seg(p, 0.44, 0.6));
    if (!placeName || a <= 0 || out >= 1) return;
    const u = E.u;
    const [unit, province] = placeName.split(/,\s*(.+)/);
    const m = unit.match(/^(Phường|Xã|Thị trấn|Đặc khu)\s+(.+)$/i);
    const small = m ? m[1].toLocaleUpperCase('vi') : '', big = (m ? m[2] : unit).toLocaleUpperCase('vi');
    ctx.save();
    ctx.globalAlpha = a * (1 - out);
    const veil = ctx.createRadialGradient(E.W / 2, E.H * 0.42, 0, E.W / 2, E.H * 0.42, E.W * 0.75);
    veil.addColorStop(0, 'rgba(5,10,22,.62)'); veil.addColorStop(1, 'rgba(5,10,22,0)');
    ctx.fillStyle = veil; ctx.fillRect(0, 0, E.W, E.H);
    ctx.translate(E.W / 2, E.H * (clean ? 0.42 : 0.56));
    const k = 0.94 + 0.06 * a + 0.1 * p + 0.7 * out;
    ctx.scale(k, k);
    let size = (landscape ? 190 : 250) * u * Math.min(1, look.titleScale);
    font(ctx, size, 800, 'title');
    size *= Math.min(1, (E.W * 0.82) / ctx.measureText(big).width);
    font(ctx, size, 800, 'title');
    const width = ctx.measureText(big).width, depth = Math.max(3, Math.round(size / u / 20));
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    shadow(ctx, 44 * u, 'rgba(2,6,16,.9)', 16 * u);
    ctx.fillStyle = shade(theme, 0.2); ctx.fillText(big, 0, depth * u);
    noShadow(ctx);
    for (let i = depth; i > 0; i--) { ctx.fillStyle = shade(theme, 0.26 + 0.3 * (1 - i / depth)); ctx.fillText(big, 0, i * u); }
    // phong cách nền giấy có màu trầm: chữ trắng, giữ màu ở thành khối cho nổi trên ảnh vệ tinh
    ctx.fillStyle = paper ? '#ffffff' : metal(ctx, theme, -size * 0.42, size * 0.42);
    ctx.fillText(big, 0, 0);
    const sx = -width * 0.8 + width * 1.6 * seg(p, 0.12, 0.42), sweep = ctx.createLinearGradient(sx - size * 0.5, -size * 0.3, sx + size * 0.5, size * 0.3);
    sweep.addColorStop(0, 'rgba(255,255,255,0)'); sweep.addColorStop(0.5, 'rgba(255,255,255,.85)'); sweep.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = sweep; ctx.fillText(big, 0, 0);
    const rule = (y, text, px) => {
      const w = textLine(ctx, text, 0, y, { size: px * u, weight: 600, color: '#ffffff', align: 'center', max: E.W * 0.6, spacing: small === text ? 9 * u : 2 * u }) / 2 + 22 * u;
      ctx.strokeStyle = hexA(theme, 0.9); ctx.lineWidth = 2.5 * u;
      ctx.beginPath();
      for (const s of [-1, 1]) { ctx.moveTo(s * w, y - px * 0.34 * u); ctx.lineTo(s * (w + 84 * u * a), y - px * 0.34 * u); }
      ctx.stroke();
    };
    const box = ctx.measureText(big), top = box.actualBoundingBoxAscent || size * 0.62, bottom = box.actualBoundingBoxDescent || size * 0.5;
    if (small) rule(-top - 26 * u, small, 34);
    if (province) rule(bottom + 64 * u, province, 40);
    const dms = (v, axis) => { const s = Math.round(Math.abs(v) * 3600); return `${Math.floor(s / 3600)}°${String(Math.floor(s / 60) % 60).padStart(2, '0')}′${String(s % 60).padStart(2, '0')}″${axis}`; };
    textLine(ctx, `${dms(center[1], center[1] < 0 ? 'N' : 'B')}  ${dms(center[0], center[0] < 0 ? 'T' : 'Đ')}`, 0, bottom + 118 * u,
      { size: 28 * u, weight: 500, color: 'rgba(219,230,247,.9)', align: 'center', spacing: 2 * u });
    ctx.restore();
  }

  function drawTitle(ctx, E, a) {
    if (a <= 0) return;
    const u = E.u, x = E.W * 0.06, w = E.W * (landscape ? 0.56 : 0.88), size = (landscape ? 62 : 66) * u * look.titleScale;
    const pad = paper ? 32 * u : 0, title = info.title || 'Bất động sản';
    font(ctx, size, 800, 'title');
    const lines = wrap(ctx, title, w - pad * 2, 3), lh = size * 1.14;
    const y = E.H * 0.11, h = 96 * u + lines.length * lh + (info.address ? 56 * u : 20 * u) + pad;
    ctx.save();
    ctx.globalAlpha = a;
    ctx.translate(0, (1 - a) * -26 * u);
    if (paper) lookPanel(ctx, x, y - 24 * u, w, h, u, look);
    else scrim(ctx, E, E.H * 0.5, 0, 0.85);
    let ty = y + 26 * u;
    lookMotif(ctx, x + w - pad - 110 * u, y - 4 * u, 110 * u, 36 * u, u, look, E.t);
    textLine(ctx, (info.tag || 'BÁN').toLocaleUpperCase('vi'), x + pad, ty, { size: 28 * u, weight: 700, spacing: 4 * u, max: w * 0.6, metalInk: theme });
    ty += size + 14 * u;
    if (!paper) shadow(ctx, 18 * u, 'rgba(3,8,20,.8)', 4 * u);
    font(ctx, size, 800, 'title'); ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic'; ctx.fillStyle = look.ink;
    lines.forEach((l, i) => ctx.fillText(l, x + pad, ty + i * lh));
    noShadow(ctx);
    if (info.address) {
      ty += (lines.length - 1) * lh + 58 * u;
      drawIcon(ctx, 'pin', x + pad + 14 * u, ty - 10 * u, 34 * u, paper ? shade(theme, 0.8) : tint(theme, 0.3));
      textLine(ctx, info.address, x + pad + 40 * u, ty, { size: 29 * u, weight: 500, color: look.muted, max: w - pad * 2 - 44 * u });
    }
    ctx.restore();
  }

  function infoRows() {
    const rows = [];
    const area = info.area || (S.plotArea ? areaText : plot ? areaText + ' (đo trên bản đồ)' : '');
    if (area) rows.push(['Diện tích', area]);
    if (info.size) rows.push(['Kích thước', info.size]);
    if (info.rooms) rows.push(['Kết cấu', info.rooms]);
    if (info.direction) rows.push(['Hướng', info.direction]);
    if (info.legal) rows.push(['Pháp lý', info.legal]);
    for (const line of String(info.extra || '').split('\n').map((s) => s.trim()).filter(Boolean).slice(0, 3)) rows.push(['', line]);
    return rows.slice(0, info.price ? 6 : 7);
  }

  function drawInfoCard(ctx, E, a, out = 1) {
    let rows = infoRows();
    if ((!rows.length && !info.price) || a <= 0) return;
    const u = E.u, x = E.W * L.info.x, w = E.W * L.info.w, y = E.H * L.info.y, pad = 36 * u;
    const head = (info.price ? 148 : 78) * u, room = E.H * 0.9 - y - head;
    rows = rows.slice(0, Math.max(1, Math.floor(room / (44 * u)))); // khung vuông thấp: giữ các dòng quan trọng nhất, đủ cỡ để đọc
    const rh = Math.min(66 * u, room / Math.max(1, rows.length));
    ctx.save();
    ctx.globalAlpha = a * out;
    ctx.translate(0, (1 - a) * 50 * u);
    lookPanel(ctx, x, y, w, head + rows.length * rh + 18 * u, u, look);
    lookMotif(ctx, x + w - pad - 90 * u, y + 24 * u, 90 * u, 30 * u, u, look, E.t);
    textLine(ctx, info.price ? 'GIÁ BÁN' : 'THÔNG TIN BẤT ĐỘNG SẢN', x + pad, y + 50 * u, { size: 22 * u, weight: 700, color: look.muted, spacing: 3 * u, max: w * 0.7 });
    if (info.price) textLine(ctx, info.price, x + pad, y + 122 * u, { size: 76 * u * Math.min(1, look.titleScale), weight: 800, role: 'number', max: w - pad * 2, metalInk: theme });
    rows.forEach(([label, value], i) => {
      const show = ease.out(seg(a * (rows.length + 2) - i, 0, 2)), ry = y + head + i * rh;
      ctx.globalAlpha = a * out * show;
      ctx.fillStyle = look.muted; ctx.globalAlpha *= 0.28; ctx.fillRect(x + pad, ry, w - pad * 2, 1.5 * u); ctx.globalAlpha = a * out * show;
      const by = ry + rh * 0.64;
      if (label) {
        const lw = textLine(ctx, label, x + pad, by, { size: 26 * u, weight: 500, color: look.muted });
        textLine(ctx, value, x + w - pad, by, { size: 31 * u, weight: 700, role: 'title', align: 'right', max: w - pad * 2 - lw - 24 * u });
      } else {
        medallion(ctx, x + pad + 9 * u, by - 10 * u, 9 * u, theme, 'pin', look, '');
        textLine(ctx, value, x + pad + 34 * u, by, { size: 28 * u, weight: 600, max: w - pad * 2 - 36 * u });
      }
    });
    ctx.restore();
  }

  // Radar quanh vị trí: vòng mốc khoảng cách + tia quét, nằm trên mặt đất (nghiêng theo camera)
  function drawRadar(ctx, E, lt, a, radarR, head) {
    if (a <= 0.01) return;
    const u = E.u;
    const ring = (r, n = 72) => circlePolygon(plotC, r, n).map((q) => E.project(q));
    const poly = (pts) => { ctx.beginPath(); pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); };
    const [cx, cy] = E.project(plotC), edge = ring(radarR);
    const reach = Math.max(...edge.map(([x, y]) => Math.hypot(x - cx, y - cy)));
    ctx.save();
    ctx.globalAlpha = a;
    ctx.lineJoin = 'round';
    const pool = ctx.createRadialGradient(cx, cy, 0, cx, cy, reach);
    pool.addColorStop(0, hexA(theme, 0.26)); pool.addColorStop(0.6, hexA(theme, 0.07)); pool.addColorStop(1, hexA(theme, 0.02));
    poly(edge); ctx.fillStyle = pool; ctx.fill();
    for (const k of [1 / 3, 2 / 3, 1]) {
      poly(ring(radarR * k)); ctx.closePath();
      if (k < 1) ctx.setLineDash([5 * u, 9 * u]);
      ctx.strokeStyle = hexA(theme, k === 1 ? 0.95 : 0.6);
      ctx.lineWidth = (k === 1 ? 3 : 2) * u;
      ctx.stroke(); ctx.setLineDash([]);
    }
    // tia quét: quạt mờ dần về phía sau
    const SL = 18, SPAN = 64;
    for (let i = 0; i < SL; i++) {
      const b0 = head - SPAN * (i + 1) / SL, b1 = head - SPAN * i / SL;
      const pts = [[cx, cy]];
      for (let s = 0; s <= 3; s++) pts.push(E.project(destPoint(plotC, radarR, b0 + (b1 - b0) * s / 3)));
      poly(pts);
      ctx.closePath();
      ctx.fillStyle = hexA(theme, 0.36 * (1 - i / SL) ** 2);
      ctx.fill();
    }
    const tip = E.project(destPoint(plotC, radarR, head));
    const beam = ctx.createLinearGradient(cx, cy, tip[0], tip[1]);
    beam.addColorStop(0, 'rgba(255,255,255,.2)'); beam.addColorStop(1, 'rgba(255,255,255,1)');
    shadow(ctx, 16 * u, theme);
    ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(tip[0], tip[1]);
    ctx.strokeStyle = beam; ctx.lineWidth = 3 * u; ctx.stroke();
    noShadow(ctx);
    for (const k of [1 / 3, 2 / 3, 1]) {
      const [x, y] = E.project(destPoint(plotC, radarR * k, 180));
      ctx.lineJoin = 'round'; font(ctx, 26 * u, 700, 'number'); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.lineWidth = 7 * u; ctx.strokeStyle = 'rgba(5,10,22,.85)'; ctx.strokeText(fmtDist(radarR * k), x, y);
      ctx.fillStyle = tint(theme, 0.5); ctx.fillText(fmtDist(radarR * k), x, y);
    }
    ctx.restore();
  }

  // Bảng chú giải cảnh toàn cảnh: số trong bảng khớp số trên ghim
  function drawLegend(ctx, E, p) {
    const a = ease.out(seg(p, 0.2, 0.4));
    if (a <= 0.01) return;
    const u = E.u, list = pois.slice(0, 10), rh = 58 * u, head = 70 * u, pad = 30 * u;
    const h = head + list.length * rh + 16 * u;
    const x = landscape ? E.W * 0.6 : portrait ? E.safe.x0 : E.W * 0.52, w = landscape ? E.W * 0.36 : portrait ? E.safe.x1 - E.safe.x0 : E.W * 0.45;
    const y = (!portrait ? E.safe.y0 : E.safe.y1 - h) + (1 - a) * 40 * u;
    ctx.save();
    ctx.globalAlpha = a;
    if (portrait) scrim(ctx, E, y - 180 * u, E.H, 0.75);
    lookPanel(ctx, x, y, w, h, u, look);
    textLine(ctx, `${pois.length} TIỆN ÍCH QUANH LÔ ĐẤT`, x + pad, y + 47 * u, { size: 25 * u, weight: 700, color: look.muted, spacing: 2 * u, max: w - pad * 2 });
    list.forEach((it, i) => {
      const show = ease.out(seg(p, 0.26 + i * 0.03, 0.4 + i * 0.03));
      if (show <= 0) return;
      const ry = y + head + i * rh, cy = ry + rh / 2, cat = CATS[it.cat], d = it.route ? it.route.distance : it.dist, pre = it.route?.road === false || !it.route ? '~' : '';
      ctx.globalAlpha = a * show * 0.2; ctx.fillStyle = look.muted; ctx.fillRect(x + pad, ry, w - pad * 2, 1.5 * u);
      ctx.globalAlpha = a * show;
      medallion(ctx, x + pad + 20 * u, cy, 20 * u, cat.color, cat.icon, look, i + 1);
      let right = x + w - pad;
      if (it.route) right -= textLine(ctx, `${pre}${minutes(it.route)} phút`, right, cy + 10 * u, { size: 27 * u, weight: 600, color: look.muted, align: 'right', role: 'number' }) + 18 * u;
      right -= textLine(ctx, pre + fmtDist(d), right, cy + 10 * u, { size: 31 * u, weight: 700, align: 'right', role: 'number', color: paper ? shade(cat.color, 0.72) : tint(cat.color, 0.5) }) + 18 * u;
      const tx = x + pad + 56 * u;
      textLine(ctx, it.name, tx, cy + 10 * u, { size: 31 * u, weight: 700, role: 'title', max: right - tx });
    });
    ctx.restore();
  }

  // Tiêu đề chương trong 1,8 giây đầu cảnh.
  function drawChapter(ctx, E, title, tt) {
    const k = tt / 1.8;
    if (k <= 0 || k >= 1 || clean) return;
    const u = E.u, inn = ease.out(seg(k, 0, 0.28)), out = ease.in(seg(k, 0.72, 1)), y = E.H * 0.42;
    const number = String(Object.values(CHAPTERS).indexOf(title) + 1).padStart(2, '0');
    ctx.save();
    ctx.globalAlpha = inn * (1 - out);
    const band = ctx.createLinearGradient(0, y - 210 * u, 0, y + 170 * u);
    for (const [o, v] of [[0, 0], [0.5, 0.78], [1, 0]]) band.addColorStop(o, `rgba(5,10,22,${v})`);
    ctx.fillStyle = band; ctx.fillRect(0, y - 210 * u, E.W, 380 * u);
    ctx.translate(E.W / 2, y + (1 - inn) * 26 * u - out * 26 * u);
    textLine(ctx, number, 0, -76 * u, { size: 44 * u, weight: 700, role: 'number', align: 'center', color: tint(theme, 0.4), spacing: 6 * u });
    shadow(ctx, 20 * u, 'rgba(3,8,20,.8)', 6 * u);
    textLine(ctx, title.toLocaleUpperCase('vi'), 0, 16 * u, { size: 96 * u * Math.min(1, look.titleScale), weight: 800, role: 'title', align: 'center', color: '#ffffff', max: E.W * 0.86 });
    noShadow(ctx);
    const lw = 300 * u * inn;
    lookMotif(ctx, -lw / 2, 48 * u, lw, 34 * u, u, look, E.t);
    ctx.restore();
  }

  // Thẻ dưới cho cảnh dẫn đường: loại · tên · quãng đường, kèm vạch tiến độ qua từng tiện ích.
  function drawPoiBar(ctx, E, poi, i, n, a, f) {
    if (a <= 0.01) return;
    const u = E.u, cat = CATS[poi.cat];
    const x = E.safe.x0, w = landscape ? E.W * 0.42 : Math.min(E.safe.x1 - x, E.W * 0.84); // chừa cạnh phải cho nút TikTok/Reels
    const tx = x + 172 * u, tw = w - 172 * u - 34 * u, nameSize = 47 * Math.min(1, look.titleScale);
    // tên dài xuống hai dòng thay vì bị cắt "…"
    font(ctx, nameSize * u, 700, 'title');
    const long = ctx.measureText(poi.name).width > tw * 1.12, small = nameSize * 0.83;
    if (long) font(ctx, small * u, 700, 'title');
    const names = long ? wrap(ctx, poi.name, tw, 2) : [poi.name], extra = (names.length - 1) * 42 * u, h = 214 * u + extra;
    const y = E.safe.y1 - h + (1 - a) * 46 * u, r = poi.route, pre = r && r.road ? '' : '~', total = r ? r.distance : poi.dist;
    ctx.save();
    ctx.globalAlpha = a;
    if (!landscape) scrim(ctx, E, y - 200 * u, E.H, 0.72);
    lookPanel(ctx, x, y, w, h, u, look, { accent: cat.color });
    medallion(ctx, x + 88 * u, y + 94 * u + extra / 2, 56 * u, cat.color, cat.icon, look);
    textLine(ctx, cat.label.toLocaleUpperCase('vi'), tx, y + 48 * u, { size: 22 * u, weight: 700, color: paper ? shade(cat.color, 0.72) : tint(cat.color, 0.5), spacing: 2.5 * u, max: tw * 0.8 });
    names.forEach((name, k) => textLine(ctx, name, tx, y + (long ? 92 + k * 42 : 97) * u, { size: (long ? small : nameSize) * u, weight: 700, role: 'title', max: tw }));
    // số chạy nhanh tới giá trị cuối trong nhịp đầu để người xem kịp đọc
    const count = ease.out(seg(f, 0.02, 0.45)), by = y + 158 * u + extra;
    const dw = textLine(ctx, pre + fmtDist(total * (0.3 + 0.7 * count)), tx, by, { size: 60 * u * Math.min(1, look.titleScale), weight: 800, role: 'number', metalInk: cat.color, max: tw * 0.6 });
    if (r) {
      const mw = textLine(ctx, `${pre}${minutes(r)} phút`, tx + dw + 26 * u, by, { size: 36 * u, weight: 600, role: 'number', color: look.muted, max: tw - dw - 30 * u });
      const vx = tx + dw + mw + 52 * u, room = tx + tw - vx;
      if (r.via && r.via !== poi.name && room > 150 * u) textLine(ctx, `qua ${r.via.replace(/^Đường (?=\D)/, 'đường ')}`, vx, by, { size: 28 * u, weight: 500, color: look.muted, max: room });
    }
    const gap = 7 * u, bw = (w - 68 * u - gap * (n - 1)) / n;
    for (let k = 0; k < n; k++) {
      const bx = x + 34 * u + k * (bw + gap);
      ctx.globalAlpha = a * 0.3; ctx.fillStyle = look.muted; ctx.fillRect(bx, y + h - 28 * u, bw, 5 * u);
      ctx.globalAlpha = a;
      if (k <= i) { ctx.fillStyle = paper ? cat.color : tint(cat.color, 0.25); ctx.fillRect(bx, y + h - 28 * u, bw * (k < i ? 1 : clamp(f)), 5 * u); }
    }
    ctx.restore();
  }

  function drawIsoLegend(ctx, E, p) {
    const u = E.u;
    drawHeader(ctx, E, 'THỜI GIAN DI CHUYỂN', `bằng ${S.opts.isoLabel || 'xe máy'} từ vị trí`, ease.out(seg(p, 0.05, 0.25)));
    const w = 220 * u, gap = 16 * u, y = E.H * (portrait ? 0.64 : 0.78);
    [[5, 0.3], [10, 0.48], [15, 0.66]].forEach(([m, s], i) => {
      const a = ease.out(seg(p, s, s + 0.12));
      if (a <= 0) return;
      const x = E.safe.x0 + i * (w + gap);
      ctx.save();
      ctx.globalAlpha = a;
      ctx.translate(0, (1 - a) * 24 * u);
      lookPanel(ctx, x, y, w, 128 * u, u, look, { accent: ISO_COLORS[m] });
      const nw = textLine(ctx, String(m), x + 26 * u, y + 90 * u, { size: 84 * u * Math.min(1, look.titleScale), weight: 800, role: 'number', metalInk: ISO_COLORS[m] });
      textLine(ctx, 'phút', x + 38 * u + nw, y + 90 * u, { size: 32 * u, weight: 600, color: look.muted });
      ctx.restore();
    });
  }

  function drawHeader(ctx, E, title, sub, a = 1, compact = false) {
    a *= E.headerIn ?? 1;
    if (a <= 0 || clean) return; // video sạch: không tiêu đề chữ
    const u = E.u, x = E.W * 0.06, y = E.H * 0.11, size = (compact ? 34 : 42) * u * Math.min(1, look.titleScale);
    ctx.save();
    ctx.globalAlpha = a;
    font(ctx, size, 700, 'title');
    let w = ctx.measureText(title).width;
    if (sub) { font(ctx, 25 * u, 500); w = Math.max(w, ctx.measureText(sub).width); }
    w = Math.min(E.W * 0.88, w + 60 * u);
    const h = size + (sub ? 78 : 40) * u;
    lookPanel(ctx, x, y - 10 * u, w, h, u, look);
    textLine(ctx, title, x + 30 * u, y + size * 0.82 + 10 * u, { size, weight: 700, role: 'title', max: w - 56 * u });
    if (sub) textLine(ctx, sub, x + 30 * u, y + size + 42 * u, { size: 25 * u, weight: 500, color: look.muted, max: w - 56 * u });
    ctx.restore();
  }

  function drawPoiLabels(ctx, E, items, compact, withSub) {
    drawLabeled(ctx, E, items.map((it) => ({
      lngLat: it.poi.lngLat, title: it.poi.name, cat: CATS[it.poi.cat], a: it.a,
      sub: withSub ? `cách ${fmtDist(it.poi.dist)}` : compact ? (it.poi.route ? fmtDist(it.poi.route.distance) : fmtDist(it.poi.dist)) : '',
    })), compact ? 0.8 : 0.88);
  }

  // Vẽ ghim + thẻ tên, tự chọn vị trí thẻ để không chồng lên nhau / ra ngoài khung
  function drawLabeled(ctx, E, items, scale = 0.9) {
    const uu = E.u * scale, tilt = tiltNow();
    const pinBox = ([x, y], k) => ({ x: x - PIN.r * k, y: y - (PIN.lift + PIN.r) * k, w: 2 * PIN.r * k, h: (PIN.lift + PIN.r + 12) * k });
    const placed = [pinBox(E.project(plotC), E.u)];
    const positions = items.map((it) => ({ ...it, xy: E.project(it.lngLat) })).sort((m, n) => m.xy[1] - n.xy[1]); // ghim gần che ghim xa
    for (const it of positions) if (it.a > 0.01) poiPin(ctx, it.xy[0], it.xy[1], uu, it.cat, ease.back(Math.min(1, it.a)), { tilt });
    // thẻ không được che ghim của tiện ích khác
    for (const it of positions) if (it.a > 0.01) placed.push(pinBox(it.xy, uu));
    for (const it of positions) {
      if (it.a <= 0.01) continue;
      const [x, y] = it.xy;
      const tag = it.tag ? it.tag.toLocaleUpperCase('vi') : '';
      const m = measureCard(ctx, uu, it.title, it.sub, 340 * E.u, tag);
      let ok = null, best = null, bestCost = Infinity;
      for (const place of ['top', 'right', 'left', 'bottom', 'tr', 'tl', 'br', 'bl']) {
        const box = cardBox(x, y, uu, m, place);
        const sf = E.safe;
        if (box.x < sf.x0 || box.y < sf.y0 || box.x + box.w > sf.x1 || box.y + box.h > sf.y1) continue;
        const cost = placed.reduce((acc, b) => acc + overlapArea(b, box), 0);
        if (cost === 0) { ok = place; placed.push(box); break; }
        if (cost < bestCost) { bestCost = cost; best = [place, box]; }
      }
      // Không có chỗ trống hoàn toàn: chọn vị trí bị che ít nhất (nếu che < 8% thẻ), còn lại chỉ hiện ghim
      if (!ok && best && bestCost < 0.08 * best[1].w * best[1].h) { ok = best[0]; placed.push(best[1]); }
      if (ok) poiCard(ctx, x, y, uu, it.cat, it.title, it.sub, it.a, { place: ok, maxW: 340 * E.u, tag: it.tag });
    }
  }

  function drawComet(ctx, E, coords, f, color, lt) {
    const part = sliceLine(coords, f);
    const [x, y] = E.project(part[part.length - 1]);
    comet(ctx, x, y, E.u, color, lt, tiltNow());
  }

  function routeSub(r) {
    return `${r.road ? '' : '~'}${fmtDist(r.distance)} · ${fmtMins(minutes(r))}`;
  }

  function landmarkSub(l) {
    // điểm xa luôn đi ô tô, dùng thời gian thật của tuyến chứ không theo tốc độ tự đặt
    return l.route ? `${l.route.road ? '' : '~'}${fmtDist(l.route.distance)} · ${fmtMins(tripMinutes(l.route))}` : `~${fmtDist(haversine(center, l.lngLat) * 1.3)}`;
  }

  function drawMedia(ctx, E, m, p, dir) {
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, E.W, E.H);
    if (m.type === 'video') drawCover(ctx, m.el, E.W, E.H, 1, 0, 0);
    else drawCover(ctx, m.el, E.W, E.H, 1.02 + 0.1 * p, dir * (p - 0.5) * 0.8, 0);
  }

  // Kết của video sạch: lô đất sáng ở giữa, diện tích và địa danh chốt phía dưới
  function drawClosing(ctx, E, a) {
    if (a <= 0) return;
    const u = E.u, cx = E.W / 2, max = E.W * 0.84;
    const [unit, province] = (placeName || '').split(/,\s*(.+)/);
    if (!areaText && !unit) return;
    ctx.save();
    ctx.globalAlpha = a;
    scrim(ctx, E, E.H * 0.5, E.H, 0.86);
    // Khung ngang thấp: nâng cả khối lên để chừa chỗ cho dòng ghi công của trang.
    let y = E.H * (landscape ? 0.8 : 0.74) + (1 - a) * 40 * u - (landscape && S.opts.madeWith ? 40 * u : 0);
    if (areaText) { shadow(ctx, 30 * u, 'rgba(2,6,16,.8)', 10 * u); textLine(ctx, areaText, cx, y, { size: 150 * u * Math.min(1, look.titleScale), weight: 800, role: 'number', metalInk: theme, align: 'center', max }); noShadow(ctx); y += 78 * u; }
    if (unit) { textLine(ctx, unit, cx, y, { size: 54 * u * Math.min(1, look.titleScale), weight: 700, role: 'title', color: '#ffffff', align: 'center', max }); y += 48 * u; }
    if (province) textLine(ctx, province, cx, y, { size: 30 * u, weight: 500, color: 'rgba(219,230,247,.92)', align: 'center', max, spacing: 2 * u });
    const w = 150 * u * a, ry = y + 30 * u;
    ctx.fillStyle = theme; ctx.fillRect(cx - w, ry, w * 2, 3 * u);
    ctx.restore();
  }

  function drawMadeWith(ctx, E, a) {
    if (a <= 0) return;
    const u = E.u;
    ctx.save();
    ctx.globalAlpha = a;
    shadow(ctx, 12 * u, 'rgba(2,6,16,.9)', 2 * u);
    textLine(ctx, 'Tạo bằng nhadatgiare.net', E.W / 2, E.H - (E.H > E.W * 1.2 ? 150 : 44) * u, { size: 28 * u, weight: 600, color: 'rgba(255,255,255,.92)', align: 'center', max: E.W * 0.8 });
    ctx.restore();
  }

  function drawOutro(ctx, E, a) {
    if (a <= 0) return;
    const u = E.u, w = Math.min(E.W * 0.86, 1000 * u), cx = E.W / 2, max = w - 80 * u;
    const lines = [];
    const row = (text, gap, opts) => lines.push({ text, gap, opts });
    row('LIÊN HỆ XEM NHÀ', 70, { size: 30 * u, weight: 700, color: look.muted, spacing: 5 * u });
    if (info.agent) row(info.agent, 74, { size: 50 * u, weight: 700, role: 'title' });
    if (info.phone) {
      row(info.phone, 142, { size: 138 * u * Math.min(1, look.titleScale), weight: 800, role: 'number', metalInk: theme });
      row('Gọi điện hoặc nhắn Zalo', 58, { size: 30 * u, weight: 500, color: look.muted });
    }
    if (info.price) row(info.price, 86, { size: 58 * u, weight: 700, role: 'number' });
    if (info.title) row(info.title, 54, { size: 32 * u, weight: 500, color: look.muted });
    const h = lines.reduce((sum, l) => sum + l.gap * u, 0) + 90 * u, y = (E.H - h) * 0.42;
    ctx.save();
    ctx.globalAlpha = a;
    ctx.fillStyle = 'rgba(5,10,22,.62)'; ctx.fillRect(0, 0, E.W, E.H);
    ctx.translate(0, (1 - a) * 40 * u);
    lookPanel(ctx, cx - w / 2, y, w, h, u, look);
    lookMotif(ctx, cx - 110 * u, y + 28 * u, 220 * u, 26 * u, u, look, E.t);
    let ty = y + 42 * u;
    for (const l of lines) { ty += l.gap * u; textLine(ctx, l.text, cx, ty, { ...l.opts, align: 'center', max }); }
    ctx.restore();
  }

  function drawGlobal(ctx, E, t, scene) {
    const u = E.u;
    // Thẻ môi giới góc trên
    if (!clean && scene.name !== 'outro' && (info.agent || info.phone)) {
      pill(ctx, E.W * 0.06, E.H * 0.055, u, [info.agent, info.phone].filter(Boolean).join(' · '), null, null, 26, 'left');
    }
    // Phụ đề
    const sub = subs.find((s) => t >= s.start && t < s.end);
    if (sub && !clean && (narration.size || scene.name !== 'outro')) {
      font(ctx, 38 * u, 700);
      const lines = wrap(ctx, sub.text, E.W * 0.84, 3), lh = 52 * u;
      const lift = S.opts.madeWith && scene.name === 'outro' && E.H <= E.W * 1.2 ? 60 * u : 0; // chừa chỗ cho dòng ghi công
      const y0 = E.H * L.subY - (lines.length * lh) / 2 - lift;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.lineJoin = 'round';
      lines.forEach((l, i) => {
        ctx.lineWidth = 10 * u;
        ctx.strokeStyle = 'rgba(5,10,22,.85)';
        ctx.strokeText(l, E.W / 2, y0 + i * lh);
        ctx.fillStyle = '#fff';
        ctx.fillText(l, E.W / 2, y0 + i * lh);
      });
    }
    // Ghi công bản đồ (bắt buộc theo giấy phép)
    font(ctx, 15 * u, 500);
    ctx.textAlign = 'right';
    ctx.textBaseline = 'bottom';
    ctx.fillStyle = 'rgba(255,255,255,.8)';
    ctx.lineWidth = 3 * u;
    ctx.strokeStyle = 'rgba(5,10,22,.6)';
    ctx.strokeText(S.credit, E.W - 14 * u, E.H - 10 * u);
    ctx.fillText(S.credit, E.W - 14 * u, E.H - 10 * u);
  }

  function locate(t) {
    t = clamp(t, 0, total - 1e-6);
    let s = scenes[scenes.length - 1];
    for (const sc of scenes) if (t >= sc.start && t < sc.start + sc.dur) { s = sc; break; }
    const lt = t - s.start;
    return { s, lt, p: clamp(lt / s.dur) };
  }

  return {
    duration: total,
    scenes,
    subs,
    ignoredNarrationKeys: [...ignoredNarrationKeys],
    // Đặt camera và lớp bản đồ cho thời điểm t
    applyMap(t) {
      const { s, p, lt } = locate(t);
      const c = s.cam(p);
      map.jumpTo({ center: c.center, zoom: c.zoom, pitch: c.pitch, bearing: c.bearing, padding: c.pad || NOPAD });
      const ms = s.ms(p, lt) || {};
      if (!('routesKey' in ms)) { ms.routesKey = 'none'; ms.routes = null; }
      if (ms.routesKey === 'all') ms.routes = collection(doneRoutes.map((r) => lineF(r.coords, r.color, false)));
      if (!('radarKey' in ms)) { ms.radarKey = 'none'; ms.radar = null; }
      if (!('infraKey' in ms)) { ms.infraKey = 'none'; ms.infra = null; }
      // tên đường chỉ hiện khi camera giữ hướng Bắc: mờ đi lúc flycam bắt đầu xoay, hiện lại 1 giây sau khi bay xong
      const orb = scenes.find((x) => x.name === 'plot');
      if (orb) {
        const end = orb.start + orb.dur;
        ms.labels = s === orb ? 1 - seg(p, 0, 0.12) : t >= end ? clamp(t - end) : 1;
      }
      const before = scenes[scenes.indexOf(s) - 1], target = GRADE[s.name] ?? 0.5;
      const g0 = before ? GRADE[before.name] ?? 0.5 : target;
      ms.grade = g0 + (target - g0) * ease.inOut(seg(lt, 0, Math.min(1.4, s.dur)));
      S.stage.apply(ms);
    },
    async prepare(t) {
      const { s, lt } = locate(t);
      if (s.prepare) await s.prepare(lt);
    },
    // Vẽ lớp đồ hoạ (W,H: kích thước pixel của canvas đích)
    drawOverlay(ctx, W, H, t) {
      const { s, p, lt } = locate(t);
      const sx = W / cw, sy = H / chh;
      const E = {
        W, H, u: Math.min(W, H) / 1080, t,
        safe: { x0: L.safe.x0 * W, y0: L.safe.y0 * H, x1: L.safe.x1 * W, y1: L.safe.y1 * H },
        project: (ll) => { const pt = map.project(ll); return [pt.x * sx, pt.y * sy]; },
      };
      const vg = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.5, W / 2, H / 2, Math.hypot(W, H) / 2);
      vg.addColorStop(0, 'rgba(4,9,20,0)');
      vg.addColorStop(1, 'rgba(4,9,20,.5)');
      ctx.fillStyle = vg;
      ctx.fillRect(0, 0, W, H);
      // sương chân trời: camera càng nghiêng, mép trên càng mờ như không khí xa (theo pitch khung hiện tại)
      const hz = clamp((map.getPitch() - 25) / 35);
      if (hz > 0) {
        const hg = ctx.createLinearGradient(0, 0, 0, H * 0.42);
        hg.addColorStop(0, hexA(haze, 0.85 * hz));
        hg.addColorStop(0.45, hexA(haze, 0.4 * hz));
        hg.addColorStop(1, hexA(haze, 0));
        ctx.fillStyle = hg;
        ctx.fillRect(0, 0, W, H * 0.42);
      }
      ctx.save();
      E.headerIn = s.chapter && !clean ? seg(t - s.start, 1.3, 1.8) : 1; // chờ tiêu đề chương tan rồi mới hiện đầu mục
      s.draw(ctx, p, lt, E);
      ctx.restore();
      if (s.chapter) { ctx.save(); drawChapter(ctx, E, s.chapter, t - s.start); ctx.restore(); }
      ctx.save();
      drawGlobal(ctx, E, t, s);
      ctx.restore();
    },
  };
}

function overlapArea(a, b) {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
}

function fmtMins(m) {
  if (m < 60) return `${m} phút`;
  const h = Math.floor(m / 60), r = m % 60;
  return r ? `${h} giờ ${r} phút` : `${h} giờ`;
}

function lineF(coords, color, active) {
  return { type: 'Feature', properties: { color, active }, geometry: { type: 'LineString', coordinates: coords } };
}

function centroidOf(poly) {
  let x = 0, y = 0;
  for (const p of poly) { x += p[0]; y += p[1]; }
  return [x / poly.length, y / poly.length];
}

function flattenCoords(c, out) {
  if (typeof c[0] === 'number') out.push(c);
  else for (const x of c) flattenCoords(x, out);
}

function seekVideo(v, t) {
  return new Promise((resolve) => {
    if (Math.abs(v.currentTime - t) < 0.001 && v.readyState >= 2) return resolve();
    const done = () => { v.removeEventListener('seeked', done); resolve(); };
    v.addEventListener('seeked', done);
    v.currentTime = Math.max(0, t);
    setTimeout(done, 2000);
  });
}
