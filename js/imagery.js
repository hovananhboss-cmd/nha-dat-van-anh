// Chọn ảnh vệ tinh đẹp nhất cho từng khu vực: bộ ít mây hơn ở tầm bao quát, mức nét nhất ở tầm gần.
// Chỉ đọc ô ảnh công khai của Esri quanh vị trí; lỗi mạng thì dùng lựa chọn an toàn mặc định.
const LATEST = 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/';
const CLARITY = 'https://clarity.maptiles.arcgis.com/arcgis/rest/services/World_Imagery/MapServer/tile/';
const TILEMAP = 'https://services.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tilemap/';
const WIDE_Z = 14, WIDE_MAX = 17;

// wide: bộ ảnh cho tầm bao quát; wideTop: mức sâu nhất còn dùng bộ đó; maxzoom: mức nét nhất có ảnh thật
export const DEFAULT_IMAGERY = Object.freeze({ wide: 'latest', wideTop: WIDE_Z, maxzoom: 18 });

export function tileOf([lng, lat], z) {
  const n = 2 ** z, s = Math.sin((lat * Math.PI) / 180);
  return [Math.floor(((lng + 180) / 360) * n), Math.floor((0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n)];
}

// Tỉ lệ điểm ảnh giống mây: rất sáng và gần như không màu.
export function cloudShare(rgba) {
  let cloudy = 0;
  for (let i = 0; i < rgba.length; i += 4) {
    const lo = Math.min(rgba[i], rgba[i + 1], rgba[i + 2]), hi = Math.max(rgba[i], rgba[i + 1], rgba[i + 2]);
    if (lo > 205 && hi - lo < 26) cloudy++;
  }
  return cloudy / Math.max(1, rgba.length / 4);
}

// Mái tôn trắng cũng bị tính như mây, nhưng hai bộ ảnh cùng một khu nên phần đó bù trừ nhau.
export function chooseWide(latest, clarity) {
  return Number.isFinite(latest) && Number.isFinite(clarity) && latest - clarity > 0.012 ? 'clarity' : 'latest';
}

// Mỗi mức zoom của Esri là một lần chụp khác nhau: đi từ mức bao quát xuống, dừng khi Clarity không còn sạch hơn.
export function chooseLevels(latest, clarity) {
  let wideTop = null;
  for (let z = WIDE_Z; z <= WIDE_MAX && chooseWide(latest[z], clarity[z]) === 'clarity'; z++) wideTop = z;
  return wideTop === null ? { wide: 'latest', wideTop: WIDE_Z } : { wide: 'clarity', wideTop };
}

async function readCloud(base, z, center, signal) {
  const [x, y] = tileOf(center, z);
  const size = 64, canvas = document.createElement('canvas');
  canvas.width = canvas.height = size * 3;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  await Promise.all(Array.from({ length: 9 }, async (_, i) => {
    const dx = i % 3, dy = Math.floor(i / 3);
    const response = await fetch(`${base}${z}/${y + dy - 1}/${x + dx - 1}`, { signal });
    if (!response.ok) throw new Error('Không đọc được ô ảnh vệ tinh');
    const bitmap = await createImageBitmap(await response.blob());
    ctx.drawImage(bitmap, dx * size, dy * size, size, size);
    bitmap.close?.();
  }));
  return cloudShare(ctx.getImageData(0, 0, canvas.width, canvas.height).data);
}

// Esri trả ô xám "Map data not yet available" thay vì báo lỗi, nên phải hỏi tilemap trước.
async function deepestZoom(center, signal) {
  for (const z of [20, 19]) {
    const [x, y] = tileOf(center, z);
    const response = await fetch(`${TILEMAP}${z}/${y - 1}/${x - 1}/3/3`, { signal });
    if (!response.ok) break;
    const { data } = await response.json();
    if (Array.isArray(data) && data.length && data.every((value) => value === 1)) return z;
  }
  return DEFAULT_IMAGERY.maxzoom;
}

const remembered = new Map();
export function pickImagery(center) {
  const key = tileOf(center, 18).join('/');
  if (!remembered.has(key)) {
    const signal = AbortSignal.timeout(6000);
    const levels = [];
    for (let z = WIDE_Z; z <= WIDE_MAX; z++) levels.push(z);
    const cloud = async (base) => Object.fromEntries(await Promise.all(levels.map(async (z) => [z, await readCloud(base, z, center, signal)])));
    const job = Promise.allSettled([cloud(LATEST), cloud(CLARITY), deepestZoom(center, signal)])
      .then(([latest, clarity, depth]) => {
        if ([latest, clarity, depth].some((r) => r.status === 'rejected')) remembered.delete(key); // lần sau thử lại
        return { ...chooseLevels(latest.value || {}, clarity.value || {}), maxzoom: depth.value ?? DEFAULT_IMAGERY.maxzoom };
      });
    remembered.set(key, job);
  }
  return remembered.get(key);
}

// ---------- vá mây ----------
const CLOUDLESS = 'va-khong-may', CELLS = 32, PATCH_LEVELS = 2;

// So hai bộ ảnh cùng một ô (mỗi bộ thu nhỏ còn n×n điểm RGBA) -> độ đậm của miếng vá 0..255 cho từng điểm.
// Mây: bộ mới sáng trắng hẳn so với bộ kia. Bóng mây: bộ mới tối sầm. Mái tôn trắng sáng ở cả hai bộ nên được giữ.
export function patchMask(latest, clarity) {
  const mask = new Uint8ClampedArray(latest.length / 4);
  for (let i = 0, c = 0; c < mask.length; i += 4, c++) {
    const lo = Math.min(latest[i], latest[i + 1], latest[i + 2]), hi = Math.max(latest[i], latest[i + 1], latest[i + 2]);
    const gap = (latest[i] + latest[i + 1] + latest[i + 2] - clarity[i] - clarity[i + 1] - clarity[i + 2]) / 3;
    const cloud = hi - lo < 34 && lo > 120 ? (gap - 28) / 40 : 0, shadow = hi < 70 ? (-gap - 38) / 30 : 0;
    mask[c] = 255 * Math.max(0, Math.min(1, Math.max(cloud, shadow)));
  }
  return mask;
}

// Nở rộng rồi làm mềm miếng vá để không lộ mép.
export function softenMask(mask, n) {
  const pass = (from, pick) => from.map((_, i) => {
    const x = i % n, y = (i - x) / n, near = [];
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) near.push(from[Math.min(n - 1, Math.max(0, y + dy)) * n + Math.min(n - 1, Math.max(0, x + dx))]);
    return pick(near);
  });
  return pass(pass(mask, (near) => Math.max(...near)), (near) => near.reduce((a, b) => a + b, 0) / near.length);
}

const parents = new Map(); // ô Clarity dùng chung cho nhiều ô con
async function bitmapOf(url, signal) {
  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error(`Ảnh vệ tinh lỗi ${response.status}`);
  return createImageBitmap(await response.blob());
}
function parentOf(url) {
  if (!parents.has(url)) {
    parents.set(url, bitmapOf(url).catch((error) => { parents.delete(url); throw error; }));
    if (parents.size > 60) parents.delete(parents.keys().next().value);
  }
  return parents.get(url);
}
const surface = (size) => { const c = document.createElement('canvas'); c.width = c.height = size; return c.getContext('2d', { willReadFrequently: size <= CELLS }); };

export async function cloudlessTile(url, signal) {
  const [top, z, y, x] = url.split('://')[1].split('/').map(Number), depth = z - top;
  const image = await bitmapOf(`${LATEST}${z}/${y}/${x}`, signal);
  if (depth < 1 || depth > PATCH_LEVELS) return image;
  const parent = await parentOf(`${CLARITY}${top}/${y >> depth}/${x >> depth}`).catch(() => null);
  if (!parent) return image; // thiếu ảnh bù thì dùng nguyên ảnh gốc
  const part = parent.width / 2 ** depth, cut = [(x % 2 ** depth) * part, (y % 2 ** depth) * part, part, part];
  const small = [surface(CELLS), surface(CELLS)];
  small[0].drawImage(image, 0, 0, CELLS, CELLS);
  small[1].drawImage(parent, ...cut, 0, 0, CELLS, CELLS);
  const mask = patchMask(...small.map((ctx) => ctx.getImageData(0, 0, CELLS, CELLS).data));
  if (!mask.some((v) => v > 40)) return image;
  const soft = softenMask(mask, CELLS), alpha = new ImageData(CELLS, CELLS);
  soft.forEach((v, i) => { alpha.data[i * 4 + 3] = v; });
  small[0].putImageData(alpha, 0, 0);
  const size = image.width, patch = surface(size), out = surface(size);
  patch.imageSmoothingQuality = 'high';
  patch.drawImage(small[0].canvas, 0, 0, size, size);
  patch.globalCompositeOperation = 'source-in';
  patch.drawImage(parent, ...cut, 0, 0, size, size);
  out.drawImage(image, 0, 0);
  out.drawImage(patch.canvas, 0, 0);
  image.close?.();
  return createImageBitmap(out.canvas);
}

export function registerCloudless(maplibre) {
  maplibre.addProtocol?.(CLOUDLESS, async ({ url }, abort) => ({ data: await cloudlessTile(url, abort?.signal) }));
}

// tileSize 128: xin ảnh nét hơn một mức để khung 1080p không bị nhoè.
// Khung nghiêng lấy ô xa ở mức thấp hơn, nên lớp gần phải chặn minzoom để không kéo lại mức có mây.
export function imagerySources({ wide = 'latest', wideTop = WIDE_Z, maxzoom = 18 } = DEFAULT_IMAGERY) {
  const near = [`${LATEST}{z}/{y}/{x}`], sources = { sat: { type: 'raster', tiles: near, tileSize: 128, maxzoom } };
  if (wide !== 'clarity') return sources;
  sources.sat.minzoom = wideTop + 1;
  sources.sat.tiles = [`${CLOUDLESS}://${wideTop}/{z}/{y}/{x}`];
  sources['sat-far'] = { type: 'raster', tiles: near, tileSize: 128, maxzoom: WIDE_Z - 1 };
  sources['sat-wide'] = { type: 'raster', tiles: [`${CLARITY}{z}/{y}/{x}`], tileSize: 128, minzoom: WIDE_Z, maxzoom: wideTop };
  return sources;
}

// Lớp ảnh nền xếp từ xa tới gần; hai bộ ảnh hoà vào nhau quanh đúng mức chuyển.
export function imageryLayers({ wide = 'latest', wideTop = WIDE_Z } = DEFAULT_IMAGERY, paint = {}) {
  const sat = { id: 'sat', type: 'raster', source: 'sat', paint };
  if (wide !== 'clarity') return [sat];
  const fade = (from, to) => ['interpolate', ['linear'], ['zoom'], from, 0, to, 1];
  return [
    { ...sat, id: 'sat-far', source: 'sat-far' },
    { ...sat, id: 'sat-wide', source: 'sat-wide', minzoom: 11.6, paint: { ...paint, 'raster-opacity': fade(11.6, 12) } },
    { ...sat, minzoom: wideTop - 1.4, paint: { ...paint, 'raster-opacity': fade(wideTop - 1.4, wideTop - 0.8) } },
  ];
}
