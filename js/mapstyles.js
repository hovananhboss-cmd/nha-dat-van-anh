// Các mẫu bản đồ tự thiết kế cho video BĐS – dựng trên dữ liệu OpenStreetMap miễn phí của OpenFreeMap
import { ARTISTIC_THEMES } from './themes-artistic.js';
import { imagerySources, imageryLayers } from './imagery.js';
const GLYPHS = 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf';
const OMT = { type: 'vector', url: 'https://tiles.openfreemap.org/planet' };

const NAME = ['coalesce', ['get', 'name:vi'], ['get', 'name'], ['get', 'name:latin']];
const z = (...stops) => ['interpolate', ['exponential', 1.6], ['zoom'], ...stops];
const cls = (...c) => ['match', ['get', 'class'], c, true, false];

// Bảng màu từng mẫu
const THEMES = {
  night: {
    bg: '#0b1324', residential: '#0f1a30', park: '#0f2a26', wood: '#10291f', water: '#0a2d4a', waterLine: '#13436b',
    building: '#1b2a46', buildingTop: '#22355a', buildingOpacity: 0.92,
    minor: '#22324f', minorCase: '#0b1324', major: '#f5b942', majorGlow: '#f59e0b', majorCase: '#3a2a0b', secondary: '#4a6394', midCase: '#0b1324', motorway: '#ffcf5c',
    rail: '#2e4066', text: '#e6edf7', textMajor: '#ffe3a3', halo: '#0b1324', place: '#9fb3d1', waterText: '#5f8fbf',
  },
  day: {
    bg: '#f4f1ea', residential: '#efebe2', park: '#cdeac0', wood: '#bfe2b0', water: '#a6d3f2', waterLine: '#8cc4ec',
    building: '#e2ded6', buildingTop: '#ece8e1', buildingOpacity: 0.95,
    minor: '#ffffff', minorCase: '#d9d3c7', major: '#ffd36b', majorGlow: '#ffc94a', majorCase: '#e0a93a', secondary: '#fff6d8', midCase: '#e3cf9a', motorway: '#ffb84d',
    rail: '#c9c3b8', text: '#3b4252', textMajor: '#1f2937', halo: '#ffffff', place: '#6b7280', waterText: '#3b82c4',
  },
};

function baseLayers(T, { buildings = true } = {}) {
  const L = [];
  L.push({ id: 'bg', type: 'background', paint: { 'background-color': T.bg } });
  L.push({ id: 'residential', type: 'fill', source: 'omt', 'source-layer': 'landuse', filter: cls('residential', 'suburb', 'neighbourhood'), paint: { 'fill-color': T.residential } });
  L.push({ id: 'wood', type: 'fill', source: 'omt', 'source-layer': 'landcover', filter: cls('wood', 'grass', 'farmland'), paint: { 'fill-color': T.wood, 'fill-opacity': 0.7 } });
  L.push({ id: 'park', type: 'fill', source: 'omt', 'source-layer': 'park', paint: { 'fill-color': T.park } });
  L.push({ id: 'water', type: 'fill', source: 'omt', 'source-layer': 'water', paint: { 'fill-color': T.water } });
  L.push({ id: 'waterway', type: 'line', source: 'omt', 'source-layer': 'waterway', paint: { 'line-color': T.waterLine, 'line-width': z(10, 0.5, 16, 3) } });
  if (buildings) {
    L.push({ id: 'building-flat', type: 'fill', source: 'omt', 'source-layer': 'building', maxzoom: 14.5, paint: { 'fill-color': T.building } });
    L.push({
      id: 'building-3d', type: 'fill-extrusion', source: 'omt', 'source-layer': 'building', minzoom: 14,
      paint: {
        'fill-extrusion-color': ['interpolate', ['linear'], ['coalesce', ['get', 'render_height'], 6], 0, T.building, 60, T.buildingTop],
        'fill-extrusion-height': ['coalesce', ['get', 'render_height'], 6],
        'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0],
        'fill-extrusion-opacity': T.buildingOpacity,
      },
    });
  }
  // Đường: viền + lõi theo cấp đường
  const minor = cls('minor', 'service', 'street', 'residential', 'living_street', 'unclassified');
  const mid = cls('tertiary', 'secondary');
  const top = cls('primary', 'trunk', 'motorway');
  L.push({ id: 'road-minor-case', type: 'line', source: 'omt', 'source-layer': 'transportation', filter: minor, minzoom: 13, layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': T.minorCase, 'line-width': z(13, 1.5, 16, 7, 19, 26) } });
  L.push({ id: 'road-minor', type: 'line', source: 'omt', 'source-layer': 'transportation', filter: minor, minzoom: 13, layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': T.minor, 'line-width': z(13, 0.8, 16, 5, 19, 22) } });
  L.push({ id: 'road-mid-case', type: 'line', source: 'omt', 'source-layer': 'transportation', filter: mid, layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': T.midCase, 'line-width': z(10, 1, 15, 6, 19, 30) } });
  L.push({ id: 'road-mid', type: 'line', source: 'omt', 'source-layer': 'transportation', filter: mid, layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': ['match', ['get', 'class'], 'tertiary', T.tertiary || T.secondary, T.secondary], 'line-width': z(10, 0.5, 15, 4.5, 19, 26) } });
  L.push({ id: 'road-major-glow', type: 'line', source: 'omt', 'source-layer': 'transportation', filter: top, layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': T.majorGlow, 'line-width': z(9, 3, 15, 16, 19, 56), 'line-blur': z(9, 3, 15, 9, 19, 28), 'line-opacity': 0.35 } });
  L.push({ id: 'road-major-case', type: 'line', source: 'omt', 'source-layer': 'transportation', filter: top, layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': T.majorCase, 'line-width': z(9, 1.5, 15, 8.5, 19, 36) } });
  L.push({ id: 'road-major', type: 'line', source: 'omt', 'source-layer': 'transportation', filter: top, layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': ['match', ['get', 'class'], 'motorway', T.motorway || T.major, T.major], 'line-width': z(9, 1, 15, 6.5, 19, 32) } });
  L.push({ id: 'rail', type: 'line', source: 'omt', 'source-layer': 'transportation', filter: cls('rail', 'transit'), paint: { 'line-color': T.rail, 'line-width': 1.5, 'line-dasharray': [3, 2] } });
  return L;
}

function labelLayers(T, { roadSize = 1 } = {}) {
  return [
    { id: 'water-name', type: 'symbol', source: 'omt', 'source-layer': 'water_name', layout: { 'text-field': NAME, 'text-font': ['Noto Sans Italic'], 'text-size': 13 }, paint: { 'text-color': T.waterText, 'text-halo-color': T.halo, 'text-halo-width': 1.2 } },
    {
      id: 'road-name-minor', type: 'symbol', source: 'omt', 'source-layer': 'transportation_name', minzoom: 15.5,
      filter: ['!', cls('primary', 'trunk', 'motorway', 'secondary', 'tertiary')],
      layout: { 'symbol-placement': 'line', 'text-field': NAME, 'text-font': ['Noto Sans Regular'], 'text-size': z(15, 10, 19, 14 * roadSize), 'text-max-angle': 30 },
      paint: { 'text-color': T.text, 'text-halo-color': T.halo, 'text-halo-width': 1.4, 'text-opacity': 0.85 },
    },
    {
      id: 'road-name-major', type: 'symbol', source: 'omt', 'source-layer': 'transportation_name', minzoom: 12,
      filter: cls('primary', 'trunk', 'motorway', 'secondary', 'tertiary'),
      layout: { 'symbol-placement': 'line', 'text-field': NAME, 'text-font': ['Noto Sans Bold'], 'text-size': z(12, 10, 16, 14 * roadSize, 19, 19 * roadSize), 'text-max-angle': 30, 'symbol-spacing': 320 },
      paint: { 'text-color': T.textMajor, 'text-halo-color': T.halo, 'text-halo-width': 1.8 },
    },
    {
      // Chỉ hiện tên phường/quận/thành phố – bỏ "KHU PHỐ", "TỔ" gây rối mắt
      id: 'place', type: 'symbol', source: 'omt', 'source-layer': 'place', filter: cls('city', 'town', 'suburb'), maxzoom: 15.5,
      layout: { 'text-field': NAME, 'text-font': ['Noto Sans Bold'], 'text-size': z(10, 12, 15, 16), 'text-transform': 'uppercase', 'text-letter-spacing': 0.08 },
      paint: { 'text-color': T.place, 'text-halo-color': T.halo, 'text-halo-width': 1.5 },
    },
  ];
}

// ---- Chuyển bảng màu MapToPoster thành bảng màu của bộ dựng ----
function hexToRgb(h) { const n = parseInt(h.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
function mix(a, b, t) {
  const A = hexToRgb(a), B = hexToRgb(b);
  return '#' + A.map((v, i) => Math.round(v + (B[i] - v) * t).toString(16).padStart(2, '0')).join('');
}
const lum = (h) => { const [r, g, b] = hexToRgb(h); return (0.299 * r + 0.587 * g + 0.114 * b) / 255; };

function paletteTheme(P) {
  const dark = lum(P.bg) < 0.5;
  return {
    bg: P.bg, residential: mix(P.bg, P.text, 0.03), park: P.parks, wood: P.parks, water: P.water, waterLine: P.water,
    building: mix(P.bg, P.text, dark ? 0.12 : 0.08), buildingTop: mix(P.bg, P.text, dark ? 0.2 : 0.14), buildingOpacity: 0.9,
    minor: P.road_residential, minorCase: P.bg, major: P.road_primary, majorGlow: P.road_primary, majorCase: P.bg,
    secondary: P.road_secondary, tertiary: P.road_tertiary, midCase: P.bg, motorway: P.road_motorway,
    rail: mix(P.bg, P.text, 0.3), text: P.text, textMajor: P.text, halo: P.bg, place: mix(P.text, P.bg, 0.25), waterText: mix(P.text, P.water, 0.4),
  };
}

// 3 bảng màu tối "sang trọng" cho video BĐS (cùng định dạng MapToPoster).
// black_champagne dựa trên Protomaps basemaps flavor "black" (BSD-3-Clause); 2 bảng còn lại tự phối.
const DARK_PALETTES = {
  navy_gold: { bg: '#0B1426', text: '#E8EEF7', water: '#0E2240', parks: '#0F2A24', road_motorway: '#F2C14E', road_primary: '#F2C14E', road_secondary: '#3B5A85', road_tertiary: '#2A4568', road_residential: '#1E3A5F' },
  emerald_noir: { bg: '#0A0F0D', text: '#D8F3E6', water: '#0D1F1C', parks: '#123326', road_motorway: '#C9A227', road_primary: '#2EE59D', road_secondary: '#2A3B35', road_tertiary: '#22312C', road_residential: '#1B2723' },
  black_champagne: { bg: '#141414', text: '#E8E2D4', water: '#2A2A2A', parks: '#181818', road_motorway: '#E8C98A', road_primary: '#E8C98A', road_secondary: '#3A3A3A', road_tertiary: '#2F2F2F', road_residential: '#262626' },
};

function vectorStyle(kind) {
  const T = THEMES[kind] || paletteTheme(DARK_PALETTES[kind] || ARTISTIC_THEMES[kind]);
  return { version: 8, glyphs: GLYPHS, sources: { omt: OMT }, layers: [...baseLayers(T), ...labelLayers(T)] };
}

// Vệ tinh có chỉnh màu điện ảnh: ảnh thật ở tầm gần, phủ xanh đêm và mạng đường phát sáng khi kể chuyện kết nối.
// Độ phủ (ms.grade) do stage.js điều khiển theo từng khung; lớp gr-* là phần chỉ hiện khi phủ.
const ROAD = { 'line-cap': 'round', 'line-join': 'round' };
function satelliteStyle(withLabels, imagery) {
  const raster = { 'raster-fade-duration': 0, 'raster-resampling': 'linear' }; // fade 300 ms làm mỗi khung xuất phải chờ thêm
  const style = {
    version: 8,
    glyphs: GLYPHS,
    sources: { ...imagerySources(imagery), omt: OMT },
    layers: [
      { id: 'bg', type: 'background', paint: { 'background-color': '#101a2b' } },
      ...imageryLayers(imagery, raster),
      { id: 'gr-veil', type: 'background', paint: { 'background-color': '#071226', 'background-opacity': 0 } },
      { id: 'gr-minor', type: 'line', source: 'omt', 'source-layer': 'transportation', minzoom: 13, filter: cls('minor', 'service', 'tertiary'), layout: ROAD, paint: { 'line-color': '#a9c6ee', 'line-width': z(13, 0.4, 16, 1.6, 19, 5), 'line-opacity': 0 } },
      { id: 'gr-major-glow', type: 'line', source: 'omt', 'source-layer': 'transportation', filter: cls('secondary', 'primary', 'trunk', 'motorway'), layout: ROAD, paint: { 'line-color': '#ffb65c', 'line-width': z(10, 4, 15, 12, 19, 26), 'line-blur': z(10, 3, 15, 9, 19, 18), 'line-opacity': 0 } },
      { id: 'gr-major', type: 'line', source: 'omt', 'source-layer': 'transportation', filter: cls('secondary', 'primary', 'trunk', 'motorway'), layout: ROAD, paint: { 'line-color': '#ffe1b0', 'line-width': z(10, 0.7, 15, 2, 19, 6), 'line-opacity': 0 } },
    ],
  };
  if (withLabels) {
    const major = cls('primary', 'trunk', 'motorway', 'secondary', 'tertiary');
    const halo = { 'text-halo-color': 'rgba(6,12,24,.82)', 'text-halo-width': 1.5, 'text-halo-blur': 0.6 };
    style.layers.push(
      { id: 'road-name-major', type: 'symbol', source: 'omt', 'source-layer': 'transportation_name', filter: major, layout: { 'symbol-placement': 'line', 'text-field': NAME, 'text-font': ['Noto Sans Bold'], 'text-size': z(12, 10, 16, 13, 19, 17), 'symbol-spacing': 420, 'text-letter-spacing': 0.04 }, paint: { 'text-color': '#ffffff', ...halo } },
      { id: 'road-name-minor', type: 'symbol', source: 'omt', 'source-layer': 'transportation_name', minzoom: 16.4, filter: ['!', major], layout: { 'symbol-placement': 'line', 'text-field': NAME, 'text-font': ['Noto Sans Regular'], 'text-size': z(16, 10, 19, 14), 'symbol-spacing': 420 }, paint: { 'text-color': '#e6edf8', ...halo } },
      { id: 'place', type: 'symbol', source: 'omt', 'source-layer': 'place', filter: cls('city', 'town', 'suburb'), maxzoom: 15, layout: { 'text-field': NAME, 'text-font': ['Noto Sans Bold'], 'text-size': z(10, 11, 15, 14), 'text-transform': 'uppercase', 'text-letter-spacing': 0.12 }, paint: { 'text-color': '#dbe6f7', ...halo } },
    );
  }
  return style;
}

export { ARTISTIC_THEMES };

export const CUSTOM_STYLES = {
  ...Object.fromEntries(Object.keys(ARTISTIC_THEMES).map((k) => ['art_' + k, () => vectorStyle(k)])),
  night: () => vectorStyle('night'),
  navy_gold: () => vectorStyle('navy_gold'),
  emerald_noir: () => vectorStyle('emerald_noir'),
  black_champagne: () => vectorStyle('black_champagne'),
  day: () => vectorStyle('day'),
  satellite: (imagery) => satelliteStyle(true, imagery),
  satellite_plain: (imagery) => satelliteStyle(false, imagery),
};
