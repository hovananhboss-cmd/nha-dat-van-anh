// Lấy dữ liệu miễn phí từ OpenStreetMap: ô bản đồ OpenFreeMap (chính) + Photon (phụ) + Nominatim (khu công nghiệp, tìm địa chỉ).
// Danh mục tiện ích nằm ở categories.js, tìm đường và vùng thời gian ở routing.js
import { haversine, destPoint, areaRings, poiDistance } from './geo.js';
import { CATS, catOfTag, fixCategory } from './categories.js';
import { scanTiles } from './tiles.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function fetchJSON(name, url, ms = 8000) {
  const res = await fetch(url, { signal: AbortSignal.timeout(ms) });
  if (!res.ok) throw Object.assign(new Error(`${name} trả lỗi ${res.status}`), { status: res.status });
  return res.json();
}

// Sai số vị trí giữa các nguồn có thể tới vài chục mét; không gộp các chi nhánh xa hơn ngưỡng này.
export const POI_MERGE_DISTANCE_M = 70;

function poiNameKey(name) {
  return String(name || '').trim().toLowerCase().normalize('NFC').replace(/\s+/g, ' ');
}

// Bỏ trùng giữa các nguồn; cùng tên, cùng loại, gần nhau thì giữ điểm gần lô hơn. Mỗi điểm đã có sẵn dist.
export function mergePois(pois) {
  const out = [], ids = new Set();
  for (const p of [...pois].sort((a, b) => a.dist - b.dist)) {
    if (ids.has(p.id)) continue;
    ids.add(p.id);
    const key = poiNameKey(p.name);
    if (!out.some((q) => q.cat === p.cat && poiNameKey(q.name) === key && haversine(q.lngLat, p.lngLat) < POI_MERGE_DISTANCE_M)) out.push(p);
  }
  return out;
}

function addPoi(list, seen, center, cat, name, lngLat, id, area = null) {
  name = (name || '').trim();
  cat = fixCategory(cat, name);
  const sourceId = String(id || '').trim();
  if (!cat || !name || !lngLat || !sourceId || seen.has(sourceId)) return;
  seen.add(sourceId);
  const poi = { id: sourceId, name, cat, lngLat, ...(area ? { area } : {}) };
  list.push({ ...poi, dist: poiDistance(center, poi) });
}

// ---- Nguồn phụ: Photon – tìm điểm gần nhất theo từng loại ----
async function photonGroup(center, radius, tags) {
  const qs = tags.map((t) => 'osm_tag=' + encodeURIComponent(t)).join('&');
  const url = `https://photon.komoot.io/reverse?lat=${center[1]}&lon=${center[0]}&radius=${(radius / 1000).toFixed(1)}&limit=50&lang=default&${qs}`;
  try { return (await fetchJSON('Photon', url)).features || []; }
  catch (e) {
    await sleep(e.status === 429 ? 1500 : 800);
    return (await fetchJSON('Photon', url)).features || [];
  }
}

async function fromPhoton(center, radius) {
  const pois = [], seen = new Set();
  let ok = 0;
  const queue = Object.values(CATS).map((c) => c.osm).filter((tags) => tags.length);
  const worker = async () => {
    while (queue.length) {
      const tags = queue.shift();
      try {
        const feats = await photonGroup(center, radius, tags);
        ok++;
        for (const f of feats) {
          const p = f.properties || {};
          const cat = catOfTag(p.osm_key, p.osm_value);
          const coords = f.geometry && f.geometry.coordinates;
          const id = p.osm_type && p.osm_id != null
            ? `photon/${p.osm_type}${p.osm_id}`
            : `photon/point/${coords ? coords.join(',') : p.name}`;
          addPoi(pois, seen, center, cat, p.name, coords, id);
        }
      } catch (_) {}
    }
  };
  // Photon chịu được ~14 truy vấn song song (đo thực tế ~3 giây cho cả 14 nhóm)
  await Promise.all(Array.from({ length: 7 }, worker));
  if (!ok) throw new Error('Photon không phản hồi');
  return pois.filter((p) => p.dist <= radius * 1.05);
}

// ---- Khu / cụm công nghiệp: ô bản đồ không có tên vùng đất công nghiệp nên tìm theo tên qua Nominatim ----
async function fromNominatimIndustrial(center, radius) {
  const ne = destPoint(center, radius * 1.42, 45), sw = destPoint(center, radius * 1.42, 225);
  const pois = [], seen = new Set();
  for (const q of ['khu công nghiệp', 'cụm công nghiệp']) {
    const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=40&bounded=1&accept-language=vi&polygon_geojson=1&polygon_threshold=0.0002&viewbox=${sw[0]},${ne[1]},${ne[0]},${sw[1]}&q=${encodeURIComponent(q)}`;
    try {
      for (const e of await fetchJSON('Nominatim', url)) {
        if (e.category !== 'landuse' || e.type !== 'industrial') continue; // bỏ trạm xe buýt, nhà máy nước thải… cùng tên
        const id = e.osm_type && e.osm_id != null
          ? `nominatim/${e.osm_type}${e.osm_id}`
          : `nominatim/point/${e.lon},${e.lat}`;
        addPoi(pois, seen, center, 'industrial', e.name, [+e.lon, +e.lat], id, areaRings(e.geojson));
      }
    } catch (_) {}
    await sleep(1100); // giới hạn 1 yêu cầu/giây của Nominatim
  }
  return pois.filter((p) => p.dist <= radius * 1.05);
}

export async function fetchSurroundings(center, radius = 5000, roadRadius = 1500, onStatus = () => {}) {
  const t0 = performance.now();
  const settle = (pr) => Promise.allSettled([pr]).then(([r]) => r);
  onStatus('Đang đọc bản đồ…');
  // Nguồn chính: ô bản đồ OpenFreeMap. Nguồn phụ: Photon (giới hạn 10 giây).
  const tilesP = settle(scanTiles(center, radius, roadRadius, (d, n, k) => onStatus(`Đang đọc bản đồ ${d}/${n} · ${k} tiện ích`)));
  const photonP = settle(Promise.race([fromPhoton(center, radius), sleep(10000).then(() => { throw new Error('Photon quá 10 giây'); })]));
  const kcnP = fromNominatimIndustrial(center, radius); // không bao giờ lỗi, tối đa ~19 giây
  const tiles = await tilesP;
  // Đã có dữ liệu từ ô bản đồ thì chỉ chờ Photon thêm tối đa 2 giây
  const ph = tiles.status === 'fulfilled'
    ? await Promise.race([photonP, sleep(2000).then(() => ({ status: 'rejected', reason: new Error('Photon chậm') }))])
    : await photonP;
  if (tiles.status === 'rejected' && ph.status === 'rejected') {
    throw new Error(`Không lấy được dữ liệu tiện ích (bản đồ: ${tiles.reason && tiles.reason.message}; Photon: ${ph.reason && ph.reason.message}). Kiểm tra mạng rồi thử lại, hoặc thêm tiện ích bằng tay (➕ Thêm tiện ích).`);
  }
  const kcn = await kcnP;
  const all = [...(tiles.status === 'fulfilled' ? tiles.value.pois : []), ...(ph.status === 'fulfilled' ? ph.value : []), ...kcn];
  const pois = mergePois(all);
  const roads = (tiles.status === 'fulfilled' ? tiles.value.roads : []).sort((a, b) => a.dist - b.dist);
  const sources = [tiles.status === 'fulfilled' && 'bản đồ OpenFreeMap', ph.status === 'fulfilled' && 'Photon'].filter(Boolean);
  return { pois, roads, sources, seconds: (performance.now() - t0) / 1000 };
}

// Giải link rút gọn Google Maps (maps.app.goo.gl) qua các proxy CORS miễn phí.
// Trình duyệt không đọc được chuyển hướng sang domain khác, nên phải nhờ máy trung gian.
const UNSHORTEN_PROXIES = [
  { url: (u) => `https://api.allorigins.win/get?url=${encodeURIComponent(u)}`, json: (j) => [j.status && j.status.url, j.contents] },
  { url: (u) => `https://everyorigin.jwvbremen.nl/api/get?url=${encodeURIComponent(u)}`, json: (j) => [j.status && j.status.url, j.html || j.contents] },
  { url: (u) => `https://api.codetabs.com/v1/proxy/?quest=${encodeURIComponent(u)}` },
  { url: (u) => `https://api.cors.lol/?url=${encodeURIComponent(u)}` },
  { url: (u) => `https://api.allorigins.win/raw?url=${encodeURIComponent(u)}` },
];

export function extractCoordsText(text) {
  // Trả về đoạn văn bản chứa toạ độ trong trang Google Maps (meta ảnh tĩnh, link @lat,lng, !3d!4d…)
  if (!text) return '';
  const t = String(text)
    .replace(/&amp;/g, '&').replace(/\\u0026/g, '&').replace(/\\u003d/g, '=')
    .replace(/%21/gi, '!').replace(/%40/g, '@').replace(/%2C/gi, ',');
  const pats = [
    /!3d-?\d+\.\d+!4d-?\d+\.\d+/,
    /@-?\d+\.\d+,-?\d+\.\d+/,
    /(?:center|markers|ll|q)=(?:[^&"']*?%7C)?-?\d+\.\d+(?:%2C|,)\s*-?\d+\.\d+/i,
  ];
  for (const re of pats) {
    const m = t.match(re);
    if (m) return m[0].replace(/^markers=/i, 'q=').replace(/%7C/gi, '').replace(/%2C/gi, ',');
  }
  return '';
}

export async function unshortenMapsLink(shortUrl, parse) {
  for (const p of UNSHORTEN_PROXIES) {
    try {
      const res = await fetch(p.url(shortUrl), { signal: AbortSignal.timeout(12000) });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      let candidates;
      if (p.json) candidates = p.json(await res.json());
      else candidates = [res.url, await res.text()];
      for (const c of candidates) {
        if (!c) continue;
        // URL ngắn: đọc trực tiếp. Trang HTML dài: chỉ đọc đoạn có dấu hiệu toạ độ để tránh bắt nhầm số.
        if (c.length < 3000) {
          const direct = parse(c);
          if (direct) return direct;
        }
        const frag = extractCoordsText(c);
        const ll = frag && parse(frag);
        if (ll) return ll;
      }
    } catch (_) {} // máy này hỏng thì thử máy kế tiếp
  }
  return null;
}

// Tên khu vực kiểu "Phường Thuận Giao, TP. Hồ Chí Minh" cho cảnh mở đầu.
export function placeNameFromAddress(address) {
  const a = address || {};
  const isUnit = (x) => typeof x === 'string' && /^(phường|xã|thị trấn|đặc khu)\s/i.test(x);
  const ward = [a.suburb, a.village, a.town, a.city_district, a.municipality, a.quarter].find(isUnit);
  const province = [a.state, a.province, a.city].find((x) => typeof x === 'string' && x.trim());
  return [ward, province && province.replace(/^Thành phố\s+/i, 'TP. ').replace(/^Tỉnh\s+/i, '')].filter(Boolean).join(', ');
}

export async function fetchPlaceName([lng, lat]) {
  const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=16&accept-language=vi&lat=${lat}&lon=${lng}`;
  return placeNameFromAddress((await fetchJSON('Máy chủ địa danh', url, 5000)).address);
}

export async function geocode(q) {
  const url = `https://nominatim.openstreetmap.org/search?format=json&limit=5&countrycodes=vn&accept-language=vi&q=${encodeURIComponent(q)}`;
  let found;
  try { found = await fetchJSON('Máy chủ địa chỉ', url, 10000); }
  catch (e) { throw new Error(`Chưa tìm được địa chỉ (${e.message}). Thử lại sau ít giây.`); }
  return found.map((r) => ({ name: r.display_name, lngLat: [parseFloat(r.lon), parseFloat(r.lat)] }));
}
