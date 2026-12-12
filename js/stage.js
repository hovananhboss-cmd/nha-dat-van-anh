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
  satellite: { label: '🛰️ Vệ tinh + tên đường (khuyên dùng)', custom: 'satellite', credit: 'Ảnh vệ tinh: Esri, Maxar, Earthstar Geographics · © OpenStreetMap contributors' },
  night: { label: '🌙 Đêm sang trọng', custom: 'night', credit: '© OpenStreetMap · OpenFreeMap', haze: '#0b1324' },
  navy_gold: { label: '🌃 Navy & Gold – xanh đêm ánh vàng', custom: 'navy_gold', credit: '© OpenStreetMap · OpenFreeMap', haze: '#0B1426' },
  emerald_noir: { label: '💎 Emerald Noir – đen ngọc lục bảo', custom: 'emerald_noir', credit: '© OpenStreetMap · OpenFreeMap', haze: '#0A0F0D' },
  black_champagne: { label: '🖤 Đen champagne – tối giản', custom: 'black_champagne', credit: '© OpenStreetMap · OpenFreeMap · Protomaps', haze: '#141414' },
  fiord: { label: '🌊 Fiord xanh navy', url: OFM + 'fiord', credit: '© OpenStreetMap · OpenMapTiles · OpenFreeMap', haze: '#45516E' },
  dark: { label: '⚫ Tối giản xám đen', url: OFM + 'dark', credit: '© OpenStreetMap · OpenMapTiles · OpenFreeMap', haze: '#1f1f1f' },
  day: { label: '☀️ Ngày hiện đại', custom: 'day', credit: '© OpenStreetMap · OpenFreeMap' },
  satellite_plain: { label: '🛰️ Vệ tinh (không chữ)', custom: 'satellite_plain', credit: 'Ảnh vệ tinh: Esri, Maxar, Earthstar Geographics' },
  liberty: { label: 'Đường phố cổ điển', url: OFM + 'liberty', credit: '© OpenStreetMap · OpenFreeMap' },
  positron: { label: 'Tối giản xám', url: OFM + 'positron', credit: '© OpenStreetMap · OpenFreeMap' },
};
// 32 theme nghệ thuật (bảng màu từ MapToPoster JS, MIT)
for (const [k, t] of Object.entries(ARTISTIC_THEMES)) {
  MAP_STYLES['art_' + k] = { label: '🎨 ' + t.name, custom: 'art_' + k, group: 'art', credit: '© OpenStreetMap · OpenFreeMap' };
}

export function styleFor(id) {
  const s = MAP_STYLES[id] || MAP_STYLES.satellite;
  return s.custom ? CUSTOM_STYLES[s.custom]() : s.url;
}

const EMPTY = { type: 'FeatureCollection', features: [] };

export class Stage {
  constructor(container) {
    this.container = container;
    this.map = null;
    this.cache = {};
    this.data = { plot: EMPTY, iso: EMPTY, roads: EMPTY, roads2: EMPTY, infra: EMPTY, routes: EMPTY, radar: EMPTY };
    this.theme = '#e11d48';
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

  setStyle(styleId) {
    if (styleId === this.styleId) return Promise.resolve();
    this.styleId = styleId;
    return new Promise((resolve) => {
      this.map.once('style.load', () => setTimeout(resolve, 50));
      this.map.setStyle(styleFor(styleId), {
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
    m.addLayer({ id: 'va-roads2', type: 'line', source: 'va-roads2', layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': '#fef3c7', 'line-width': 3, 'line-opacity': 0 } });
    m.addLayer({ id: 'va-roads-glow', type: 'line', source: 'va-roads', layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': '#facc15', 'line-width': 16, 'line-blur': 8, 'line-opacity': 0 } });
    m.addLayer({ id: 'va-roads', type: 'line', source: 'va-roads', layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': '#facc15', 'line-width': 6, 'line-opacity': 0 } });
    m.addLayer({ id: 'va-radar-fill', type: 'fill', source: 'va-radar', paint: { 'fill-color': th, 'fill-opacity': 0.12 } });
    m.addLayer({ id: 'va-radar-line', type: 'line', source: 'va-radar', paint: { 'line-color': th, 'line-width': 3, 'line-opacity': 0.9 } });
    // Hạ tầng đang thi công: cam phát sáng + vạch trắng đứt quãng
    const RL = { 'line-cap': 'round', 'line-join': 'round' };
    m.addLayer({ id: 'va-infra-glow', type: 'line', source: 'va-infra', layout: RL,
      paint: { 'line-color': ['get', 'color'], 'line-width': ['case', ['==', ['get', 'kind'], 'link'], 10, 26], 'line-blur': 14, 'line-opacity': 0.6 } });
    m.addLayer({ id: 'va-infra', type: 'line', source: 'va-infra', layout: RL,
      paint: { 'line-color': ['get', 'color'], 'line-width': ['case', ['==', ['get', 'kind'], 'link'], 3, 7] } });
    m.addLayer({ id: 'va-infra-dash', type: 'line', source: 'va-infra', filter: ['!=', ['get', 'kind'], 'link'],
      paint: { 'line-color': '#ffffff', 'line-width': 2, 'line-dasharray': [2, 2.5], 'line-opacity': 0.9 } });
    // Đường dẫn kiểu neon: quầng sáng rộng + viền trắng + lõi màu + chỉ sáng giữa
    const act = (a, b) => ['case', ['get', 'active'], a, b];
    m.addLayer({ id: 'va-route-glow', type: 'line', source: 'va-routes', layout: RL,
      paint: { 'line-color': ['get', 'color'], 'line-width': act(30, 14), 'line-blur': act(16, 9), 'line-opacity': act(0.75, 0.4) } });
    m.addLayer({ id: 'va-route-casing', type: 'line', source: 'va-routes', layout: RL,
      paint: { 'line-color': '#ffffff', 'line-width': act(12, 7), 'line-opacity': act(1, 0.75) } });
    m.addLayer({ id: 'va-route', type: 'line', source: 'va-routes', layout: RL,
      paint: { 'line-color': ['get', 'color'], 'line-width': act(8, 4), 'line-opacity': act(1, 0.85) } });
    m.addLayer({ id: 'va-route-core', type: 'line', source: 'va-routes', layout: RL, filter: ['==', ['get', 'active'], true],
      paint: { 'line-color': '#ffffff', 'line-width': 2.2, 'line-opacity': 0.85 } });
    m.addLayer({ id: 'va-plot-halo', type: 'line', source: 'va-plot', paint: { 'line-color': th, 'line-width': 40, 'line-blur': 30, 'line-opacity': 0 } });
    m.addLayer({ id: 'va-plot-fill', type: 'fill', source: 'va-plot', paint: { 'fill-color': th, 'fill-opacity': 0.35 } });
    m.addLayer({ id: 'va-plot-glow', type: 'line', source: 'va-plot', paint: { 'line-color': th, 'line-width': 12, 'line-blur': 6, 'line-opacity': 0.6 } });
    m.addLayer({ id: 'va-plot-line', type: 'line', source: 'va-plot', paint: { 'line-color': '#ffffff', 'line-width': 3.5 } });
    // Khối 3D phát sáng đánh dấu lô đất (nổi lên giữa các toà nhà khi flycam)
    m.addLayer({ id: 'va-plot-3d', type: 'fill-extrusion', source: 'va-plot',
      paint: { 'fill-extrusion-color': th, 'fill-extrusion-height': 0, 'fill-extrusion-base': 0, 'fill-extrusion-opacity': 0.55 } });
  }

  setTheme(color) {
    this.theme = color;
    const m = this.map;
    if (!m || !m.getLayer('va-plot-fill')) return;
    m.setPaintProperty('va-plot-fill', 'fill-color', color);
    m.setPaintProperty('va-plot-glow', 'line-color', color);
    m.setPaintProperty('va-plot-halo', 'line-color', color);
    m.setPaintProperty('va-radar-fill', 'fill-color', color);
    m.setPaintProperty('va-radar-line', 'line-color', color);
    m.setPaintProperty('va-plot-3d', 'fill-extrusion-color', color);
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
    const pf = ms.plot ?? 1;
    this.paint('va-plot-glow', 'line-opacity', 0.25 + 0.6 * pf);
    // Hào quang phát sáng quanh lô đất
    const g = ms.glow ?? 0.35;
    this.paint('va-plot-halo', 'line-opacity', 0.25 + 0.6 * g);
    this.paint('va-plot-halo', 'line-width', 22 + 30 * g);
    this.paint('va-plot-glow', 'line-width', 8 + 10 * g);
    this.paint('va-plot-fill', 'fill-opacity', 0.25 + 0.3 * Math.max(pf, g));
    const h3 = (ms.plot3d ?? 1) * this.plotHeight;
    this.paint('va-plot-3d', 'fill-extrusion-height', Math.round(h3 * 10) / 10);
    for (const mins of [5, 10, 15]) {
      const o = (ms.iso && ms.iso[mins]) || 0;
      this.paint('va-iso-' + mins, 'fill-opacity', o * 0.28);
      this.paint('va-iso-line-' + mins, 'line-opacity', o);
    }
    this.paint('va-roads', 'line-opacity', ms.roads || 0);
    this.paint('va-roads-glow', 'line-opacity', (ms.roads || 0) * 0.6);
    this.paint('va-roads2', 'line-opacity', (ms.roads || 0) * 0.85);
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
