import { CUSTOM_STYLES, ARTISTIC_THEMES } from './mapstyles.js';
// Bản đồ "sân khấu" dùng để xem trước và xuất video (không tương tác)
const OFM = 'https://tiles.openfreemap.org/styles/';

function disablePaintTransitions(style) {
  return {
    ...style,
    transition: { ...style.transition, duration: 0, delay: 0 },
    layers: style.layers.map((layer) => {
      if (!layer.paint) return layer;
      const paint = { ...layer.paint };
      for (const key of Object.keys(paint)) {
        if (key.endsWith('-transition')) paint[key] = { ...paint[key], duration: 0, delay: 0 };
      }
      return { ...layer, paint };
    }),
  };
}

function sameData(a, b) {
  if (Object.is(a, b)) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
  const aKeys = Object.keys(a);
  const bKeys = Object.keys(b);
  return aKeys.length === bKeys.length && aKeys.every((key) =>
    Object.hasOwn(b, key) && sameData(a[key], b[key]));
}

export const MAP_STYLES = {
  satellite: { label: 'Vệ tinh + tên đường (khuyên dùng)', custom: 'satellite', credit: 'Ảnh vệ tinh: Esri, Maxar, Earthstar Geographics · © OpenStreetMap contributors', haze: '#0a1730' },
  night: { label: 'Đêm sang trọng', custom: 'night', credit: '© OpenStreetMap · OpenFreeMap', haze: '#0b1324' },
  navy_gold: { label: 'Navy & Gold – xanh đêm ánh vàng', custom: 'navy_gold', credit: '© OpenStreetMap · OpenFreeMap', haze: '#0B1426' },
  emerald_noir: { label: 'Emerald Noir – đen ngọc lục bảo', custom: 'emerald_noir', credit: '© OpenStreetMap · OpenFreeMap', haze: '#0A0F0D' },
  black_champagne: { label: 'Đen champagne – tối giản', custom: 'black_champagne', credit: '© OpenStreetMap · OpenFreeMap · Protomaps', haze: '#141414' },
  fiord: { label: 'Fiord xanh navy', url: OFM + 'fiord', credit: '© OpenStreetMap · OpenMapTiles · OpenFreeMap', haze: '#45516E' },
  dark: { label: 'Tối giản xám đen', url: OFM + 'dark', credit: '© OpenStreetMap · OpenMapTiles · OpenFreeMap', haze: '#1f1f1f' },
  day: { label: 'Ngày hiện đại', custom: 'day', credit: '© OpenStreetMap · OpenFreeMap' },
  satellite_plain: { label: 'Vệ tinh (không chữ)', custom: 'satellite_plain', credit: 'Ảnh vệ tinh: Esri, Maxar, Earthstar Geographics', haze: '#0a1730' },
  liberty: { label: 'Đường phố cổ điển', url: OFM + 'liberty', credit: '© OpenStreetMap · OpenFreeMap' },
  positron: { label: 'Tối giản xám', url: OFM + 'positron', credit: '© OpenStreetMap · OpenFreeMap' },
};
// 32 theme nghệ thuật (bảng màu từ MapToPoster JS, MIT)
for (const [k, t] of Object.entries(ARTISTIC_THEMES)) {
  MAP_STYLES['art_' + k] = { label: t.name, custom: 'art_' + k, group: 'art', credit: '© OpenStreetMap · OpenFreeMap' };
}

export function styleFor(id, imagery) {
  const s = MAP_STYLES[id] || MAP_STYLES.satellite;
  return s.custom ? CUSTOM_STYLES[s.custom](imagery) : s.url;
}

const EMPTY = { type: 'FeatureCollection', features: [] };

export class Stage {
  constructor(container) {
    this.container = container;
    this.map = null;
    this.cache = {};
    this.data = { plot: EMPTY, iso: EMPTY, roads: EMPTY, roads2: EMPTY, infra: EMPTY, routes: EMPTY, radar: EMPTY };
    this.theme = '#e9b13c';
    this.imagery = null; // nguồn ảnh vệ tinh đã chọn cho khu vực (imagery.js)
    this.hidePoi = true;
    this.plotHeight = 18; // mét
  }

  init(styleId, center) {
    return new Promise((resolve) => {
      this.styleId = styleId;
      this.map = new maplibregl.Map({
        container: this.container,
        center: center || [105.85, 21.03],
        zoom: 14,
        interactive: false,
        attributionControl: false,
        preserveDrawingBuffer: true,
        fadeDuration: 0,
        pixelRatio: window.devicePixelRatio || 1,
        maxPitch: 75,
        localIdeographFontFamily: false,
      });
      this.map.on('style.load', () => this._setupLayers());
      this.map.once('load', () => resolve());
      this.map.on('error', (e) => console.warn('map error', e && e.error && e.error.message));
      this.map.setStyle(styleFor(styleId), {
        diff: false,
        transformStyle: (_previous, next) => disablePaintTransitions(next),
      });
    });
  }

  // imagery chỉ ảnh hưởng nền vệ tinh; nền khác giữ nguyên để không nạp lại bản đồ vô ích.
  setStyle(styleId, imagery = this.imagery) {
    const satellite = /^satellite/.test(styleId);
    if (styleId === this.styleId && (!satellite || JSON.stringify(imagery) === JSON.stringify(this.imagery))) return Promise.resolve();
    this.styleId = styleId;
    if (satellite) this.imagery = imagery;
    return new Promise((resolve) => {
      this.map.once('style.load', () => setTimeout(resolve, 50));
      this.map.setStyle(styleFor(styleId, this.imagery || undefined), {
        diff: false,
        transformStyle: (_previous, next) => disablePaintTransitions(next),
      });
    });
  }

  _setupLayers() {
    const m = this.map;
    this.cache = {};
    if (this.hidePoi) {
      for (const l of m.getStyle().layers) {
        if (/^poi|_poi|poi_/.test(l.id) || l.id === 'aerodrome_label') m.setLayoutProperty(l.id, 'visibility', 'none');
      }
    }
    // Tên đường: độ đậm điều khiển theo từng khung (ms.labels) – ẩn khi flycam xoay để chữ không trôi vòng
    this.labelIds = m.getStyle().layers.filter((l) => l.type === 'symbol' && l['source-layer'] === 'transportation_name').map((l) => l.id);
    for (const k of Object.keys(this.data)) m.addSource('va-' + k, { type: 'geojson', data: this.data[k] });
    const th = this.theme;
    const isoColors = { 5: '#22c55e', 10: '#eab308', 15: '#f97316' };
    for (const mins of [15, 10, 5]) {
      m.addLayer({ id: 'va-iso-' + mins, type: 'fill', source: 'va-iso', filter: ['==', ['get', 'minutes'], mins],
        paint: { 'fill-color': isoColors[mins], 'fill-opacity': 0 } });
      m.addLayer({ id: 'va-iso-line-' + mins, type: 'line', source: 'va-iso', filter: ['==', ['get', 'minutes'], mins],
        paint: { 'line-color': isoColors[mins], 'line-width': 2.5, 'line-opacity': 0 } });
    }
    // đường phụ: mảnh, trắng ngà – nằm dưới đường chính
    const RL = { 'line-cap': 'round', 'line-join': 'round' };
    const line = (id, source, paint, extra = {}) => m.addLayer({ id, type: 'line', source, layout: RL, paint, ...extra });
    line('va-roads2', 'va-roads2', { 'line-color': '#dbe7fb', 'line-width': 2, 'line-opacity': 0 });
    line('va-roads-glow', 'va-roads', { 'line-color': '#ffb347', 'line-width': 16, 'line-blur': 12, 'line-opacity': 0 });
    line('va-roads', 'va-roads', { 'line-color': '#ffd98a', 'line-width': 3.5, 'line-opacity': 0 });
    m.addLayer({ id: 'va-radar-fill', type: 'fill', source: 'va-radar', paint: { 'fill-color': th, 'fill-opacity': 0.1 } });
    line('va-radar-line', 'va-radar', { 'line-color': th, 'line-width': 2, 'line-opacity': 0.9 });
    // Hạ tầng đang thi công: phát sáng + vạch trắng đứt quãng
    const link = (a, b) => ['case', ['==', ['get', 'kind'], 'link'], a, b];
    line('va-infra-glow', 'va-infra', { 'line-color': ['get', 'color'], 'line-width': link(8, 24), 'line-blur': 16, 'line-opacity': 0.55 });
    line('va-infra', 'va-infra', { 'line-color': ['get', 'color'], 'line-width': link(2, 5) });
    m.addLayer({ id: 'va-infra-dash', type: 'line', source: 'va-infra', filter: ['!=', ['get', 'kind'], 'link'],
      paint: { 'line-color': '#ffffff', 'line-width': 1.5, 'line-dasharray': [2, 2.5], 'line-opacity': 0.9 } });
    // Đường dẫn như ống sáng: bóng đổ, quầng màu, thân màu, vệt sáng ở tâm
    const act = (a, b) => ['case', ['get', 'active'], a, b];
    line('va-route-shadow', 'va-routes', { 'line-color': '#050b18', 'line-width': act(13, 6), 'line-blur': 4, 'line-opacity': act(0.55, 0.35), 'line-translate': [0, 3] });
    line('va-route-glow', 'va-routes', { 'line-color': ['get', 'color'], 'line-width': act(26, 10), 'line-blur': act(20, 8), 'line-opacity': act(0.7, 0.3) });
    line('va-route', 'va-routes', { 'line-color': ['get', 'color'], 'line-width': act(6.5, 2.6), 'line-opacity': act(1, 0.8) });
    line('va-route-core', 'va-routes', { 'line-color': '#ffffff', 'line-width': 2, 'line-blur': 0.8, 'line-opacity': 0.9 }, { filter: ['==', ['get', 'active'], true] });
    // Lô đất: từ xa là mảng màu, lại gần chỉ còn viền để thấy đất thật bên trong
    line('va-plot-halo', 'va-plot', { 'line-color': th, 'line-width': 34, 'line-blur': 28, 'line-opacity': 0 });
    m.addLayer({ id: 'va-plot-fill', type: 'fill', source: 'va-plot', paint: { 'fill-color': th, 'fill-opacity': ['interpolate', ['linear'], ['zoom'], 15.5, 0.85, 17.5, 0.35, 18.6, 0.06] } });
    line('va-plot-line', 'va-plot', { 'line-color': th, 'line-width': ['interpolate', ['linear'], ['zoom'], 14, 1.5, 18, 2.6] });
  }

  setTheme(color) {
    this.theme = color;
    const m = this.map;
    if (!m || !m.getLayer('va-plot-fill')) return;
    m.setPaintProperty('va-plot-fill', 'fill-color', color);
    m.setPaintProperty('va-plot-line', 'line-color', color);
    m.setPaintProperty('va-plot-halo', 'line-color', color);
    m.setPaintProperty('va-radar-fill', 'fill-color', color);
    m.setPaintProperty('va-radar-line', 'line-color', color);
  }

  setData(key, fc) {
    this.data[key] = fc || EMPTY;
    const s = this.map && this.map.getSource('va-' + key);
    if (s) s.setData(this.data[key]);
  }

  paint(layer, prop, value) {
    const k = layer + '|' + prop;
    const v = typeof value === 'number' ? Math.round(value * 1000) / 1000 : value;
    if (this.cache[k] === v) return;
    this.cache[k] = v;
    if (this.map.getLayer(layer)) this.map.setPaintProperty(layer, prop, v);
  }

  apply(ms) {
    // ms: trạng thái lớp bản đồ cho khung hình hiện tại
    const g = ms.glow ?? 0.35;
    this.paint('va-plot-halo', 'line-opacity', (0.15 + 0.5 * g) * (ms.plot ?? 1));
    // Chỉnh màu nền vệ tinh: 0 = ảnh thật tươi, 1 = hoàng hôn xanh đêm với mạng đường sáng
    const k = ms.grade ?? 0;
    for (const id of ['sat', 'sat-far', 'sat-wide']) {
      this.paint(id, 'raster-brightness-max', 1 - 0.16 * k);
      this.paint(id, 'raster-saturation', 0.02 - 0.34 * k);
      this.paint(id, 'raster-contrast', 0.1 + 0.04 * k);
    }
    this.paint('gr-veil', 'background-opacity', 0.03 + 0.37 * k);
    this.paint('gr-minor', 'line-opacity', 0.34 * k);
    this.paint('gr-major-glow', 'line-opacity', 0.1 + 0.34 * k);
    this.paint('gr-major', 'line-opacity', 0.25 + 0.55 * k);
    for (const mins of [5, 10, 15]) {
      const o = (ms.iso && ms.iso[mins]) || 0;
      this.paint('va-iso-' + mins, 'fill-opacity', o * 0.2);
      this.paint('va-iso-line-' + mins, 'line-opacity', o);
    }
    this.paint('va-roads', 'line-opacity', ms.roads || 0);
    this.paint('va-roads-glow', 'line-opacity', (ms.roads || 0) * 0.55);
    this.paint('va-roads2', 'line-opacity', (ms.roads || 0) * 0.7);
    for (const id of this.labelIds) this.paint(id, 'text-opacity', ms.labels ?? 1);
    const routes = ms.routes || EMPTY;
    if (ms.routesKey !== this.cache.routesKey || !sameData(routes, this.data.routes)) {
      this.cache.routesKey = ms.routesKey;
      this.setData('routes', routes);
    }
    const infra = ms.infra || EMPTY;
    if (ms.infraKey !== this.cache.infraKey || !sameData(infra, this.data.infra)) {
      this.cache.infraKey = ms.infraKey;
      this.setData('infra', infra);
    }
    const radar = ms.radar || EMPTY;
    if (ms.radarKey !== this.cache.radarKey || !sameData(radar, this.data.radar)) {
      this.cache.radarKey = ms.radarKey;
      this.setData('radar', radar);
    }
  }

  // Chờ bản đồ vẽ xong toàn bộ ô bản đồ (dùng khi xuất video từng khung)
  settle(timeout = 15000) {
    const m = this.map;
    return new Promise((resolve) => {
      let done = false;
      const finish = () => { if (!done) { done = true; clearTimeout(timer); resolve(); } };
      const timer = setTimeout(finish, timeout);
      m.once('idle', finish);
      m.triggerRepaint();
    });
  }
}
