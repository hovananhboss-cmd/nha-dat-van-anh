// Bộ định tuyến: tìm đường theo đúng phương tiện, chọn tuyến dễ đi, dừng đúng lối vào.
// Nguồn: Valhalla (FOSSGIS, dữ liệu OpenStreetMap) → OSRM dự phòng → đường chim bay ước tính.
import { haversine, lineLength, nearestOnLine, pointToLineDist, insideArea, areaDistance, USUAL_KMH } from './geo.js';

const VALHALLA = 'https://valhalla1.openstreetmap.de/';
const OSRM = 'https://router.project-osrm.org/route/v1/driving/';
export const TRAVEL_MODES = { motor_scooter: 'xe máy', auto: 'ô tô', bicycle: 'xe đạp', pedestrian: 'đi bộ' };

const TURN_COST = 12; // giây phạt mỗi lần rẽ: tuyến ít rẽ dễ nhìn trên video và dễ đi thật hơn
const MAX_DETOUR = 1.12; // không đổi sang tuyến dễ đi hơn nếu dài quá 12% so với tuyến ngắn nhất
const GATE_DEPTH = 15; // mét vào trong ranh mới tính là đã vào khu (đường chạy sát ranh thì chưa)
const ROAD_TOUCH = 14; // mét: coi như đã chạm đường chính
// OSRM tính như đường vắng (39–54 km/h trong phố); đo 6 tuyến ở TP.HCM và Bình Dương thì Valhalla lâu hơn 1,9–2,2 lần
const OSRM_TRAFFIC = 2;

const runtime = { timeoutMs: 10000, minIntervalMs: 1100, retryAfterMs: 60000, now: () => Date.now(), sleep: (ms) => new Promise((r) => setTimeout(r, ms)) };
const cache = new Map();
let queue = Promise.resolve(), lastAt = -Infinity, valhallaOffUntil = -Infinity;

// Chỉ dùng để kiểm thử offline, không ảnh hưởng cấu hình chạy thật.
export function __setRouteTestConfig(overrides = {}) {
  const previous = { ...runtime };
  Object.assign(runtime, overrides);
  return () => Object.assign(runtime, previous);
}
export function __resetRouteStateForTests() {
  cache.clear();
  queue = Promise.resolve(); lastAt = -Infinity; valhallaOffUntil = -Infinity;
}

// ---------- gọi máy chủ ----------
async function requestJSON(name, url, options = {}) {
  const wait = runtime.minIntervalMs - (runtime.now() - lastAt); // máy chủ cộng đồng: tối đa 1 yêu cầu/giây
  if (wait > 0) await runtime.sleep(wait);
  lastAt = runtime.now();
  const ctl = new AbortController();
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => { ctl.abort(); reject(new Error(`${name} quá thời gian ${runtime.timeoutMs} ms`)); }, runtime.timeoutMs);
  });
  try {
    const res = await Promise.race([fetch(url, { ...options, signal: ctl.signal }), timeout]);
    if (!res.ok) throw Object.assign(new Error(`${name} HTTP ${res.status}`), { status: res.status });
    return await Promise.race([res.json(), timeout]);
  } finally { clearTimeout(timer); }
}

async function valhalla(path, body) {
  if (runtime.now() < valhallaOffUntil) throw new Error('Valhalla đang tạm nghỉ');
  try {
    return await requestJSON('Valhalla', VALHALLA + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  } catch (error) {
    // 400 = điểm này không có đường, các điểm khác vẫn hỏi được; lỗi khác thì nghỉ một lúc, khỏi bắt người dùng chờ từng điểm
    if (error.status !== 400) valhallaOffUntil = runtime.now() + runtime.retryAfterMs;
    throw error;
  }
}

const spot = ([lon, lat]) => ({ lat, lon });

export function decodeShape(text) {
  const out = [];
  let i = 0, lat = 0, lon = 0;
  const next = () => {
    let value = 0, shift = 0, byte;
    do { byte = text.charCodeAt(i++) - 63; value |= (byte & 31) << shift; shift += 5; } while (byte >= 32);
    return value & 1 ? ~(value >> 1) : value >> 1;
  };
  while (i < text.length) { lat += next(); lon += next(); out.push([lon / 1e6, lat / 1e6]); }
  return out;
}

// Ưu tiên tên người dân quen gọi hơn số hiệu: "Đại lộ Bình Dương" thay vì "QL.13"
const ROAD_CODE = /^(QL|ĐT|DT|TL|HL|CT|AH)[\s.]*\d/i;
export const streetName = (names) => (names || []).find((n) => !ROAD_CODE.test(n)) || (names || [])[0] || '';

function tripToRoute(trip) {
  const leg = trip.legs[0], coords = decodeShape(leg.shape);
  if (coords.length < 2) throw new Error('Valhalla trả tuyến rỗng');
  const steps = (leg.maneuvers || []).map((m) => ({ name: streetName(m.street_names), from: m.begin_shape_index, to: m.end_shape_index }));
  return { coords, distance: trip.summary.length * 1000, duration: trip.summary.time, steps, road: true, source: 'Valhalla' };
}

// Tuyến "tự nhiên" nhất: nhanh, ít rẽ, và không dài hơn hẳn tuyến ngắn nhất.
export function pickRoute(routes) {
  const shortest = Math.min(...routes.map((r) => r.distance));
  const score = (r) => r.duration + TURN_COST * Math.max(0, r.steps.length - 2);
  return routes.filter((r) => r.distance <= shortest * MAX_DETOUR).reduce((best, r) => (score(r) < score(best) ? r : best));
}

// ---------- cắt gọn tuyến ----------
// Đi dọc tuyến từng 4 m, dừng ở điểm đầu tiên thoả điều kiện; quãng đường và thời gian giảm theo tỉ lệ.
export function clipRoute(route, reached) {
  const { coords } = route, total = lineLength(coords);
  let gone = 0;
  for (let i = 0; i < coords.length - 1; i++) {
    const a = coords[i], b = coords[i + 1], len = haversine(a, b), n = Math.max(1, Math.ceil(len / 4));
    for (let k = 0; k < n; k++) {
      const f = k / n, q = [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
      if (!reached(q)) continue;
      const done = gone + len * f, ratio = total ? done / total : 0;
      if (done < 5) return route; // xuất phát đã ở trong khu / trên đường đó: giữ nguyên
      return {
        ...route, coords: k ? [...coords.slice(0, i + 1), q] : coords.slice(0, i + 1),
        distance: route.distance * ratio, duration: route.duration * ratio,
        steps: (route.steps || []).filter((s) => s.from <= i).map((s) => ({ ...s, to: Math.min(s.to, i + 1) })), clipped: true,
      };
    }
    gone += len;
  }
  return route;
}

// Tên con đường đi dài nhất trên tuyến, để ghi "qua Đại lộ Tự Do". Đoạn quá ngắn thì không đáng nêu.
export function mainStreet({ coords, steps = [], distance }) {
  const length = new Map();
  for (const s of steps) if (s.name) length.set(s.name, (length.get(s.name) || 0) + lineLength(coords.slice(s.from, s.to + 1)));
  const [name, metres] = [...length].sort((a, b) => b[1] - a[1])[0] || ['', 0];
  return metres >= Math.max(120, distance * 0.25) ? name : '';
}

function finish({ steps, ...route }) { return { ...route, via: mainStreet({ steps, ...route }) }; }

// ---------- tìm đường ----------
const usualTime = (metres, mode) => metres / (USUAL_KMH[mode] / 3.6);

function guess(a, b, mode, error) {
  const detail = error?.message || String(error || 'lỗi không xác định');
  const warning = `Không lấy được đường đi Valhalla/OSRM (${detail}); đang dùng khoảng cách ước tính.`;
  console.warn(warning);
  const distance = haversine(a, b) * 1.3;
  return { coords: [a, b], distance, duration: usualTime(distance, mode), road: false, via: '', warning, error: detail };
}

async function plan(a, b, { mode, alternates, reached }) {
  const trim = (route) => (reached ? clipRoute(route, reached) : route); // cắt trước rồi mới so: khu rộng có nhiều lối vào
  try {
    const j = await valhalla('route', { locations: [spot(a), spot(b)], costing: mode, alternates, units: 'kilometers' });
    return finish(pickRoute([j.trip, ...(j.alternates || []).map((x) => x.trip)].map(tripToRoute).map(trim)));
  } catch (error) { console.warn('Chuyển sang nguồn đường dự phòng:', error.message); }
  try {
    const j = await requestJSON('OSRM', `${OSRM}${a.join(',')};${b.join(',')}?overview=full&geometries=geojson`);
    const r = j.routes && j.routes[0];
    if (!r || !Array.isArray(r.geometry?.coordinates) || r.geometry.coordinates.length < 2) throw new Error('OSRM không có tuyến đường');
    // OSRM công cộng chỉ có ô tô: đi xe đạp, đi bộ thì tính theo tốc độ thường gặp
    const duration = mode === 'bicycle' || mode === 'pedestrian' ? usualTime(r.distance, mode) : r.duration * OSRM_TRAFFIC;
    return finish(trim({ coords: r.geometry.coordinates, distance: r.distance, duration, steps: [], road: true, source: 'OSRM' }));
  } catch (error) { return guess(a, b, mode, error); }
}

// Nhớ cả yêu cầu đang chạy (tính sẵn ngầm + lúc dựng không gọi trùng), xếp hàng lần lượt; tuyến ước tính thì lần sau hỏi lại.
function remember(key, job, keep) {
  if (!cache.has(key)) {
    const p = queue.then(job);
    queue = p.catch(() => {});
    cache.set(key, p);
    p.then((value) => { if (!keep(value)) cache.delete(key); }, () => cache.delete(key));
  }
  return cache.get(key);
}
const at = (p) => p.map((v) => v.toFixed(6)).join(',');

// area: ranh khu rộng (KCN…) – tuyến dừng ở lối vào chứ không chạy tới tâm khu.
export function fetchRoute(a, b, { mode = 'motor_scooter', area = null, alternates = 2 } = {}) {
  const outside = area && !insideArea(a, area);
  const reached = outside ? (q) => insideArea(q, area) && areaDistance(q, area) >= GATE_DEPTH : null;
  return remember(`${mode}|${at(a)};${at(b)}|${outside ? 'cổng' : ''}`, () => plan(a, b, { mode, alternates, reached }), (r) => r.road);
}

// Thời gian đi thật tới nhiều điểm trong một yêu cầu, để gợi ý theo phút đi chứ không theo đường chim bay.
// Khu rộng tính tới mép gần nhất. Lỗi mạng thì trả bảng rỗng, nơi gọi tự dùng khoảng cách.
export async function tripTimes(o, pois, { mode = 'motor_scooter' } = {}) {
  if (!pois.length) return new Map();
  const targets = pois.map((p) => spot(p.area ? edgeOf(o, p.area) : p.lngLat));
  try {
    const row = await remember(`${mode}|${at(o)}|${pois.map((p) => p.id).join()}|bảng`, async () => {
      const j = await valhalla('sources_to_targets', { sources: [spot(o)], targets, costing: mode, units: 'kilometers' });
      return j.sources_to_targets?.[0] || [];
    }, (r) => r.length > 0);
    return new Map(row.filter((x) => Number.isFinite(x.time) && pois[x.to_index]).map((x) => [pois[x.to_index].id, { distance: x.distance * 1000, duration: x.time }]));
  } catch (error) { console.warn('Chưa có thời gian đi thật để gợi ý:', error.message); return new Map(); }
}
export const edgeOf = (o, area) => area.map((ring) => nearestOnLine(o, ring)).sort((a, b) => haversine(o, a) - haversine(o, b))[0];

// Vùng đi được trong 5–10–15 phút, cùng máy chủ và cùng hàng đợi với tìm đường.
export function fetchIsochrones(o, minutes, mode) {
  return remember(`${mode}|${at(o)}|vùng ${minutes}`, async () => {
    const j = await valhalla('isochrone', { locations: [spot(o)], costing: mode, contours: minutes.map((time) => ({ time })), polygons: true, denoise: 0.6, generalize: 30 });
    return (j.features || []).map((f) => ({ minutes: f.properties.contour, geometry: f.geometry }));
  }, (areas) => areas.length > 0);
}

// Điểm ứng viên dọc con đường, để tìm chỗ ra đường nhanh nhất chứ không phải chỗ gần nhất theo đường chim bay.
export function roadCandidates(o, lines, limit = 16) {
  const near = lines.map((l) => nearestOnLine(o, l)).sort((a, b) => haversine(o, a) - haversine(o, b))[0];
  const reach = haversine(o, near) * 2 + 500, out = [near], spots = [];
  for (const line of lines) for (let i = 0; i < line.length; i++) {
    const a = line[i], b = line[i + 1] || a, n = Math.max(1, Math.ceil(haversine(a, b) / 100));
    for (let k = 0; k < n; k++) spots.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]);
  }
  spots.sort((a, b) => haversine(o, a) - haversine(o, b));
  for (const q of spots) {
    if (out.length >= limit || haversine(o, q) > reach) break;
    if (out.every((x) => haversine(x, q) >= 90)) out.push(q);
  }
  return out;
}

// Đường nối từ lô ra một con đường có tên: dừng ngay khi chạm đường đó.
export async function connectRoad(o, lines, { mode = 'motor_scooter' } = {}) {
  const spots = roadCandidates(o, lines), near = spots[0], direct = haversine(o, near);
  if (direct < 25) return { coords: [o, near], distance: direct, duration: usualTime(direct, mode), road: true, via: '', point: near };
  const key = `${mode}|${at(o)}|${at(near)}|đường`;
  const route = await remember(key, async () => {
    let target = near;
    if (spots.length > 1) try {
      const j = await valhalla('sources_to_targets', { sources: [spot(o)], targets: spots.map(spot), costing: mode, units: 'kilometers' });
      const best = (j.sources_to_targets?.[0] || []).filter((x) => Number.isFinite(x.time)).sort((x, y) => x.time - y.time)[0];
      if (best) target = spots[best.to_index] || near;
    } catch (error) { console.warn('Dùng điểm gần nhất trên đường:', error.message); }
    return plan(o, target, { mode, alternates: 0, reached: (q) => lines.some((l) => pointToLineDist(q, l) <= ROAD_TOUCH) });
  }, (r) => r.road);
  return { ...route, point: route.coords[route.coords.length - 1] };
}
