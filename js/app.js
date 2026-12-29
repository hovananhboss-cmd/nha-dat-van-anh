import {
  parseLatLng, isShortGoogleLink, parseCornerRows, vn2000ToWgs84, autoMeridian, parseLon0, fmtMeridian, MERIDIANS,
  isSelfIntersecting, sortAroundCentroid, edgeLengths, PROVINCES, polygonArea, fmtArea, fmtDist, circlePolygon, centroid, haversine, bboxOf, poiDistance, tripMinutes,
  feature, collection, polygonFC,
} from './geo.js';
import { LANDMARKS, INFRA_LIST, infraNearest } from './regional.js';
import { CATS, unclearName } from './categories.js';
import { fetchSurroundings, geocode, fetchPlaceName, unshortenMapsLink } from './data.js';
import { Stage, MAP_STYLES, styleFor } from './stage.js';
import { fetchRoute, connectRoad, tripTimes, fetchIsochrones, edgeOf, TRAVEL_MODES } from './routing.js';
import { shortlist, pickPois, reviewProject } from './advisor.js';
import { pickImagery, registerCloudless } from './imagery.js';
import { iconSvg } from './icons.js';
import { buildTimeline } from './scenes.js';
import { exportVideo, mixAudio, levelAudio, canExport } from './exporter.js';
import { generateScript, generateSceneScript, TONES } from './script.js';
import { generateAiSceneScript, synthesizeSceneVoice } from './ai-client.js';
import { musicLoop } from './sound.js';
import { VIDEO_LOOKS, lookFonts } from './video-looks.js';
import { createDemoProject } from './demo.js';
import { extractCornerRows, cropCornerImage } from './corners-ocr.js';
import { initStudioUI, syncStudioUI, syncAiModelChoices, updateStep } from './studio-ui.js';
import { initAdminSettings, openAdminSettings } from './admin-settings.js';
import { initViewer, isViewing } from './viewer.js';

const $ = (id) => document.getElementById(id);
const STAGE_SIZES = { '9:16': [540, 960], '16:9': [960, 540], '1:1': [720, 720] };
const OUT = {
  '9:16': { 1080: [1080, 1920], 720: [720, 1280] },
  '16:9': { 1080: [1920, 1080], 720: [1280, 720] },
  '1:1': { 1080: [1080, 1080], 720: [720, 720] },
};
const MAX_POI = 10;
const STORE = 'va-studio-v1';
const FIELDS = ['f_tag', 'f_price', 'f_title', 'f_address', 'f_area', 'f_size', 'f_rooms', 'f_direction', 'f_legal', 'f_extra', 'f_agent', 'f_phone', 'f_place', 'o_place', 'o_madeWith',
  'o_aspect', 'o_style', 'o_mode', 'o_orbit', 'o_block', 'o_clean', 'o_pace', 'o_theme', 'o_preset', 'o_videoLook', 'o_dims', 'o_subs', 'selRadius', 'chkIso', 'selIsoMode', 'o_timing', 'inSpeed', 'selTone', 'inScript', 'musicVol', 'musicTrack', 'aiGender', 'aiSpeed', 'o_autoReadCorners', 'o_bgm', 'o_sfx', 'selRes', 'selProvince', 'inLon0', 'inCorners'];
const USUAL_SPEED = { motor_scooter: '30', auto: '30', bicycle: '15', pedestrian: '5' };
const NEW_FIELD_DEFAULTS = { o_videoLook: 'signature', musicTrack: 'studio', aiGender: 'female', aiSpeed: '1', o_autoReadCorners: true };
const SCENE_KEY = /^(intro|zoomlot|plot|road|iso|scan|radar|poi|overview|region|region-all|infra|media|outro):(?:0|[1-9]\d*)$/;

const state = {
  center: null,
  plot: [],
  pois: [],
  custom: [],
  selected: [],
  roads: [],
  roadSel: [], roadMinor: [],
  lmSel: [],
  lmCustom: [],
  infraSel: [],
  iso: null,
  isoKey: '',
  media: [],
  voice: null, voiceName: '',
  music: null, musicName: '',
  narration: [],
};

let editor, centerMarker, editMode = 'center';
let poiMarkers = [];
let stage, timeline = null, mixed = null, dirty = true;
let revision = 0, projectRevision = 0, buildPromise = null, previewPromise = null, exportPromise = null, coverPromise = null;
let renderingOutput = false;
const fieldDefaults = {};
let storageErrorShown = false;
let playing = false, playT = 0, lastTs = 0;
let audioCtx = null, audioSrc = null;
let exportAbort = null;
let initializing = true, demoTimeline = null, demoActive = false, demoPromise = null, demoEpoch = 0;
let aiTask = null, narrationStatus = new Map();
let narrationContextKey = '';
let musicPreviewSrc = null, musicPreviewGain = null, musicPreviewTrack = '', musicPreviewEpoch = 0;
let narrationPreviewKey = '', narrationPreviewEpoch = 0;
let cornersImage = null, cornersImageUrl = '', ocrTask = null;
const activeTimeline = () => demoActive ? demoTimeline : timeline;

// ---------- tiện ích UI ----------
function toast(msg, err = false, ms = 3800) {
  const t = $('toast');
  t.textContent = msg;
  t.className = 'toast show' + (err ? ' err' : '');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => (t.className = 'toast'), ms);
}
const status = (s) => ($('status').textContent = s || '');
const fmtTime = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const val = (id) => { const el = $(id); return el.type === 'checkbox' ? el.checked : el.value; };
const markDirty = ({ keepMusicPreview = false } = {}) => {
  revision++; dirty = true; mixed = null;
  const contextKey = JSON.stringify({
    center: state.center, plot: state.plot, selected: state.selected.map(getPoi),
    roads: state.roadSel, minor: state.roadMinor, landmarks: state.lmSel, infra: state.infraSel,
    media: state.media.map((m) => m.url), info: info(),
    fields: ['o_mode', 'chkIso', 'selIsoMode', 'selRadius', 'o_timing', 'inSpeed'].map(val),
  }, (key, value) => ['route', 'routeFrom', 'trip', 'connector'].includes(key) ? undefined : value);
  if (narrationContextKey && narrationContextKey !== contextKey && state.narration.some((row) => row.buffer)) {
    clearSceneAudio();
    setAiStatus('Nội dung dự án đã đổi. Hãy kiểm tra kịch bản và tạo lại giọng đọc theo cảnh.');
  }
  narrationContextKey = contextKey;
  if (!initializing) {
    stopDemo(); stopPreview();
    if (!keepMusicPreview) stopMusicPreview();
  }
  cancelAi('Đã dừng AI vì dữ liệu dự án thay đổi.');
  cancelOcr('Đã dừng đọc ảnh vì dữ liệu dự án thay đổi.');
  syncStudioUI();
};
const allPois = () => state.pois.concat(state.custom);
const getPoi = (id) => allPois().find((p) => p.id === id);
const selectedPois = () => state.selected.map(getPoi).filter(Boolean).sort((a, b) => a.dist - b.dist);
const tripSpeed = () => (val('o_timing') === 'speed' ? +val('inSpeed') || 30 : null); // null = số phút theo thời gian thật của tuyến
const origin = () => (state.plot.length >= 3 ? centroid(state.plot) : state.center);

function info() {
  const o = {};
  for (const k of ['tag', 'price', 'title', 'address', 'area', 'size', 'rooms', 'direction', 'legal', 'extra', 'agent', 'phone']) o[k] = val('f_' + k).trim();
  return o;
}

// ---------- lưu / khôi phục ----------
function validateNarration(rows, sceneKeys = null, requireAll = false) {
  if (!Array.isArray(rows)) throw new Error('Dữ liệu dự án không hợp lệ: narration');
  const seen = new Set();
  const next = rows.map((row, i) => {
    if (!row || typeof row !== 'object' || Array.isArray(row) || typeof row.sceneKey !== 'string' || !SCENE_KEY.test(row.sceneKey) || seen.has(row.sceneKey) || typeof row.text !== 'string') {
      throw new Error(`Dữ liệu dự án không hợp lệ: narration[${i}]`);
    }
    if (sceneKeys && !sceneKeys.has(row.sceneKey)) throw new Error('Cảnh không còn trong video: ' + row.sceneKey + '. Hãy tạo lại kịch bản theo cảnh.');
    seen.add(row.sceneKey);
    return { sceneKey: row.sceneKey, text: row.text };
  });
  if (requireAll && sceneKeys && seen.size !== sceneKeys.size) throw new Error('Kịch bản chưa đủ các cảnh trong video. Hãy tạo lại kịch bản.');
  return next;
}

function snapshot() {
  const f = {};
  for (const id of FIELDS) f[id] = val(id);
  const selected = new Set(state.selected);
  const priority = state.pois.filter((p) => selected.has(p.id));
  const pois = priority.concat(state.pois.filter((p) => !selected.has(p.id))).slice(0, 500).map(stripRoute);
  const storedIds = new Set(pois.concat(state.custom).map((p) => p.id));
  return {
    v: 6,
    center: state.center, plot: state.plot, pois, custom: state.custom.map(stripRoute),
    selected: state.selected.filter((id) => storedIds.has(id)), roads: state.roads.filter((r) => state.roadSel.includes(r.name) || state.roadMinor.includes(r.name)).map(({ connector, ...r }) => r), roadSel: state.roadSel, roadMinor: state.roadMinor, plotAreaExact: state.plotAreaExact || 0, plotEdgesExact: state.plotEdgesExact || null,
    lmSel: state.lmSel, lmCustom: state.lmCustom.map(stripRoute), infraSel: state.infraSel, fields: f,
    narration: state.narration.map(({ sceneKey, text }) => ({ sceneKey, text })),
  };
}
function stripRoute(p) { const { route, routeFrom, trip, ...rest } = p; return rest; }
function reportStorageError(error) {
  console.error('Không truy cập được bộ nhớ dự án:', error);
  if (!storageErrorShown) toast('Không thể lưu/đọc dự án trong trình duyệt. Hãy lưu file dự án để tránh mất dữ liệu.', true, 8000);
  storageErrorShown = true;
}
function save() {
  let saved = false;
  try { localStorage.setItem(STORE, JSON.stringify(snapshot())); storageErrorShown = false; saved = true; } catch (e) { reportStorageError(e); }
  syncStudioUI(); renderReview();
  prefetchRoutes();
  return saved;
}

const FAR_TRIP = { mode: 'auto', alternates: 0 }; // kết nối vùng: đi xa bằng ô tô
// Tính sẵn đường đi trong lúc người dùng chọn -> bấm "Dựng & xem trước" không phải chờ
function prefetchRoutes() {
  clearTimeout(prefetchRoutes._t);
  prefetchRoutes._t = setTimeout(async () => {
    if (!state.center || val('o_mode') !== 'flyover') return;
    const o = origin(), mode = val('selIsoMode');
    try {
      await Promise.all([
        ...state.selected.map(getPoi).filter(Boolean).map((p) => fetchRoute(o, p.lngLat, { mode, area: p.area })),
        ...allLandmarks().filter((x) => state.lmSel.includes(x.id) && haversine(o, x.lngLat) <= LM_MAX_KM * 1000).map((l) => fetchRoute(o, l.lngLat, FAR_TRIP)),
      ]);
    } catch (e) { toast('Không tính sẵn được đường đi: ' + e.message, true); }
  }, 1500);
}
function captureFieldDefaults() {
  for (const id of FIELDS) fieldDefaults[id] = val(id);
}

function prepareProject(data) {
  const fail = (path) => { throw new Error('Dữ liệu dự án không hợp lệ: ' + path); };
  const object = (x, path) => { if (!x || typeof x !== 'object' || Array.isArray(x)) fail(path); return x; };
  const text = (x, path, empty = false) => { if (typeof x !== 'string' || (!empty && !x.trim())) fail(path); return x; };
  const number = (x, path, min = 0) => { if (!Number.isFinite(x) || x < min) fail(path); return x; };
  const coordinate = (x, path) => {
    if (!Array.isArray(x) || x.length !== 2 || !Number.isFinite(x[0]) || !Number.isFinite(x[1]) || Math.abs(x[0]) > 180 || Math.abs(x[1]) > 90) fail(path);
    return [...x];
  };
  const array = (x, path) => { if (!Array.isArray(x)) fail(path); return x; };
  const ids = (x, path) => {
    const values = array(x, path).map((id, i) => text(id, `${path}[${i}]`));
    if (new Set(values).size !== values.length) fail(path);
    return values;
  };
  object(data, 'gốc');
  const version = data.v === undefined ? 1 : data.v;
  if (![1, 2, 3, 4, 5, 6].includes(version)) fail('v');
  const point = (p, path, landmark = false) => {
    object(p, path);
    const next = { id: text(p.id, path + '.id'), name: text(p.name, path + '.name'), lngLat: coordinate(p.lngLat, path + '.lngLat') };
    for (const flag of ['custom', 'renamed']) {
      if (p[flag] === undefined) continue;
      if (typeof p[flag] !== 'boolean') fail(`${path}.${flag}`);
      next[flag] = p[flag];
    }
    if (landmark) {
      next.short = p.short === undefined ? next.name : text(p.short, path + '.short');
      next.icon = p.icon === undefined ? '📍' : text(p.icon, path + '.icon');
    } else {
      if (!Object.hasOwn(CATS, p.cat)) fail(path + '.cat');
      next.cat = p.cat;
      next.dist = p.dist === undefined ? 0 : number(p.dist, path + '.dist');
      if (p.area !== undefined) next.area = array(p.area, path + '.area').map((ring, i) => {
        if (array(ring, `${path}.area[${i}]`).length < 4) fail(`${path}.area[${i}]`);
        return ring.map((q, k) => coordinate(q, `${path}.area[${i}][${k}]`));
      });
    }
    return next;
  };
  const next = {
    center: data.center === undefined || data.center === null ? null : coordinate(data.center, 'center'),
    plot: array(data.plot === undefined ? [] : data.plot, 'plot').map((p, i) => coordinate(p, `plot[${i}]`)),
    pois: array(data.pois === undefined ? [] : data.pois, 'pois').map((p, i) => point(p, `pois[${i}]`)),
    custom: array(data.custom === undefined ? [] : data.custom, 'custom').map((p, i) => point(p, `custom[${i}]`)),
    selected: ids(data.selected === undefined ? [] : data.selected, 'selected'),
    roads: array(data.roads === undefined ? [] : data.roads, 'roads').map((r, i) => {
      const path = `roads[${i}]`;
      object(r, path);
      const lines = array(r.lines, path + '.lines').map((line, j) => {
        array(line, `${path}.lines[${j}]`);
        if (line.length < 2) fail(`${path}.lines[${j}]`);
        return line.map((p, k) => coordinate(p, `${path}.lines[${j}][${k}]`));
      });
      if (!lines.length) fail(path + '.lines');
      return { name: text(r.name, path + '.name'), kind: r.kind === undefined ? '' : text(r.kind, path + '.kind', true), dist: r.dist === undefined ? 0 : number(r.dist, path + '.dist'), lines };
    }),
    roadSel: ids(data.roadSel === undefined ? [] : data.roadSel, 'roadSel'),
    roadMinor: ids(data.roadMinor === undefined ? [] : data.roadMinor, 'roadMinor'),
    plotAreaExact: data.plotAreaExact === undefined ? 0 : number(data.plotAreaExact, 'plotAreaExact'),
    plotEdgesExact: data.plotEdgesExact === undefined || data.plotEdgesExact === null ? null : array(data.plotEdgesExact, 'plotEdgesExact').map((n, i) => number(n, `plotEdgesExact[${i}]`)),
    lmSel: ids(data.lmSel === undefined ? [] : data.lmSel, 'lmSel'),
    lmCustom: array(data.lmCustom === undefined ? [] : data.lmCustom, 'lmCustom').map((p, i) => point(p, `lmCustom[${i}]`, true)),
    infraSel: ids(data.infraSel === undefined ? [] : data.infraSel, 'infraSel'),
    narration: validateNarration(data.narration === undefined ? [] : data.narration),
    iso: null, isoKey: '',
  };
  if (next.plotEdgesExact && next.plotEdgesExact.length !== next.plot.length) fail('plotEdgesExact');
  const poiIds = next.pois.concat(next.custom).map((p) => p.id);
  if (new Set(poiIds).size !== poiIds.length) fail('pois/custom.id');
  const landmarkIds = LANDMARKS.concat(next.lmCustom).map((p) => p.id);
  if (new Set(landmarkIds).size !== landmarkIds.length) fail('lmCustom.id');
  next.selected = next.selected.filter((id) => poiIds.includes(id));
  next.roadSel = next.roadSel.filter((name) => next.roads.some((r) => r.name === name));
  next.roadMinor = next.roadMinor.filter((name) => next.roads.some((r) => r.name === name));
  next.lmSel = next.lmSel.filter((id) => landmarkIds.includes(id));
  next.infraSel = next.infraSel.filter((id) => INFRA_LIST.some((f) => f.id === id));
  if (next.selected.length > MAX_POI) fail('selected (tối đa 10 tiện ích)');
  if (next.roadSel.length > 3 || next.roadMinor.length > 3 || next.roadSel.some((name) => next.roadMinor.includes(name))) fail('roadSel/roadMinor');
  if (next.lmSel.length > 6) fail('lmSel (tối đa 6 điểm mốc)');
  const suppliedFields = data.fields === undefined ? {} : object(data.fields, 'fields');
  const fields = { ...fieldDefaults };
  for (const id of FIELDS) {
    if (!Object.hasOwn(suppliedFields, id)) continue;
    const value = suppliedFields[id], el = $(id);
    if (el.type === 'checkbox') { if (typeof value !== 'boolean') fail('fields.' + id); }
    else {
      text(value, 'fields.' + id, true);
      if (el.tagName === 'SELECT' && !Array.from(el.options).some((o) => o.value === value)) fail('fields.' + id);
      if (el.type === 'color' && !/^#[0-9a-f]{6}$/i.test(value)) fail('fields.' + id);
      if (el.type === 'number' || el.type === 'range') {
        const n = Number(value);
        if (!value.trim() || !Number.isFinite(n) || (el.min !== '' && n < Number(el.min)) || (el.max !== '' && n > Number(el.max))) fail('fields.' + id);
      }
    }
    fields[id] = value;
  }
  if (version < 2) { fields.o_style = 'satellite'; fields.o_orbit = '360'; }
  if (version < 3) {
    // v3: kết nối vùng / hạ tầng không còn chọn sẵn – chỉ bỏ nếu người dùng chưa đổi gì so với mặc định cũ
    const same = (a, b) => a.length === b.length && b.every((x) => a.includes(x));
    if (same(next.lmSel, ['tdm_center', 'hcm_center', 'tsn', 'long_thanh', 'cat_lai'])) next.lmSel = [];
    if (same(next.infraSel, INFRA_LIST.map((x) => x.id))) next.infraSel = [];
  }
  if (version < 4) Object.assign(fields, NEW_FIELD_DEFAULTS);
  // v5: đồ hoạ ánh kim – màu đỏ mặc định cũ đổi sang màu của phong cách đang chọn, màu người dùng tự chọn giữ nguyên
  if (version < 5 && fields.o_theme.toLowerCase() === '#e11d48') fields.o_theme = VIDEO_LOOKS[fields.o_videoLook].theme;
  // v6: số phút tính sát thực tế; ai đã tự đặt tốc độ riêng thì giữ cách tính đó
  if (version < 6) fields.o_timing = Object.values(USUAL_SPEED).includes(String(fields.inSpeed)) ? 'real' : 'speed';
  return { next, fields };
}

function restore(data, clearResources = false) {
  const { next, fields } = prepareProject(data);
  if (clearResources && (exportPromise || coverPromise)) throw new Error('Hãy chờ hoặc huỷ xuất video/ảnh trước khi mở dự án.');
  if (clearResources) clearProjectResources();
  Object.assign(state, next);
  for (const [id, v] of Object.entries(fields)) {
    const el = $(id);
    if (!el) continue;
    if (el.type === 'checkbox') el.checked = v; else el.value = v;
  }
  projectRevision++;
  markDirty();
  narrationStatus.clear();
  renderSceneScripts();
}

// ---------- bản đồ chỉnh sửa ----------
function initEditor() {
  editor = new maplibregl.Map({
    container: 'editorMap',
    style: styleFor('liberty'),
    center: state.center || [106.7009, 10.7769],
    zoom: state.center ? 16 : 11,
    attributionControl: { compact: true },
  });
  editor.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
  editor.addControl(new maplibregl.GeolocateControl({ positionOptions: { enableHighAccuracy: true } }), 'top-right');
  editor.on('style.load', addEditorLayers);
  editor.on('click', onEditorClick);
  const el = document.createElement('div');
  el.className = 'va-center-pin';
  el.setAttribute('role', 'img'); el.setAttribute('aria-label', 'Ghim vị trí lô đất');
  centerMarker = new maplibregl.Marker({ element: el, draggable: true, anchor: 'bottom' });
  centerMarker.on('dragend', () => { const ll = centerMarker.getLngLat(); setCenter([ll.lng, ll.lat], false); });
  if (state.center) centerMarker.setLngLat(state.center).addTo(editor);
}

function addEditorLayers() {
  const m = editor;
  m.addSource('e-plot', { type: 'geojson', data: plotFC() });
  m.addSource('e-corners', { type: 'geojson', data: cornersFC() });
  m.addSource('e-radius', { type: 'geojson', data: radiusFC() });
  m.addSource('e-preview', { type: 'geojson', data: polygonFC(cornerResult) });
  m.addLayer({ id: 'e-radius', type: 'line', source: 'e-radius', paint: { 'line-color': '#c0760c', 'line-width': 1.5, 'line-dasharray': [3, 2], 'line-opacity': 0.7 } });
  m.addLayer({ id: 'e-plot-fill', type: 'fill', source: 'e-plot', paint: { 'fill-color': '#c0760c', 'fill-opacity': 0.3 } });
  m.addLayer({ id: 'e-plot-line', type: 'line', source: 'e-plot', paint: { 'line-color': '#c0760c', 'line-width': 2.5 } });
  m.addLayer({ id: 'e-preview-fill', type: 'fill', source: 'e-preview', paint: { 'fill-color': '#f59e0b', 'fill-opacity': 0.25 } });
  m.addLayer({ id: 'e-preview-line', type: 'line', source: 'e-preview', paint: { 'line-color': '#d97706', 'line-width': 3, 'line-dasharray': [2, 1.5] } });
  m.addLayer({ id: 'e-corners', type: 'circle', source: 'e-corners', paint: { 'circle-radius': 5, 'circle-color': '#fff', 'circle-stroke-color': '#c0760c', 'circle-stroke-width': 2 } });
}

function plotFC() {
  return state.plot.length === 2 ? collection([feature('LineString', state.plot)]) : polygonFC(state.plot);
}
const cornersFC = () => collection(state.plot.map((c) => feature('Point', c)));
const radiusFC = () => collection(state.center ? [feature('LineString', circlePolygon(state.center, +val('selRadius')))] : []);
function refreshEditor() {
  if (!editor || !editor.getSource('e-plot')) return;
  editor.getSource('e-plot').setData(plotFC());
  editor.getSource('e-corners').setData(cornersFC());
  editor.getSource('e-radius').setData(radiusFC());
  const a = state.plot.length >= 3 ? (state.plotAreaExact > 0 ? state.plotAreaExact : polygonArea(state.plot)) : 0;
  $('plotArea').textContent = a ? `Diện tích đo: ${fmtArea(a)} · ${state.plot.length} góc` : state.plot.length ? `${state.plot.length} góc` : '';
  refreshPoiMarkers();
}

function refreshPoiMarkers() {
  poiMarkers.forEach((m) => m.remove());
  poiMarkers = state.selected.map(getPoi).filter(Boolean).map((p) => {
    const el = document.createElement('div');
    el.className = 'va-poi-pin';
    el.style.background = CATS[p.cat].color;
    el.innerHTML = iconSvg(CATS[p.cat].icon);
    el.title = p.name;
    return new maplibregl.Marker({ element: el }).setLngLat(p.lngLat).addTo(editor);
  });
}

function onEditorClick(e) {
  const ll = [e.lngLat.lng, e.lngLat.lat];
  if (editMode === 'center') setCenter(ll, false);
  else if (editMode === 'plot') {
    state.plot.push(ll);
    if (!state.center) setCenter(ll, false);
    afterPlotChange();
  } else if (editMode === 'poi') {
    const name = prompt('Tên tiện ích (VD: Trường THCS Lê Lợi):');
    if (!name) return;
    const keys = Object.keys(CATS);
    const menu = keys.map((k, i) => `${i + 1}. ${CATS[k].label}`).join('\n');
    const pick = prompt('Chọn loại (nhập số):\n' + menu, String(keys.length));
    const cat = keys[(parseInt(pick, 10) || keys.length) - 1] || 'custom';
    const p = { id: 'custom/' + Date.now(), name: name.trim(), cat, lngLat: ll, dist: state.center ? haversine(state.center, ll) : 0, custom: true };
    state.custom.push(p);
    if (state.selected.length < MAX_POI) state.selected.push(p.id);
    renderPoiList();
    refreshEditor();
    markDirty(); save();
  }
}

// exact: diện tích và cạnh tính từ X,Y của sổ; ranh vẽ tay thì tự đo
function afterPlotChange(exact = {}) {
  state.plotAreaExact = exact.area || 0;
  state.plotEdgesExact = exact.edges || null;
  for (const p of allPois()) p.route = p.trip = null;
  refreshEditor();
  markDirty(); save();
}

// Hiện lại vị trí app đang dùng (toạ độ kiểu Google Maps, ~0,1 m) để đối chiếu; dán lại ô này vẫn ra đúng điểm
function showCenter(ll) {
  $('inLink').value = `${ll[1].toFixed(6)}, ${ll[0].toFixed(6)}`;
}

function setCenter(ll, fly = true) {
  // Dời xa thì tên khu vực cũ không còn đúng; lần quét sau sẽ tra lại.
  if (state.center && haversine(state.center, ll) > 300) $('f_place').value = '';
  state.center = ll;
  showCenter(ll);
  centerMarker.setLngLat(ll).addTo(editor);
  if (fly) editor.flyTo({ center: ll, zoom: 17.5 });
  for (const p of allPois()) { p.dist = poiDistance(ll, p); p.route = p.trip = null; }
  state.iso = null;
  refreshEditor();
  renderPoiList();
  renderRegional();
  markDirty(); save();
}

function setEditMode(m) {
  editMode = m;
  for (const b of $('editMode').querySelectorAll('button')) b.classList.toggle('on', b.dataset.mode === m);
  $('modeHint').textContent = {
    center: 'Chạm lên bản đồ (hoặc kéo ghim đỏ) để đặt vị trí chính xác.',
    plot: 'Chạm lần lượt vào từng góc của lô đất (theo chiều kim đồng hồ). Nên chuyển sang “Vệ tinh” và phóng to để vẽ chuẩn.',
    poi: 'Chạm vào vị trí tiện ích còn thiếu để thêm (trường, chợ, KCN…).',
  }[m];
  editor.getCanvas().style.cursor = m === 'center' ? '' : 'crosshair';
}

// ---------- tiện ích ----------
// Bộ màu đồng bộ: mono = mọi tiện ích dùng màu chủ đạo (phân biệt bằng biểu tượng)
const PRESETS = { gold: { theme: '#d4af37', mono: true }, modern: { theme: '#2563eb', mono: true }, neon: { theme: '#22d3ee', mono: false } };
// Hỏi thời gian đi thật tới các điểm gần nhất từng loại (một yêu cầu) để gợi ý và ghi trong danh sách
async function loadTrips() {
  const project = projectRevision, o = origin(), mode = val('selIsoMode');
  const list = [...new Set([...shortlist(state.pois), ...selectedPois()])];
  const times = await tripTimes(o, list, { mode });
  if (project !== projectRevision || mode !== val('selIsoMode') || String(o) !== String(origin())) return false;
  for (const p of list) p.trip = times.get(p.id) || null;
  return true;
}

function autoPick() {
  state.selected = state.custom.map((p) => p.id).concat(pickPois(state.pois)).slice(0, MAX_POI);
  // gợi ý đường chính: đường cấp lớn gần nhất (danh sách giờ có cả đường nhỏ trong khu dân cư)
  const main = state.roads.find((r) => /^(motorway|trunk|primary|secondary|tertiary)$/.test(r.kind)) || state.roads[0];
  state.roadSel = main ? [main.name] : [];
  renderPoiList(); renderRoads(); refreshEditor(); markDirty(); save();
}

function renderPoiList() {
  const box = $('poiList');
  const q = $('poiFilter').value.trim().toLowerCase();
  const cf = $('poiCatFilter').value;
  $('poiCount').textContent = state.selected.length;
  const speed = tripSpeed();
  const list = allPois().filter((p) => (!q || p.name.toLowerCase().includes(q)) && (!cf || p.cat === cf));
  if (!list.length) {
    box.innerHTML = `<p class="empty">${allPois().length ? 'Không có kết quả phù hợp.' : 'Chưa có dữ liệu – bấm “Quét tiện ích”.'}</p>`;
    return;
  }
  const groups = {};
  for (const p of list) (groups[p.cat] = groups[p.cat] || []).push(p);
  const frag = document.createDocumentFragment();
  for (const cat of Object.keys(CATS)) {
    const g = groups[cat];
    if (!g) continue;
    g.sort((a, b) => a.dist - b.dist);
    const head = document.createElement('div');
    head.className = 'cat';
    head.innerHTML = iconSvg(CATS[cat].icon);
    head.append(` ${CATS[cat].label} (${g.length})`);
    frag.appendChild(head);
    const show = q || cf ? g : g.filter((p, i) => i < 8 || state.selected.includes(p.id));
    for (const p of show) {
      const on = state.selected.includes(p.id);
      const row = document.createElement('label');
      row.className = 'poi-item' + (on ? ' on' : '');
      row.innerHTML = `<input type="checkbox" ${on ? 'checked' : ''}><span></span><span class="d"></span>`;
      row.children[1].textContent = p.name + (p.custom ? ' (tự thêm)' : '');
      if (unclearName(p)) { row.classList.add('unclear'); row.title = 'Tên chưa cho biết rõ đây là gì, nên xác minh trước khi dùng'; }
      const trip = p.route || p.trip;
      row.children[2].textContent = trip ? `${fmtDist(trip.distance)} · ${tripMinutes(trip, speed)} phút` : `cách ${fmtDist(p.dist)}`;
      row.children[0].addEventListener('change', () => togglePoi(p.id));
      const tool = (icon, title, run) => {
        const x = document.createElement('button');
        x.type = 'button'; x.className = 'x'; x.dataset.icon = icon; x.title = title;
        x.setAttribute('aria-label', `${title}: ${p.name}`);
        x.onclick = (e) => { e.preventDefault(); run(); }; // nút nằm trong label, không để bật/tắt ô chọn
        row.appendChild(x);
      };
      if (on) tool('edit', 'Sửa tên', () => renamePoi(p));
      if (p.custom) tool('close', 'Xoá điểm tự thêm', () => {
        state.custom = state.custom.filter((c) => c.id !== p.id);
        state.selected = state.selected.filter((id) => id !== p.id);
        renderPoiList(); refreshEditor(); markDirty(); save();
      });
      frag.appendChild(row);
    }
  }
  box.innerHTML = '';
  box.appendChild(frag);
}

// Tên trên bản đồ có thể sai chính tả hoặc đã đổi chủ: cho sửa, và giữ tên đã sửa khi quét lại
function renamePoi(p) {
  const name = prompt('Tên hiện trong video:', p.name)?.trim().slice(0, 80);
  if (!name || name === p.name) return;
  p.name = name; p.renamed = true;
  renderPoiList(); refreshEditor(); markDirty(); save();
}

function togglePoi(id) {
  const i = state.selected.indexOf(id);
  if (i >= 0) state.selected.splice(i, 1);
  else {
    if (state.selected.length >= MAX_POI) { renderPoiList(); return toast(`Chỉ chọn tối đa ${MAX_POI} tiện ích để video gọn và dễ xem.`); }
    state.selected.push(id);
  }
  renderPoiList(); refreshEditor(); markDirty(); save();
}

const LM_MAX_KM = 80, INFRA_MAX_KM = 40;
const LM_COLORS = ['#22d3ee', '#a78bfa', '#f472b6', '#facc15', '#34d399', '#fb923c'];
const INFRA_COLORS = ['#f97316', '#ef4444', '#e879f9'];
const allLandmarks = () => LANDMARKS.concat(state.lmCustom);

function renderRegional() {
  const o = state.center ? origin() : null;
  const box = $('lmList');
  box.innerHTML = '';
  for (const l of allLandmarks()) {
    const d = o ? haversine(o, l.lngLat) : 0;
    const far = o && d > LM_MAX_KM * 1000;
    const on = state.lmSel.includes(l.id);
    const b = document.createElement('button');
    b.className = on && !far ? 'on' : '';
    b.disabled = far;
    b.innerHTML = iconSvg(l.icon);
    b.append(` ${l.name}${o ? ', ' + fmtDist(d) : ''}${l.custom ? ' ✕' : ''}`);
    b.setAttribute('aria-pressed', String(on && !far));
    b.title = l.custom ? 'Điểm tự thêm – bấm để xoá' : '';
    b.onclick = () => {
      const i = state.lmSel.indexOf(l.id);
      if (i >= 0) {
        state.lmSel.splice(i, 1);
        if (l.custom) state.lmCustom = state.lmCustom.filter((x) => x.id !== l.id); // bỏ chọn điểm tự thêm = xoá
      } else {
        if (state.lmSel.length >= 6) return toast('Chọn tối đa 6 điểm mốc để video gọn.');
        state.lmSel.push(l.id);
      }
      renderRegional(); markDirty(); save();
    };
    box.appendChild(b);
  }
  const ib = $('infraList');
  ib.innerHTML = '';
  for (const f of INFRA_LIST) {
    const nr = o ? infraNearest(f.id, o) : null;
    const far = nr && nr.dist > INFRA_MAX_KM * 1000;
    const on = state.infraSel.includes(f.id);
    const b = document.createElement('button');
    b.className = on && !far ? 'on' : '';
    b.disabled = far;
    b.textContent = `${f.name}${nr ? ', cách ' + fmtDist(nr.dist) : ''}`;
    b.setAttribute('aria-pressed', String(on && !far));
    b.onclick = () => {
      const i = state.infraSel.indexOf(f.id);
      if (i >= 0) state.infraSel.splice(i, 1); else state.infraSel.push(f.id);
      renderRegional(); markDirty(); save();
    };
    ib.appendChild(b);
  }
}

function renderRoads() {
  const box = $('roadList');
  if (!state.roads.length) { box.innerHTML = '<p class="empty">Tên đường hiện ở đây sau khi quét.</p>'; return; }
  box.innerHTML = '';
  for (const r of state.roads) {
    const b = document.createElement('button');
    const on = state.roadSel.includes(r.name), minor = state.roadMinor.includes(r.name);
    b.className = on ? 'on' : minor ? 'minor' : '';
    b.textContent = `${on ? 'Chính: ' : minor ? 'Phụ: ' : ''}${r.name}, ${fmtDist(r.dist)}`;
    // bấm lần lượt: chưa chọn → chính → phụ → bỏ chọn (nhóm nào đủ 3 thì bỏ qua nhóm đó)
    b.onclick = () => {
      const drop = (arr) => arr.splice(arr.indexOf(r.name), 1);
      if (on) { drop(state.roadSel); if (state.roadMinor.length < 3) state.roadMinor.push(r.name); }
      else if (minor) drop(state.roadMinor);
      else if (state.roadSel.length < 3) state.roadSel.push(r.name);
      else if (state.roadMinor.length < 3) state.roadMinor.push(r.name);
      else return toast('Đã chọn đủ 3 đường chính và 3 đường phụ. Bỏ bớt một đường trước.');
      renderRoads(); markDirty(); save();
    };
    box.appendChild(b);
  }
}

// Điền tên phường/tỉnh cho cảnh mở đầu; chữ người dùng tự gõ được giữ nguyên, tra lỗi thì để trống.
async function fillPlaceName() {
  if (val('f_place').trim()) return;
  try {
    const place = await fetchPlaceName(origin());
    if (place && !val('f_place').trim()) $('f_place').value = place;
  } catch (e) { console.warn('Không tra được tên khu vực:', e.message); }
}

async function scan() {
  if (!state.center) return toast('Hãy xác định vị trí ở bước 1 trước.', true);
  const btn = $('btnScan');
  btn.disabled = true;
  btn.textContent = 'Đang quét, tối đa khoảng 30 giây';
  const project = projectRevision;
  try {
    const radius = +val('selRadius');
    const res = await fetchSurroundings(origin(), radius, 5000, (m) => (btn.textContent = m));
    if (project !== projectRevision) return;
    await fillPlaceName();
    if (project !== projectRevision) return;
    const keep = new Set(state.selected), renamed = new Map(state.pois.filter((p) => p.renamed).map((p) => [p.id, p.name]));
    state.pois = res.pois.slice(0, 600);
    for (const p of state.pois) if (renamed.has(p.id)) Object.assign(p, { name: renamed.get(p.id), renamed: true });
    state.roads = res.roads;
    state.selected = state.selected.filter((id) => getPoi(id));
    state.roadSel = state.roadSel.filter((n) => state.roads.some((r) => r.name === n));
    state.roadMinor = state.roadMinor.filter((n) => state.roads.some((r) => r.name === n));
    btn.textContent = 'Đang tính thời gian đi thật…';
    await loadTrips();
    if (project !== projectRevision) return;
    if (!keep.size || !state.selected.length) autoPick();
    renderPoiList(); renderRoads(); refreshEditor();
    if (!res.pois.length) toast('Không tìm thấy tiện ích nào trong bán kính này. Thử tăng bán kính, hoặc thêm bằng tay (nút “Thêm tiện ích”).', true, 7000);
    else toast(`Tìm thấy ${res.pois.length} tiện ích và ${res.roads.length} tuyến đường trong ${res.seconds.toFixed(1).replace('.', ',')} giây (nguồn: ${res.sources.join(' + ')}). Đã gợi ý sẵn – bạn chỉnh lại tuỳ ý.`, false, 6000);
    markDirty(); save();
    document.dispatchEvent(new CustomEvent('va:scan-complete', { bubbles: true }));
  } catch (e) {
    toast(e.message || String(e), true, 6000);
  } finally {
    btn.disabled = false;
    btn.textContent = 'Quét tiện ích';
  }
}

// ---------- ảnh / video ----------
function releaseMedia(m) {
  if (m.type === 'video') m.el.pause();
  m.el.removeAttribute('src');
  if (m.type === 'video') m.el.load();
  URL.revokeObjectURL(m.url);
}

function clearProjectResources() {
  cancelAi('Đã dừng AI khi mở dự án.');
  stopDemo(); stopMusicPreview();
  stopPreview();
  clearDownload();
  if (recorder) {
    const active = recorder;
    recorder = null;
    active.onstop = null;
    if (active.state !== 'inactive') active.stop();
    active.stream.getTracks().forEach((t) => t.stop());
  }
  $('btnRecord').textContent = 'Thu âm';
  $('btnRecord').classList.remove('primary');
  for (const m of state.media) releaseMedia(m);
  for (const el of $('mediaList').querySelectorAll('img,video')) {
    if (el.tagName === 'VIDEO') el.pause();
    el.removeAttribute('src');
    if (el.tagName === 'VIDEO') el.load();
  }
  state.media = [];
  state.voice = null; state.voiceName = '';
  state.music = null; state.musicName = '';
  state.narration = [];
  narrationStatus.clear();
  clearCornersImage();
  timeline = null; mixed = null; playT = 0;
  renderMedia(); renderAudioInfo();
  for (const id of ['fileMedia', 'fileVoice', 'fileMusic']) $(id).value = '';
  $('scrub').value = 0;
  $('timeText').textContent = '0:00 / 0:00';
  status('');
}

async function addMedia(files) {
  const project = projectRevision;
  for (const f of files) {
    if (project !== projectRevision) return;
    const isVideo = f.type.startsWith('video');
    const count = state.media.filter((m) => m.type === (isVideo ? 'video' : 'image')).length;
    if (isVideo ? count >= 3 : count >= 6) { toast(isVideo ? 'Tối đa 3 video.' : 'Tối đa 6 ảnh.'); continue; }
    const url = URL.createObjectURL(f);
    if (isVideo) {
      const v = document.createElement('video');
      v.muted = true; v.playsInline = true; v.preload = 'auto'; v.src = url; v.crossOrigin = 'anonymous';
      try {
        await new Promise((resolve, reject) => {
          const timer = setTimeout(() => { finish(); reject(new Error('Video tải quá lâu.')); }, 8000);
          const finish = () => { clearTimeout(timer); v.onloadeddata = null; v.onerror = null; };
          v.onloadeddata = () => { finish(); resolve(); };
          v.onerror = () => { finish(); reject(new Error('Không đọc được video.')); };
        });
      } catch (e) { releaseMedia({ type: 'video', el: v, url }); toast(e.message + ' ' + f.name, true); continue; }
      if (project !== projectRevision) { releaseMedia({ type: 'video', el: v, url }); return; }
      state.media.push({ type: 'video', el: v, url, duration: v.duration || 4, name: f.name });
    } else {
      const img = new Image();
      img.src = url;
      try { await img.decode(); } catch (e) { releaseMedia({ type: 'image', el: img, url }); toast('Không đọc được ảnh: ' + f.name, true); continue; }
      if (project !== projectRevision) { releaseMedia({ type: 'image', el: img, url }); return; }
      state.media.push({ type: 'image', el: img, url, name: f.name });
    }
  }
  renderMedia(); markDirty();
}
function renderMedia() {
  const box = $('mediaList');
  box.innerHTML = '';
  state.media.forEach((m, i) => {
    const d = document.createElement('div');
    d.className = 'm';
    const el = m.type === 'video' ? document.createElement('video') : document.createElement('img');
    el.src = m.url;
    if (m.type === 'video') { el.muted = true; }
    d.appendChild(el);
    const x = document.createElement('button');
    x.textContent = '✕';
    x.onclick = () => { const [removed] = state.media.splice(i, 1); releaseMedia(removed); renderMedia(); markDirty(); };
    d.appendChild(x);
    const ord = document.createElement('div');
    ord.className = 'ord';
    for (const [lbl, dir] of [['◀', -1], ['▶', 1]]) {
      const b = document.createElement('button');
      b.textContent = lbl;
      b.onclick = () => {
        const j = i + dir;
        if (j < 0 || j >= state.media.length) return;
        [state.media[i], state.media[j]] = [state.media[j], state.media[i]];
        renderMedia(); markDirty();
      };
      ord.appendChild(b);
    }
    d.appendChild(ord);
    box.appendChild(d);
  });
}

// ---------- âm thanh ----------
function actx() {
  if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
  return audioCtx;
}
async function decodeFile(file) {
  const buf = await file.arrayBuffer();
  return await actx().decodeAudioData(buf);
}
function renderAudioInfo() {
  $('voiceInfo').textContent = state.voice ? `${state.voiceName} · ${state.voice.duration.toFixed(1)}s` : '';
  $('btnClearVoice').hidden = !state.voice;
  $('musicInfo').textContent = state.music ? state.musicName : '';
  $('btnClearMusic').hidden = !state.music;
}
function clearSceneAudio() {
  for (const row of state.narration) { delete row.buffer; delete row.duration; delete row.voiceKey; }
  narrationStatus.clear(); renderSceneScripts();
}

function stopMusicPreview() {
  musicPreviewEpoch++;
  if (musicPreviewSrc) {
    musicPreviewSrc.onended = null;
    musicPreviewSrc.stop(); musicPreviewSrc.disconnect(); musicPreviewSrc = null;
  }
  if (musicPreviewGain) { musicPreviewGain.disconnect(); musicPreviewGain = null; }
  musicPreviewTrack = '';
  $('btnMusicPreview').textContent = 'Nghe thử';
  $('btnMusicPreview').setAttribute('aria-pressed', 'false');
  syncStudioUI();
}

async function previewMusic() {
  if (exportPromise || coverPromise) return toast('Hãy chờ xuất video/ảnh xong trước khi nghe thử nhạc.', true);
  const track = val('musicTrack');
  if (musicPreviewTrack === track) { stopMusicPreview(); return; }
  stopMusicPreview(); stopPreview();
  musicPreviewTrack = track;
  const epoch = musicPreviewEpoch;
  $('btnMusicPreview').textContent = 'Đang chuẩn bị…';
  try {
    const ctx = actx();
    await ctx.resume();
    const buffer = await musicLoop(ctx.sampleRate, track);
    if (epoch !== musicPreviewEpoch) return;
    musicPreviewSrc = ctx.createBufferSource();
    musicPreviewGain = ctx.createGain();
    musicPreviewGain.gain.value = +val('musicVol');
    musicPreviewSrc.buffer = buffer; musicPreviewSrc.loop = true;
    musicPreviewSrc.connect(musicPreviewGain).connect(ctx.destination);
    musicPreviewSrc.start();
    $('btnMusicPreview').textContent = 'Dừng nghe thử';
    $('btnMusicPreview').setAttribute('aria-pressed', 'true');
    syncStudioUI();
  } catch (e) {
    if (epoch !== musicPreviewEpoch) return;
    stopMusicPreview(); toast('Không nghe thử được nhạc: ' + e.message, true);
  }
}

const SCENE_LABELS = { intro: 'Mở đầu', zoomlot: 'Cận cảnh lô đất', plot: 'Flycam lô đất', road: 'Đường kết nối', iso: 'Vùng di chuyển', scan: 'Quét tiện ích', radar: 'Tiện ích quanh đây', poi: 'Dẫn đường tiện ích', overview: 'Toàn cảnh', region: 'Kết nối vùng', 'region-all': 'Tổng quan kết nối', infra: 'Hạ tầng', media: 'Ảnh / video', outro: 'Kết thúc' };
function keyedScenes(tl = timeline) {
  const counts = new Map();
  return (tl?.scenes || []).map((scene) => {
    const occurrence = counts.get(scene.name) || 0;
    counts.set(scene.name, occurrence + 1);
    return { ...scene, sceneKey: `${scene.name}:${occurrence}` };
  });
}

function renderSceneScripts() {
  const box = $('sceneScripts');
  box.innerHTML = '';
  const scenes = keyedScenes();
  for (const row of state.narration) {
    const holder = document.createElement('div');
    holder.className = 'scene-script-row';
    const label = document.createElement('label');
    label.textContent = `${SCENE_LABELS[row.sceneKey.split(':')[0]]} · ${Number(row.sceneKey.split(':')[1]) + 1}`;
    const input = document.createElement('textarea');
    input.rows = 3; input.value = row.text;
    input.setAttribute('aria-label', 'Lời đọc ' + label.textContent);
    input.maxLength = 600;
    const timing = document.createElement('p');
    timing.className = 'hint';
    const updateTiming = () => {
      const scene = scenes.find((item) => item.sceneKey === row.sceneKey);
      const words = row.text.trim() ? row.text.trim().split(/\s+/).length : 0;
      timing.textContent = `${words} từ · đọc khoảng ${(words / 3).toFixed(1)} giây${scene ? ` · cảnh ${scene.dur.toFixed(1)} giây` : ' · cảnh đã thay đổi, cần dựng lại'}`;
    };
    updateTiming();
    const detail = document.createElement('p');
    detail.className = 'hint';
    detail.textContent = narrationStatus.get(row.sceneKey) || (row.buffer ? `Giọng AI · ${row.duration.toFixed(1)} giây` : 'Chưa có giọng đọc cho cảnh này.');
    input.oninput = () => {
      if (!state.narration.includes(row)) return;
      row.text = input.value;
      delete row.buffer; delete row.duration;
      narrationStatus.set(row.sceneKey, 'Đã sửa lời đọc; cần tạo lại giọng AI cho cảnh này.');
      detail.textContent = narrationStatus.get(row.sceneKey);
      updateTiming();
      markDirty(); save();
    };
    const actions = document.createElement('div');
    actions.className = 'scene-script-actions';
    for (const [name, text, run] of [
      ['preview', narrationPreviewKey === row.sceneKey ? 'Dừng nghe cảnh' : 'Nghe cảnh', () => previewSceneVoice(row.sceneKey)],
      ['script', 'Viết lại cảnh (AI)', () => generateSceneNarration(true, row.sceneKey)],
      ['voice', 'Tạo lại giọng cảnh', () => generateSceneVoices(row.sceneKey)],
    ]) {
      const button = document.createElement('button');
      button.type = 'button'; button.textContent = text;
      button.setAttribute('data-scene-' + name, row.sceneKey);
      button.setAttribute('aria-label', text + ' · ' + label.textContent);
      if (name === 'preview') button.disabled = !row.buffer;
      else button.disabled = !!aiTask;
      button.onclick = run;
      actions.appendChild(button);
    }
    label.appendChild(input); holder.append(label, timing, detail, actions); box.appendChild(holder);
  }
}

async function previewSceneVoice(sceneKey) {
  const row = state.narration.find((item) => item.sceneKey === sceneKey);
  if (!row?.buffer) return toast('Cảnh này chưa có giọng đọc. Hãy tạo giọng trước.', true);
  if (exportPromise || coverPromise) return toast('Hãy chờ xuất video/ảnh xong trước khi nghe cảnh.', true);
  const wasPlaying = narrationPreviewKey === sceneKey;
  stopMusicPreview(); stopPreview();
  if (wasPlaying) { renderSceneScripts(); return; }
  const epoch = narrationPreviewEpoch;
  try {
    const ctx = actx();
    await ctx.resume();
    if (epoch !== narrationPreviewEpoch || !state.narration.includes(row) || !row.buffer) return;
    const source = ctx.createBufferSource();
    source.buffer = row.buffer; source.connect(ctx.destination);
    audioSrc = source; narrationPreviewKey = sceneKey;
    source.onended = () => {
      source.disconnect();
      if (audioSrc === source) { audioSrc = null; narrationPreviewKey = ''; renderSceneScripts(); }
    };
    source.start(); renderSceneScripts();
  } catch (error) {
    stopPreview(); renderSceneScripts(); toast('Không nghe được cảnh: ' + error.message, true);
  }
}

function setAiStatus(text, error = false) {
  $('aiStatus').textContent = text;
  $('aiStatus').classList.toggle('err', error);
}
function syncAiButtons() {
  for (const id of ['btnAiScript', 'btnAiVoice', 'btnSceneScript']) $(id).disabled = !!aiTask;
  for (const button of document.querySelectorAll('[data-scene-script], [data-scene-voice]')) button.disabled = !!aiTask;
  $('btnCancelAi').hidden = !aiTask;
}
function cancelAi(message = 'Đã huỷ tác vụ AI.') {
  if (!aiTask) return;
  const task = aiTask;
  aiTask = null; task.controller.abort();
  for (const [key, detail] of narrationStatus) if (detail.startsWith('Đang tạo giọng') || detail.startsWith('Giọng AI đã nhận')) narrationStatus.set(key, 'Đã huỷ tạo giọng; chưa lưu âm thanh mới.');
  renderSceneScripts(); setAiStatus(message); syncAiButtons();
}
function aiIsCurrent(task) {
  return aiTask === task && !task.controller.signal.aborted && task.project === projectRevision && task.revision === revision &&
    $('aiConsent').checked && (task.kind !== 'voice' || $('aiVoiceConsent').checked) && task.input === aiInputKey(task.kind);
}
function aiInputKey(kind) {
  const ids = kind === 'voice' ? ['aiVoiceKey', 'aiVoiceProvider', 'aiVoiceModel', 'aiGender', 'aiSpeed', 'aiVoiceConsent'] : ['aiKey', 'aiTextProvider', 'aiTextModel'];
  return JSON.stringify(ids.map(val));
}
function sceneScriptInput() {
  return {
    scenes: keyedScenes().map(({ name, sceneKey, start, dur }) => ({ name, sceneKey, start, dur })),
    info: info(), pois: selectedPois(),
    roads: state.roads.filter((r) => state.roadSel.includes(r.name)), tone: val('selTone'), speedKmh: tripSpeed(),
    scanRadius: +val('selRadius'),
    landmarks: allLandmarks().filter((l) => state.lmSel.includes(l.id)), infra: INFRA_LIST.filter((f) => state.infraSel.includes(f.id)),
  };
}
function beginAi(kind) {
  if (aiTask) return null;
  if (!$('aiConsent').checked) throw new Error('Hãy đồng ý gửi nội dung tới nhà cung cấp AI trước khi tiếp tục. Chi phí AI do nhà cung cấp tính riêng.');
  if (kind === 'voice' && !$('aiVoiceConsent').checked) throw new Error('Hãy xác nhận dùng dịch vụ giọng đọc có phí trước khi tiếp tục.');
  const keyId = kind === 'voice' ? 'aiVoiceKey' : 'aiKey';
  const apiKey = $(keyId).value.trim();
  if (!apiKey) throw new Error(kind === 'voice' ? 'Hãy nhập khóa API tạo giọng đọc.' : 'Hãy nhập khóa API viết kịch bản.');
  aiTask = { controller: new AbortController(), project: projectRevision, revision, apiKey, kind, input: aiInputKey(kind) };
  syncAiButtons();
  return aiTask;
}

async function generateSceneNarration(useAi = false, sceneKey = null) {
  if (aiTask) return;
  let task = null;
  const project = projectRevision, current = revision;
  try {
    if (useAi) task = beginAi('text');
    setAiStatus(useAi ? 'Đang tạo kịch bản AI theo từng cảnh…' : 'Đang tạo kịch bản mẫu theo từng cảnh…');
    await ensureBuilt();
    if (useAi ? !aiIsCurrent(task) : project !== projectRevision || current !== revision) return;
    const input = sceneScriptInput();
    if (sceneKey && !input.scenes.some((scene) => scene.sceneKey === sceneKey)) throw new Error('Cảnh đã thay đổi. Hãy tạo lại danh sách kịch bản.');
    const rows = useAi ? await generateAiSceneScript({ ...input, targetSceneKey: sceneKey || undefined, apiKey: task.apiKey, provider: val('aiTextProvider'), model: val('aiTextModel'), signal: task.controller.signal }) : generateSceneScript(input);
    if (useAi ? !aiIsCurrent(task) : project !== projectRevision || current !== revision) return;
    const next = validateNarration(rows, new Set(sceneKey ? [sceneKey] : input.scenes.map((s) => s.sceneKey)), true);
    if (task) { aiTask = null; syncAiButtons(); }
    if (sceneKey) {
      const previous = new Map(state.narration.map((row) => [row.sceneKey, row]));
      previous.set(sceneKey, next[0]);
      state.narration = input.scenes.map((scene) => previous.get(scene.sceneKey)).filter(Boolean);
    } else { state.narration = next; narrationStatus.clear(); }
    state.voice = null; state.voiceName = '';
    for (const row of next) narrationStatus.set(row.sceneKey, useAi ? 'Kịch bản AI đã tạo · chưa có giọng đọc.' : 'Kịch bản mẫu · chưa có giọng đọc.');
    markDirty(); save(); renderSceneScripts(); renderAudioInfo();
    setAiStatus(useAi ? 'Đã tạo kịch bản bằng AI. Hãy kiểm tra thông tin trước khi tạo giọng đọc.' : 'Đã tạo kịch bản mẫu theo từng cảnh.');
  } catch (e) {
    if (task && !aiIsCurrent(task)) return;
    setAiStatus('Không tạo được kịch bản: ' + e.message, true);
  } finally {
    if (task && aiTask === task) { aiTask = null; syncAiButtons(); }
  }
}

async function generateSceneVoices(sceneKey = null) {
  if (aiTask) return;
  let task;
  try {
    task = beginAi('voice');
    await ensureBuilt();
    if (!aiIsCurrent(task)) return;
    validateNarration(state.narration, new Set(keyedScenes().map((s) => s.sceneKey)));
    const gender = val('aiGender'), speed = +val('aiSpeed');
    const provider = val('aiVoiceProvider'), model = val('aiVoiceModel');
    const voiceKey = JSON.stringify([provider, model, gender, speed]);
    const rows = state.narration.filter((row) => row.text.trim() && (sceneKey ? row.sceneKey === sceneKey : !row.buffer || row.voiceKey !== voiceKey));
    if (sceneKey && !state.narration.some((row) => row.sceneKey === sceneKey)) throw new Error('Cảnh không còn trong kịch bản.');
    if (!rows.length && state.narration.some((row) => row.text.trim())) {
      setAiStatus('Các cảnh đã có giọng phù hợp. Dùng nút tạo lại giọng ở từng cảnh nếu cần.');
      return;
    }
    if (!rows.length) throw new Error('Chưa có lời đọc theo cảnh. Hãy tạo hoặc nhập kịch bản trước.');
    const pending = [];
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      narrationStatus.set(row.sceneKey, `Đang tạo giọng AI ${i + 1}/${rows.length}…`);
      renderSceneScripts(); setAiStatus(`Đang tạo giọng AI ${i + 1}/${rows.length}…`);
      const result = await synthesizeSceneVoice({ apiKey: task.apiKey, provider, model, text: row.text, gender, speed, signal: task.controller.signal });
      if (!aiIsCurrent(task)) return;
      const buffer = await actx().decodeAudioData(await result.blob.arrayBuffer());
      if (!aiIsCurrent(task)) return;
      if (!Number.isFinite(buffer.duration) || buffer.duration <= 0) throw new Error('Nhà cung cấp trả âm thanh rỗng.');
      pending.push({ row, buffer, duration: buffer.duration });
      narrationStatus.set(row.sceneKey, 'Giọng AI đã nhận · đang hoàn tất các cảnh còn lại.');
      renderSceneScripts();
    }
    aiTask = null; syncAiButtons();
    for (const { row, buffer, duration } of pending) {
      Object.assign(row, { buffer, duration, voiceKey });
      narrationStatus.set(row.sceneKey, `Giọng AI · ${duration.toFixed(1)} giây`);
    }
    state.voice = null; state.voiceName = '';
    markDirty(); save(); renderSceneScripts(); renderAudioInfo();
    setAiStatus(`Đã tạo giọng AI cho ${pending.length} cảnh. Dựng lại để nghe và kiểm tra.`);
  } catch (e) {
    if (task && !aiIsCurrent(task)) return;
    for (const row of state.narration) if (narrationStatus.has(row.sceneKey)) narrationStatus.set(row.sceneKey, row.buffer ? `Giọng AI cũ · ${row.duration.toFixed(1)} giây` : 'Tạo giọng chưa hoàn tất. Hãy thử lại.');
    renderSceneScripts(); setAiStatus('Không tạo được giọng AI: ' + e.message, true);
  } finally {
    if (task && aiTask === task) { aiTask = null; syncAiButtons(); }
    if (task) $('aiVoiceConsent').checked = false;
  }
}
let recorder = null;
async function toggleRecord() {
  const btn = $('btnRecord');
  if (recorder) { recorder.stop(); return; }
  const project = projectRevision;
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    if (project !== projectRevision) { stream.getTracks().forEach((t) => t.stop()); return; }
    const chunks = [];
    recorder = new MediaRecorder(stream);
    recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    recorder.onstop = async () => {
      stream.getTracks().forEach((t) => t.stop());
      recorder = null;
      btn.textContent = 'Thu âm';
      btn.classList.remove('primary');
      try {
        const blob = new Blob(chunks, { type: chunks[0] && chunks[0].type });
        const voice = await actx().decodeAudioData(await blob.arrayBuffer());
        if (project !== projectRevision) return;
        clearSceneAudio();
        state.voice = voice;
        state.voiceName = 'Bản thu âm';
        renderAudioInfo(); markDirty();
        toast('Đã lưu bản thu âm. Bấm “Dựng & xem trước” để nghe thử.');
      } catch (e) { toast('Không đọc được bản thu: ' + e.message, true); }
    };
    recorder.start();
    btn.textContent = 'Dừng thu';
    btn.classList.add('primary');
    toast('Đang thu âm… đọc kịch bản phía trên rồi bấm “Dừng thu”.');
  } catch (e) {
    toast('Không mở được micro: ' + e.message, true);
  }
}

// ---------- sân khấu / xem trước ----------
function stageSize() { return STAGE_SIZES[val('o_aspect')] || STAGE_SIZES['9:16']; }

function fitPreview() {
  if (renderingOutput) return;
  const [cw, ch] = stageSize();
  const wrap = $('stageWrap');
  const fills = window.innerWidth > 900 || isViewing(); // CSS đã cho chiều cao
  wrap.style.height = '';
  const ww = wrap.clientWidth;
  const maxH = fills ? wrap.clientHeight : window.innerHeight * 0.42;
  const s = Math.max(0.01, Math.min(Math.max(1, ww) / cw, Math.max(1, maxH) / ch));
  const sc = $('stageScale');
  sc.style.width = cw + 'px';
  sc.style.height = ch + 'px';
  sc.style.position = 'absolute';
  sc.style.left = (ww - cw * s) / 2 + 'px';
  sc.style.top = fills ? Math.max(0, (maxH - ch * s) / 2) + 'px' : '0';
  sc.style.transform = `scale(${s})`;
  if (!fills) wrap.style.height = ch * s + 'px';
  const ov = $('overlay');
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  ov.width = Math.round(cw * s * dpr);
  ov.height = Math.round(ch * s * dpr);
  if (stage && stage.map) {
    stage.map.resize();
    stage.map.setPixelRatio(Math.max(1, dpr * s));
  }
  if (activeTimeline()) renderPreview(playT);
}

function ensureBuilt() {
  const pendingDemo = demoPromise;
  stopDemo();
  if (buildPromise) return buildPromise;
  if (!dirty && timeline) return Promise.resolve();
  if (renderingOutput) return Promise.reject(new Error('Đang xuất video/ảnh. Hãy chờ hoàn tất trước khi dựng lại.'));
  buildPromise = (async () => {
    stopPreview();
    try {
      if (pendingDemo) await pendingDemo;
      while (dirty || !timeline) {
        const current = revision;
        try { await buildRevision(current); }
        catch (e) {
          if (current === revision) throw e;
          console.error('Lần dựng cũ đã lỗi; đang dựng lại dữ liệu mới:', e);
        }
      }
    } finally { buildPromise = null; }
  })();
  return buildPromise;
}

// Đưa dữ liệu lên bản đồ dựng video, dùng chung cho dự án và demo. Trả về false nếu dữ liệu đã đổi giữa chừng.
async function dressStage({ styleId, imagery, look, theme, plot, roads = [], minor = [], iso = null, plotHeight = 0, stale }) {
  await stage.setStyle(styleId, imagery || undefined);
  if (stale()) return false;
  const fonts = lookFonts(look);
  if (!fonts.every((spec) => document.fonts.check(spec, 'Tiếng Việt'))) {
    await Promise.all(fonts.map((spec) => document.fonts.load(spec, 'Tiếng Việt')));
    if (stale()) return false;
  }
  const linesFC = (list) => collection(list.flatMap((r) => r.lines.map((line) => feature('LineString', line))));
  stage.setTheme(theme);
  stage.plotHeight = plotHeight;
  stage.setData('plot', polygonFC(plot));
  stage.setData('iso', iso && collection(iso.map((f) => ({ type: 'Feature', properties: { minutes: f.minutes }, geometry: f.geometry }))));
  stage.setData('roads', linesFC(roads));
  stage.setData('roads2', linesFC(minor));
  stage.setData('routes', null);
  stage.cache = {};
  return true;
}

async function buildRevision(current) {
  if (!state.center) throw new Error('Chưa có vị trí. Hãy làm bước 1.');
  const fields = Object.fromEntries(FIELDS.map((id) => [id, val(id)]));
  const plot = state.plot.length >= 3 ? state.plot.map((p) => [...p]) : null;
  const o = plot ? centroid(plot) : [...state.center];
  const sel = selectedPois().map((p) => ({ ...p, lngLat: [...p.lngLat] }));
  const roads = state.roads.map((r) => ({ ...r }));
  const roadSel = [...state.roadSel], roadMinor = [...state.roadMinor];
  const selectedLandmarks = allLandmarks().filter((x) => state.lmSel.includes(x.id)).map((l) => ({ ...l, lngLat: [...l.lngLat] }));
  const infraSel = [...state.infraSel];
  const media = [...state.media], music = state.music;
  const narration = state.narration.map((row) => ({ ...row }));
  const hasSceneAudio = narration.some((row) => row.buffer && row.text.trim());
  const voice = hasSceneAudio ? null : state.voice;
  const plotArea = state.plotAreaExact || 0, plotEdges = state.plotEdgesExact ? [...state.plotEdgesExact] : null;
  const details = info();
  const mode = fields.o_mode;
  const travel = fields.selIsoMode;
  if (mode === 'flyover') {
    const key = o.join(',') + '|' + travel;
    for (let i = 0; i < sel.length; i++) {
      const p = sel[i];
      if (!p.route || p.routeFrom !== key) {
        status(`Đang tính đường đi ${i + 1}/${sel.length}: ${p.name}…`);
        p.route = await fetchRoute(o, p.lngLat, { mode: travel, area: p.area });
        if (current !== revision) return;
        p.routeFrom = key;
      }
    }
  }
  // Khu rộng (KCN…): ghim đặt ở lối vào, nơi tuyến đường dừng, thay vì giữa khu
  for (const p of sel) if (p.area) p.lngLat = p.route?.clipped ? p.route.coords[p.route.coords.length - 1] : p.dist > 0 ? edgeOf(o, p.area) : p.lngLat;
  // Đường nối từ lô đất ra các đường chính đã chọn
  const roadsSel = roads.filter((r) => roadSel.includes(r.name));
  for (const r of roadsSel) {
    const key = o.join(',') + '|' + travel;
    if (!r.connector || r.connector.key !== key) {
      status(`Đang tính đường nối tới ${r.name}…`);
      const connector = await connectRoad(o, r.lines, { mode: travel });
      if (current !== revision) return;
      r.connector = { ...connector, key };
    }
  }
  // Điểm mốc kết nối vùng
  const landmarks = [];
  for (const l of selectedLandmarks) {
    if (haversine(o, l.lngLat) > LM_MAX_KM * 1000) continue;
    const key = o.join(',');
    if (!l.route || l.routeFrom !== key) {
      status(`Đang tính đường tới ${l.name}…`);
      l.route = await fetchRoute(o, l.lngLat, FAR_TRIP);
      if (current !== revision) return;
      l.routeFrom = key;
    }
    landmarks.push({ ...l, color: LM_COLORS[landmarks.length % LM_COLORS.length] });
  }
  // Hạ tầng đang thi công
  const infra = [];
  for (const f of INFRA_LIST.filter((x) => infraSel.includes(x.id))) {
    const nr = infraNearest(f.id, o);
    if (nr.dist > INFRA_MAX_KM * 1000) continue;
    infra.push({ ...f, nearest: nr, color: INFRA_COLORS[infra.length % INFRA_COLORS.length] });
  }
  let iso = null;
  let isoKey = '';
  if (fields.chkIso) {
    const key = o.join(',') + fields.selIsoMode;
    if (state.isoKey !== key || !state.iso) {
      status('Đang tính vùng thời gian di chuyển…');
      try { iso = await fetchIsochrones(o, [5, 10, 15], fields.selIsoMode); }
      catch (e) { toast(`Chưa lấy được vùng 5–10–15 phút (${e.message}). Video tạm bỏ cảnh này, dựng lại sau để thử lấy lại.`, true, 7000); }
      if (current !== revision) return;
    } else iso = state.iso;
    if (iso) isoKey = key;
  }
  status('Đang dựng video…');
  const styleId = fields.o_style;
  const imagery = /^satellite/.test(styleId) ? await pickImagery(o) : null;
  if (current !== revision) return;
  if (!await dressStage({ styleId, imagery, look: fields.o_videoLook, theme: fields.o_theme, plot, roads: roadsSel, minor: roads.filter((r) => roadMinor.includes(r.name)), iso,
    plotHeight: fields.o_block ? 18 : 0, stale: () => current !== revision })) return;
  const isoLabel = TRAVEL_MODES[travel];
  const routeSources = [...new Set([...sel.map((p) => p.route), ...roadsSel.map((r) => r.connector), ...landmarks.map((l) => l.route)].map((r) => r?.source).filter(Boolean))];
  const timelineInput = {
    stage,
    center: o,
    plot,
    pois: sel,
    roads: roadsSel,
    landmarks,
    infra,
    iso,
    info: details,
    media,
    script: fields.inScript,
    narration: [],
    voiceDuration: voice ? voice.duration : 0,
    credit: MAP_STYLES[styleId].credit + (routeSources.length ? ' · Đường đi: ' + routeSources.join(', ') : ''),
    haze: MAP_STYLES[styleId].haze,
    tileZoom: imagery?.maxzoom,
    place: fields.o_place ? fields.f_place.trim() : '',
    plotArea,
    plotEdges,
    opts: {
      theme: fields.o_theme, videoLook: fields.o_videoLook, mono: !!PRESETS[fields.o_preset]?.mono, pace: +fields.o_pace, mode, speedKmh: fields.o_timing === 'speed' ? +fields.inSpeed || 30 : null,
      showDims: fields.o_dims, subtitles: fields.o_subs, radius: +fields.selRadius, isoLabel, voiceDelay: 0.5, orbit: +fields.o_orbit, clean: fields.o_clean, madeWith: fields.o_madeWith,
    },
  };
  let nextTimeline = buildTimeline(timelineInput);
  const knownKeys = new Set(keyedScenes(nextTimeline).map((s) => s.sceneKey));
  const matchingNarration = voice ? [] : narration.filter((row) => knownKeys.has(row.sceneKey));
  if (matchingNarration.length) nextTimeline = buildTimeline({ ...timelineInput, narration: matchingNarration.map(({ sceneKey, text, duration }) => ({ sceneKey, text, duration: duration ?? 0 })) });
  const sceneTimes = new Map(keyedScenes(nextTimeline).map((s) => [s.sceneKey, s.start]));
  const sceneAudio = matchingNarration.filter((row) => row.buffer && row.text.trim()).map((row) => ({ buffer: row.buffer, start: sceneTimes.get(row.sceneKey) + 0.1 }));
  // Có lời đọc: chuẩn -16 LUFS. Chỉ có nhạc: to nhỏ theo thanh trượt. Chỉ có hiệu ứng: để nhẹ hơn.
  const musicVol = +fields.musicVol, spoken = !!voice || sceneAudio.length > 0;
  const loudness = spoken ? -16 : (music || fields.o_bgm) && musicVol > 0 ? -16 + 20 * Math.log10(Math.min(1.4, Math.max(0.1, musicVol / 0.35))) : -22;
  const nextMixed = levelAudio(await mixAudio({
    voice, music, duration: nextTimeline.duration, voiceDelay: 0.5, musicVolume: +fields.musicVol,
    bgm: fields.o_bgm, musicTrack: fields.musicTrack, narration: sceneAudio, sfx: fields.o_sfx ? nextTimeline.scenes : null,
  }), loudness);
  if (current !== revision) return;
  for (const p of sel) Object.assign(getPoi(p.id), { route: p.route, routeFrom: p.routeFrom });
  for (const l of landmarks) Object.assign(allLandmarks().find((x) => x.id === l.id), { route: l.route, routeFrom: l.routeFrom });
  for (const r of roadsSel) state.roads.find((x) => x.name === r.name).connector = r.connector;
  state.iso = iso; state.isoKey = isoKey;
  timeline = nextTimeline; mixed = nextMixed;
  dirty = false;
  playT = 0;
  status(state.media.length ? `Kèm ${state.media.length} ảnh/video của bạn` : '');
  if (narration.some((row) => !knownKeys.has(row.sceneKey))) setAiStatus('Một số lời đọc thuộc cảnh không còn trong video và đã bỏ qua. Hãy tạo lại kịch bản theo cảnh.');
  syncStudioUI(); renderReview(); renderPoiList();
}

// Danh sách điểm nên xem lại, hiện ngay trên nút Xuất ở bước 4
function renderReview() {
  const box = $('reviewBox');
  const items = reviewProject({
    center: state.center, plot: state.plot, plotCenter: origin(), area: state.plotAreaExact || (state.plot.length >= 3 ? polygonArea(state.plot) : 0),
    areaText: val('f_area'), pois: selectedPois(), roads: state.roads.filter((r) => state.roadSel.includes(r.name)),
    clean: val('o_clean'), phone: val('f_phone'), duration: !dirty && timeline ? timeline.duration : 0,
  });
  box.hidden = !state.center;
  box.innerHTML = '';
  const title = document.createElement('b');
  title.textContent = items.length ? `${items.length} điểm nên xem lại trước khi xuất` : 'Đã kiểm tra, không thấy điểm nào cần sửa';
  box.append(title);
  for (const { step, text } of items) {
    const row = document.createElement('button');
    row.type = 'button'; row.textContent = text;
    row.onclick = () => updateStep(step);
    box.append(row);
  }
}

let lastPrep = 0;
function renderPreview(t) {
  const current = activeTimeline();
  if (!current || renderingOutput || buildPromise) return;
  current.applyMap(t);
  const now = performance.now();
  if (!playing || now - lastPrep > 120) { lastPrep = now; current.prepare(t); }
  const ov = $('overlay');
  const ctx = ov.getContext('2d');
  ctx.clearRect(0, 0, ov.width, ov.height);
  current.drawOverlay(ctx, ov.width, ov.height, t);
  $('scrub').value = Math.round((t / current.duration) * 1000);
  $('timeText').textContent = `${fmtTime(t)} / ${fmtTime(current.duration)}`;
}

function loop(ts) {
  if (!playing) return;
  const current = activeTimeline();
  if (!current) { stopPreview(); return; }
  playT += (ts - lastTs) / 1000;
  lastTs = ts;
  if (playT >= current.duration) {
    if (demoActive) playT %= current.duration;
    else { playT = current.duration; renderPreview(playT); stopPreview(); return; }
  }
  renderPreview(playT);
  requestAnimationFrame(loop);
}

function startPreview() {
  const current = activeTimeline();
  if (!current || renderingOutput || buildPromise || playing) return;
  stopMusicPreview();
  if (playT >= current.duration - 0.05) playT = 0;
  playing = true;
  $('btnPlay').classList.toggle('is-playing', true);
  if (!demoActive && mixed) {
    const c = actx();
    c.resume();
    audioSrc = c.createBufferSource();
    audioSrc.buffer = mixed;
    audioSrc.connect(c.destination);
    audioSrc.start(0, playT);
  }
  lastTs = performance.now();
  requestAnimationFrame(loop);
}
function stopPreview() {
  narrationPreviewEpoch++;
  narrationPreviewKey = '';
  playing = false;
  $('btnPlay').classList.toggle('is-playing', false);
  if (audioSrc) { audioSrc.onended = null; audioSrc.stop(); audioSrc.disconnect(); audioSrc = null; }
}

/** Lý do chưa mở được chế độ toàn màn hình ('' là mở được). */
function viewerBlocked() {
  if (renderingOutput) return 'Đang xuất video. Hãy chờ xong rồi mở toàn màn hình.';
  return activeTimeline() || state.center ? '' : 'Chưa có video để xem. Nhập vị trí hoặc bấm “Xem demo” trước.';
}

/** Tua tới/lui vài giây, đang phát thì phát tiếp. */
function seekBy(seconds) {
  const current = activeTimeline();
  if (!current) return;
  const resume = playing;
  stopPreview();
  playT = Math.max(0, Math.min(current.duration, playT + seconds));
  renderPreview(playT);
  if (resume && playT < current.duration) startPreview();
}

function stopDemo() {
  demoEpoch++;
  if (!demoActive && !demoPromise) return;
  stopPreview(); demoActive = false; demoTimeline = null; playT = 0; dirty = true;
  $('demoBadge').hidden = true;
  const overlay = $('overlay');
  overlay.getContext('2d').clearRect(0, 0, overlay.width, overlay.height);
  if (stage) {
    for (const id of ['plot', 'roads', 'roads2', 'routes', 'iso']) stage.setData(id, null);
    stage.cache = {};
  }
  $('timeText').textContent = '0:00 / 0:00'; $('scrub').value = 0;
  status('');
}

function playDemo() {
  if (demoPromise) return demoPromise;
  if (renderingOutput || exportPromise || coverPromise || buildPromise) return Promise.resolve(toast('Hãy chờ tác vụ dựng/xuất hoàn tất trước khi xem mẫu.', true));
  stopPreview(); stopMusicPreview();
  const epoch = ++demoEpoch;
  demoPromise = (async () => {
    const project = createDemoProject();
    project.opts.videoLook = val('o_videoLook');
    project.opts.theme = val('o_theme');
    const imagery = await pickImagery(project.center);
    if (epoch !== demoEpoch) return;
    const { videoLook: look, theme } = project.opts;
    if (!await dressStage({ styleId: 'satellite', imagery, look, theme, plot: project.plot, roads: project.roads, stale: () => epoch !== demoEpoch })) return;
    demoTimeline = buildTimeline({ ...project, stage, tileZoom: imagery.maxzoom });
    demoActive = true; playT = 0;
    $('demoBadge').hidden = false;
    status(''); // nhãn demo phía trên đã nói rõ
    syncStudioUI(); fitPreview(); renderPreview(0);
    if (!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) startPreview();
  })().catch((e) => {
    if (epoch !== demoEpoch) return;
    demoActive = false; demoTimeline = null; $('demoBadge').hidden = true;
    dirty = true;
    toast('Không mở được video mẫu: ' + e.message, true);
  }).finally(() => { demoPromise = null; });
  return demoPromise;
}

function hasProjectContent() {
  return !!(state.center || state.plot.length || state.pois.length || state.custom.length || state.narration.length ||
    ['f_title', 'f_address', 'f_area', 'f_size', 'f_price', 'f_extra', 'inScript', 'inCorners'].some((id) => val(id).trim() && val(id) !== fieldDefaults[id]));
}

function buildAndPlay() {
  if (previewPromise) return previewPromise;
  if (exportPromise || coverPromise) return Promise.resolve(toast('Hãy chờ xuất video/ảnh xong trước khi xem trước.', true));
  previewPromise = buildAndPlayOnce().finally(() => { previewPromise = null; });
  return previewPromise;
}

async function buildAndPlayOnce() {
  const b = $('btnBuild');
  b.disabled = true;
  try {
    await ensureBuilt();
    if (!exportPromise && !coverPromise) startPreview();
  } catch (e) {
    toast(e.message || String(e), true);
    status('');
  } finally { b.disabled = false; }
}

// ---------- xuất ----------
async function withExportSize(fn) {
  const [cw] = stageSize();
  const [W, H] = OUT[val('o_aspect')][val('selRes')];
  stage.map.setPixelRatio(W / cw);
  try { return await fn(W, H); } finally { fitPreview(); }
}

function doExport() {
  if (exportPromise) return exportPromise;
  if (coverPromise) return Promise.resolve(toast('Hãy chờ xuất ảnh bìa xong.', true));
  exportPromise = doExportOnce().finally(() => { exportPromise = null; });
  return exportPromise;
}

// Bỏ bản xuất trước khỏi bộ nhớ: mỗi video khoảng 100 MB, giữ lại nhiều bản dễ làm điện thoại đầy RAM
let downloadUrl = '';
function clearDownload() {
  $('downloadBox').innerHTML = '';
  if (downloadUrl) URL.revokeObjectURL(downloadUrl);
  downloadUrl = '';
}
function saveFile(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}

async function doExportOnce() {
  if (!canExport()) return toast('Trình duyệt này chưa hỗ trợ xuất video. Hãy dùng Chrome, Edge hoặc Safari (iOS 16.4+) bản mới.', true, 7000);
  const btn = $('btnExport');
  btn.disabled = true;
  clearDownload();
  let wake = null;
  try {
    try { wake = await navigator.wakeLock?.request('screen'); } catch (_) {}
    await ensureBuilt();
    stopPreview();
    renderingOutput = true;
    $('exportBox').hidden = false;
    exportAbort = new AbortController();
    const res = await withExportSize((W, H) => exportVideo({
      timeline, stage, width: W, height: H, fps: 30, audio: mixed, signal: exportAbort.signal,
      onProgress: (p, eta) => {
        $('exportBar').style.width = (p * 100).toFixed(1) + '%';
        $('exportText').textContent = `Đang xuất ${(p * 100).toFixed(0)}% · còn khoảng ${fmtTime(eta)}`;
      },
    }));
    const url = downloadUrl = URL.createObjectURL(res.blob);
    const name = slug(val('f_title') || 'video-vi-tri') + '.mp4';
    $('downloadBox').innerHTML = `<a href="${url}" download="${name}">Tải video (${(res.blob.size / 1048576).toFixed(1)} MB)</a><video src="${url}" controls playsinline></video>`;
    if (res.codec !== 'avc') toast('Trình duyệt không có H.264 nên video dùng VP9 – nếu không mở được trên iPhone, hãy xuất lại bằng Chrome trên máy tính.', false, 8000);
    else toast('Xuất video xong! Bấm “Tải video”.');
  } catch (e) {
    toast(e.message || String(e), true, 7000);
  } finally {
    renderingOutput = false;
    fitPreview();
    btn.disabled = false;
    $('exportBox').hidden = true;
    exportAbort = null;
    if (wake) try { wake.release(); } catch (_) {}
    renderPreview(playT);
  }
}

function doCover() {
  if (coverPromise) return coverPromise;
  if (exportPromise) return Promise.resolve(toast('Hãy chờ xuất video xong.', true));
  coverPromise = doCoverOnce().finally(() => { coverPromise = null; });
  return coverPromise;
}

async function doCoverOnce() {
  try {
    await ensureBuilt();
    stopPreview();
    renderingOutput = true;
    const plotScene = timeline.scenes.find((s) => s.name === 'plot') || timeline.scenes[0];
    const t = plotScene.start + plotScene.dur * 0.6;
    const blob = await withExportSize(async (W, H) => {
      timeline.applyMap(t);
      await stage.settle();
      const c = document.createElement('canvas');
      c.width = W; c.height = H;
      const ctx = c.getContext('2d');
      ctx.drawImage(stage.map.getCanvas(), 0, 0, W, H);
      timeline.drawOverlay(ctx, W, H, t);
      return await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.92));
    });
    saveFile(blob, slug(val('f_title') || 'anh-bia') + '.jpg');
  } catch (e) { toast(e.message || String(e), true); }
  finally { renderingOutput = false; fitPreview(); renderPreview(playT); }
}

function slug(s) {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-|-$/g, '').toLowerCase().slice(0, 60) || 'video';
}

// ---------- toạ độ sổ đỏ VN-2000 ----------
let cornerResult = null;
let cornerArea = 0;
let cornerLens = null;

function setOcrStatus(text, error = false) {
  $('ocrStatus').textContent = text;
  $('ocrStatus').classList.toggle('err', error);
}
function cancelOcr(message = 'Đã huỷ đọc ảnh sổ.') {
  if (!ocrTask) return;
  const task = ocrTask;
  ocrTask = null; task.controller.abort();
  $('btnReadImage').disabled = false; $('btnCancelOcr').hidden = true;
  setOcrStatus(message);
}
function clearCornersImage() {
  cancelOcr();
  cornersImage = null;
  if (cornersImageUrl) URL.revokeObjectURL(cornersImageUrl);
  cornersImageUrl = '';
  const preview = $('cornersImagePreview');
  preview.removeAttribute('src'); preview.hidden = true;
  $('fileCornersImage').value = '';
  setOcrStatus('');
}
async function selectCornersImage(file) {
  clearCornersImage();
  if (!file) return;
  if (!/^image\/(jpeg|png|webp)$/.test(file.type)) { setOcrStatus('Hãy chọn ảnh JPG, PNG hoặc WebP.', true); return; }
  for (const [id, value] of Object.entries({ ocrCropX: 0, ocrCropY: 0, ocrCropWidth: 100, ocrCropHeight: 100 })) {
    const control = $(id);
    if (control) { control.value = String(value); control.dispatchEvent?.(new Event('input', { bubbles: true })); }
  }
  markDirty();
  cornersImage = file;
  cornersImageUrl = URL.createObjectURL(file);
  $('cornersImagePreview').src = cornersImageUrl;
  $('cornersImagePreview').hidden = false;
  setOcrStatus('Ảnh đang giữ trên thiết bị. Kiểm tra khóa và đồng ý AI trước khi đọc.');
  if (val('o_autoReadCorners')) await readCornersImage();
}
async function readCornersImage() {
  if (ocrTask) return;
  let task;
  try {
    if (!cornersImage) throw new Error('Hãy chọn ảnh bảng tọa độ trên sổ trước.');
    if (!$('aiConsent').checked) throw new Error('Hãy đồng ý gửi ảnh tới nhà cung cấp AI trước khi đọc ảnh.');
    const apiKey = $('aiKey').value.trim();
    if (!apiKey) throw new Error('Hãy nhập khóa API đọc ảnh trong phần AI.');
    const model = val('aiVisionModel').trim();
    if (!model) throw new Error('Hãy chọn model hỗ trợ đọc ảnh đã được nhà cung cấp xác nhận.');
    const cropValue = (id) => String(val(id)).trim() === '' ? NaN : Number(val(id));
    const crop = { x: cropValue('ocrCropX'), y: cropValue('ocrCropY'), width: cropValue('ocrCropWidth'), height: cropValue('ocrCropHeight') };
    if (!Object.values(crop).every(Number.isFinite) || crop.x < 0 || crop.y < 0 || crop.width <= 0 || crop.height <= 0 || crop.x + crop.width > 100 || crop.y + crop.height > 100) throw new Error('Vùng ảnh phải nằm trọn trong ảnh và có chiều rộng, chiều cao lớn hơn 0.');
    task = { controller: new AbortController(), project: projectRevision, revision, file: cornersImage, input: ocrInputKey() };
    ocrTask = task;
    $('btnReadImage').disabled = true; $('btnCancelOcr').hidden = false;
    setOcrStatus('Đang chuẩn bị vùng bảng tọa độ…');
    const fullImage = crop.x === 0 && crop.y === 0 && crop.width === 100 && crop.height === 100;
    const file = fullImage ? task.file : await cropCornerImage({ file: task.file, crop, signal: task.controller.signal });
    if (!ocrIsCurrent(task)) return;
    setOcrStatus('Đang đọc bảng tọa độ từ vùng ảnh đã chọn…');
    const result = await extractCornerRows({ file, apiKey, provider: val('aiTextProvider'), model, signal: task.controller.signal });
    if (!ocrIsCurrent(task)) return;
    if (!result || typeof result.rows !== 'string' || !result.rows.trim() || !Array.isArray(result.warnings) || result.warnings.some((warning) => typeof warning !== 'string') || (result.meridian !== null && (!Number.isFinite(result.meridian) || result.meridian < 100 || result.meridian > 112))) throw new Error('Kết quả đọc ảnh không hợp lệ. Hãy nhập tay hoặc thử ảnh rõ hơn.');
    const parsed = parseCornerRows(result.rows);
    if (parsed.vn.length < 3) throw new Error('Chưa nhận đủ ba góc VN-2000. Hãy kiểm tra và nhập tay bảng tọa độ.');
    ocrTask = null;
    $('inCorners').value = result.rows;
    if (result.meridian !== null) {
      $('selProvince').value = 'manual'; $('inLon0').value = String(result.meridian); $('inLon0').hidden = false;
    }
    resetCornerPreview(); markDirty(); save();
    setOcrStatus('Đã điền tọa độ AI nhận dạng. Hãy đối chiếu từng số với ảnh rồi bấm “Đọc tọa độ” để kiểm tra; ranh đất chưa được áp dụng.' + (result.warnings.length ? ' ' + result.warnings.join(' ') : ''));
  } catch (e) {
    if (task && ocrTask !== task) return;
    setOcrStatus('Không đọc được ảnh: ' + e.message, true);
  } finally {
    if (task && ocrTask === task) ocrTask = null;
    if (!ocrTask) { $('btnReadImage').disabled = false; $('btnCancelOcr').hidden = true; }
  }
}

function ocrInputKey() {
  return JSON.stringify([$('aiKey').value.trim(), val('aiTextProvider'), val('aiVisionModel').trim(), ...['ocrCropX', 'ocrCropY', 'ocrCropWidth', 'ocrCropHeight'].map(val)]);
}

function ocrIsCurrent(task) {
  return ocrTask === task && !task.controller.signal.aborted && task.project === projectRevision && task.revision === revision &&
    task.file === cornersImage && $('aiConsent').checked && task.input === ocrInputKey();
}

function resetCornerPreview() {
  cornerResult = null;
  $('btnCorners').disabled = true;
  $('cornerPreview').innerHTML = '';
  setPreviewPlot(null);
}

function setPreviewPlot(points) {
  const src = editor && editor.getSource('e-preview');
  if (!src) return;
  src.setData(polygonFC(points));
}

function readCorners() {
  resetCornerPreview();
  const box = $('cornerPreview');
  const { vn, gps } = parseCornerRows($('inCorners').value);
  let points, note = '', sysLabel;
  if (vn.length >= 3) {
    sysLabel = 'VN-2000';
    const sel = $('selProvince').value;
    if (sel === 'auto') {
      if (!state.center) {
        box.innerHTML = '<p class="warn">Chưa biết vị trí căn nhà để tự dò. Hãy định vị ở trên trước (dán link / tìm địa chỉ / chạm bản đồ), hoặc chọn tỉnh ghi trên sổ.</p>';
        return;
      }
      const best = autoMeridian(vn, state.center);
      points = best.points;
      const ok = best.dist < 2000;
      note = `<p class="${ok ? 'ok' : 'warn'}">Tự chọn kinh tuyến trục <b>${fmtMeridian(best.lon0)}</b> · lô đất cách ghim vị trí ${fmtDist(best.dist)}${ok ? '' : ' – khá xa! Kiểm tra lại ghim vị trí, số liệu, hoặc chọn đúng tỉnh trên sổ.'}</p>`;
    } else {
      const lon0 = sel === 'manual' ? parseLon0($('inLon0').value) : parseFloat(sel);
      if (!isFinite(lon0) || lon0 < 100 || lon0 > 112) {
        box.innerHTML = '<p class="warn">Kinh tuyến trục chưa hợp lệ. VD: 105°45\' hoặc 105.75</p>';
        return;
      }
      if (!MERIDIANS.includes(lon0) && sel === 'manual') note += `<p class="hint">Lưu ý: ${fmtMeridian(lon0)} không nằm trong danh sách kinh tuyến trục các tỉnh – kiểm tra lại.</p>`;
      points = vn.map((r) => vn2000ToWgs84(r.X, r.Y, lon0));
      if (state.center) {
        const d = haversine(centroid(points), state.center);
        note += `<p class="${d < 2000 ? 'ok' : 'warn'}">KTT ${fmtMeridian(lon0)} · lô đất cách ghim vị trí ${fmtDist(d)}${d < 2000 ? '' : ' – khá xa, kiểm tra lại tỉnh / kinh tuyến trục.'}</p>`;
      }
    }
  } else if (gps.length >= 3) {
    sysLabel = 'GPS (WGS84)';
    points = gps;
  } else {
    box.innerHTML = `<p class="warn">Cần ít nhất 3 điểm góc (đọc được ${vn.length || gps.length}). Mỗi dòng: số thứ tự (nếu có), X, Y.</p>`;
    return;
  }
  let srcRows = vn.length >= 3 ? vn : null;
  if (isSelfIntersecting(points)) {
    const sorted = sortAroundCentroid(points);
    const idx = sorted.map((p) => points.indexOf(p));
    points = sorted;
    if (srcRows) srcRows = idx.map((i) => srcRows[i]);
    note += '<p class="warn">Thứ tự các điểm làm ranh bị xoắn – đã tự sắp xếp lại theo vòng quanh lô.</p>';
  }
  // VN-2000 là hệ phẳng: tính cạnh & diện tích trực tiếp từ X,Y để khớp số trên sổ
  let lens, area;
  if (srcRows) {
    lens = srcRows.map((r, i) => { const q = srcRows[(i + 1) % srcRows.length]; return Math.hypot(q.X - r.X, q.Y - r.Y); });
    area = Math.abs(srcRows.reduce((a, r, i) => { const q = srcRows[(i + 1) % srcRows.length]; return a + r.X * q.Y - q.X * r.Y; }, 0)) / 2;
  } else {
    lens = edgeLengths(points);
    area = polygonArea(points);
  }
  const rows = (srcRows || points).map((r, i) => {
    const a = srcRows ? `${fmtNum(r.X)}</td><td>${fmtNum(r.Y)}` : `${points[i][1].toFixed(6)}</td><td>${points[i][0].toFixed(6)}`;
    return `<tr><td>${i + 1}</td><td>${a}</td><td>${(Math.round(lens[i] * 100) / 100).toLocaleString('vi-VN')} m</td></tr>`;
  }).join('');
  box.innerHTML = `${note}
    <p><b>${points.length} điểm · ${sysLabel}</b> · Diện tích: <b>${fmtArea(area)}</b> <span class="hint">(so với diện tích trên sổ)</span></p>
    <table><thead><tr><th>#</th><th>${srcRows ? 'X' : 'Vĩ độ'}</th><th>${srcRows ? 'Y' : 'Kinh độ'}</th><th>Cạnh tới điểm sau</th></tr></thead><tbody>${rows}</tbody></table>`;
  cornerResult = points;
  cornerArea = srcRows ? area : 0;
  cornerLens = srcRows ? lens : null;
  $('btnCorners').disabled = false;
  setPreviewPlot(points);
  const b = bboxOf(points);
  editor.fitBounds(b, { padding: 70, maxZoom: 19.5, duration: 600 });
}

function fmtNum(n) {
  return n.toLocaleString('vi-VN', { minimumFractionDigits: 2, maximumFractionDigits: 3, useGrouping: false });
}

function applyCorners() {
  if (!cornerResult) return;
  const points = cornerResult;
  state.plot = points;
  const c = centroid(points);
  if (!state.center || haversine(state.center, c) > 30) setCenter(c, false);
  resetCornerPreview();
  afterPlotChange({ area: cornerArea, edges: cornerLens }); // tính từ X,Y của sổ nên khớp số trên sổ
  editor.fitBounds(bboxOf(points), { padding: 70, maxZoom: 19.5 });
  toast(`Đã vẽ ranh lô đất ${points.length} góc · ${fmtArea(cornerArea || polygonArea(points))}. Chuyển sang “Vệ tinh” để kiểm tra; lệch thì dùng nút “Dịch ranh”.`, false, 7000);
}

// ---------- khởi tạo ----------
function fillSelects() {
  const ps = $('selProvince');
  ps.add(new Option('Tự dò theo vị trí căn nhà (khuyên dùng)', 'auto'));
  ps.add(new Option('Tự gõ kinh tuyến trục…', 'manual'));
  const og = document.createElement('optgroup');
  og.label = 'Theo tỉnh ghi trên sổ (tỉnh cũ)';
  for (const [name, lon] of PROVINCES) og.appendChild(new Option(`${name} – KTT ${fmtMeridian(lon)}`, String(lon)));
  ps.appendChild(og);
  ps.value = 'auto';
  const og1 = document.createElement('optgroup'); og1.label = 'Mẫu chính';
  const og2 = document.createElement('optgroup'); og2.label = 'Theme nghệ thuật (32 mẫu)';
  for (const [k, s] of Object.entries(MAP_STYLES)) (s.group === 'art' ? og2 : og1).appendChild(new Option(s.label, k));
  $('o_style').append(og1, og2);
  for (const [k, l] of Object.entries(TONES)) $('selTone').add(new Option(l, k));
  for (const [k, c] of Object.entries(CATS)) $('poiCatFilter').add(new Option(c.label, k));
  syncAiModelChoices();
}

// Tìm địa điểm theo tên rồi liệt kê để người dùng chọn
async function searchPlaces(inputId, boxId, nothing, onPick) {
  const q = $(inputId).value.trim(), box = $(boxId);
  if (!q) return;
  const say = (text) => { const p = document.createElement('p'); p.className = 'hint'; p.textContent = text; box.innerHTML = ''; box.append(p); };
  say('Đang tìm…');
  try {
    const found = await geocode(q);
    if (!found.length) return say(nothing);
    box.innerHTML = '';
    for (const place of found) {
      const b = document.createElement('button');
      b.textContent = place.name;
      b.onclick = () => { box.innerHTML = ''; onPick(place); };
      box.appendChild(b);
    }
  } catch (e) { say(e.message); }
}

function bind() {
  $('btnLocate').onclick = async (e) => {
    // nút "Dán": lấy nội dung vừa copy (nếu trình duyệt cho phép); Enter trong ô (click giả) thì dùng chữ đang có
    if (e && e.isTrusted) { try { const c = (await navigator.clipboard.readText()).trim(); if (c) $('inLink').value = c; } catch (_) {} }
    const raw = $('inLink').value;
    // Lấy riêng đường link nếu người dùng dán cả đoạn chia sẻ ("Tên địa điểm https://maps.app.goo.gl/...")
    const urlMatch = raw.match(/https?:\/\/\S+/);
    const t = urlMatch ? urlMatch[0] : raw;
    const ll = parseLatLng(raw);
    if (ll) { setCenter(ll); toast('Đã định vị. Kéo ghim đỏ để chỉnh chính xác nếu cần.'); return; }
    if (isShortGoogleLink(t)) {
      const btn = $('btnLocate');
      btn.disabled = true;
      btn.textContent = 'Đang đọc…';
      try {
        const r = await unshortenMapsLink(t.replace(/[)\].,;]+$/, ''), parseLatLng);
        if (r) {
          setCenter(r);
          toast('Đã đọc link rút gọn và định vị. Kéo ghim đỏ để chỉnh chính xác nếu cần.');
        } else {
          toast('Chưa đọc được link rút gọn này. Cách chắc chắn nhất: trong Google Maps, nhấn giữ đúng vị trí để thả ghim đỏ → dãy số toạ độ hiện ở ô tìm kiếm → chạm để sao chép → dán vào đây.', true, 12000);
        }
      } finally {
        btn.disabled = false;
        btn.textContent = 'Dán';
      }
      return;
    }
    toast('Không tìm thấy toạ độ trong nội dung đã dán.', true);
  };
  $('btnSearch').onclick = () => searchPlaces('inSearch', 'searchResults', 'Không thấy kết quả. Thử ghi ngắn gọn hơn.', (place) => {
    setCenter(place.lngLat);
    if (!$('f_address').value) $('f_address').value = place.name.split(',').slice(0, 3).join(',');
    save();
  });
  $('inSearch').addEventListener('keydown', (e) => e.key === 'Enter' && $('btnSearch').click());
  $('inLink').addEventListener('keydown', (e) => e.key === 'Enter' && $('btnLocate').click());
  for (const b of $('editMode').querySelectorAll('button')) b.onclick = () => setEditMode(b.dataset.mode);
  for (const b of $('editStyle').querySelectorAll('button')) b.onclick = () => {
    for (const x of $('editStyle').querySelectorAll('button')) x.classList.toggle('on', x === b);
    editor.setStyle(styleFor(b.dataset.style), { diff: false });
  };
  $('btnUndoCorner').onclick = () => { state.plot.pop(); afterPlotChange(); };
  $('btnClearPlot').onclick = () => { state.plot = []; afterPlotChange(); };
  for (const b of document.querySelectorAll('[data-nudge]')) b.onclick = () => {
    const [dx, dy] = b.dataset.nudge.split(',').map(Number);
    if (!state.plot.length) return;
    const lat = state.plot[0][1];
    const mx = 1 / (111320 * Math.cos((lat * Math.PI) / 180)), my = 1 / 110574;
    state.plot = state.plot.map(([x, y]) => [x + dx * mx, y + dy * my]);
    afterPlotChange({ area: state.plotAreaExact, edges: state.plotEdgesExact }); // dịch ranh không đổi diện tích & cạnh
  };
  $('selProvince').onchange = () => { $('inLon0').hidden = $('selProvince').value !== 'manual'; resetCornerPreview(); save(); };
  $('inLon0').oninput = resetCornerPreview;
  $('inCorners').addEventListener('input', resetCornerPreview);
  $('fileCornersImage').onchange = async (e) => { await selectCornersImage(e.target.files[0]); e.target.value = ''; };
  $('btnReadImage').onclick = readCornersImage;
  $('btnCancelOcr').onclick = () => cancelOcr();
  $('btnReadCorners').onclick = readCorners;
  $('btnCorners').onclick = applyCorners;
  $('btnScan').onclick = scan;
  $('btnLmAdd').onclick = () => searchPlaces('lmSearch', 'lmResults', 'Không thấy kết quả.', (place) => {
    const name = place.name.split(',')[0].trim();
    const l = { id: 'lm/' + Date.now(), name, short: name, icon: '📍', lngLat: place.lngLat, custom: true };
    state.lmCustom.push(l);
    if (state.lmSel.length < 6) state.lmSel.push(l.id);
    $('lmSearch').value = '';
    renderRegional(); markDirty(); save();
  });
  $('lmSearch').addEventListener('keydown', (e) => e.key === 'Enter' && $('btnLmAdd').click());
  $('btnAutoPick').onclick = async () => {
    if (!state.pois.length) return toast('Hãy bấm “Quét tiện ích” trước.');
    $('btnAutoPick').disabled = true;
    try { if (await loadTrips()) autoPick(); } finally { $('btnAutoPick').disabled = false; }
  };
  $('poiFilter').oninput = renderPoiList;
  $('poiCatFilter').onchange = renderPoiList;
  $('selRadius').onchange = () => { refreshEditor(); save(); };
  $('fileMedia').onchange = async (e) => { await addMedia([...e.target.files]); e.target.value = ''; };
  $('fileVoice').onchange = async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    const project = projectRevision;
    try { const voice = await decodeFile(f); if (project !== projectRevision) return; clearSceneAudio(); state.voice = voice; state.voiceName = f.name; renderAudioInfo(); markDirty(); } catch (err) { toast('Không đọc được file âm thanh này: ' + err.message, true); }
    e.target.value = '';
  };
  $('fileMusic').onchange = async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    const project = projectRevision;
    try { const music = await decodeFile(f); if (project !== projectRevision) return; state.music = music; state.musicName = f.name; renderAudioInfo(); markDirty(); } catch (err) { toast('Không đọc được file nhạc này: ' + err.message, true); }
    e.target.value = '';
  };
  $('btnClearVoice').onclick = () => { state.voice = null; state.voiceName = ''; clearSceneAudio(); renderAudioInfo(); markDirty(); };
  $('btnClearMusic').onclick = () => { state.music = null; renderAudioInfo(); markDirty(); };
  $('btnRecord').onclick = toggleRecord;
  $('btnMusicPreview').onclick = previewMusic;
  $('btnDemo').onclick = playDemo;
  $('btnSceneScript').onclick = () => generateSceneNarration();
  $('btnAiScript').onclick = () => generateSceneNarration(true);
  $('btnAiVoice').onclick = () => generateSceneVoices();
  $('btnCancelAi').onclick = () => cancelAi();
  for (const id of ['aiKey', 'aiVoiceKey', 'aiTextProvider', 'aiVoiceProvider', 'aiTextModel', 'aiVoiceModel', 'aiVisionModel', 'aiConsent', 'aiVoiceConsent']) {
    const cancel = () => { cancelAi('Thiết lập AI thay đổi; hãy tạo lại với lựa chọn mới.'); cancelOcr('Thiết lập AI thay đổi; hãy đọc lại ảnh.'); };
    $(id).addEventListener('input', cancel); $(id).addEventListener('change', cancel);
  }
  for (const id of ['ocrCropX', 'ocrCropY', 'ocrCropWidth', 'ocrCropHeight']) {
    $(id).addEventListener('input', () => cancelOcr('Vùng ảnh đã đổi. Hãy bấm đọc lại để gửi đúng vùng mới.'));
  }
  for (const id of ['aiGender', 'aiSpeed']) $(id).addEventListener('change', () => {
    $('aiVoiceConsent').checked = false;
    clearSceneAudio();
    setAiStatus('Lựa chọn giọng đã đổi. Hãy xác nhận rồi tạo giọng theo lựa chọn mới.');
  });
  $('btnGenScript').onclick = () => {
    $('inScript').value = generateScript({
      info: info(), pois: selectedPois(), roads: state.roads.filter((r) => state.roadSel.includes(r.name)),
      tone: val('selTone'), speedKmh: tripSpeed(),
    });
    markDirty(); save();
  };
  $('btnCopyScript').onclick = async () => {
    try { await navigator.clipboard.writeText($('inScript').value); toast('Đã copy kịch bản.'); } catch (_) { $('inScript').select(); }
  };
  $('btnBuild').onclick = buildAndPlay;
  $('btnPlay').onclick = async () => {
    if (playing) return stopPreview();
    if (demoActive) return startPreview();
    if (dirty || !timeline) return buildAndPlay();
    startPreview();
  };
  $('scrub').oninput = () => {
    const current = activeTimeline();
    if (!current) return;
    stopPreview();
    playT = ($('scrub').value / 1000) * current.duration;
    renderPreview(playT);
  };
  $('btnExport').onclick = doExport;
  $('btnCancel').onclick = () => exportAbort && exportAbort.abort();
  $('btnCover').onclick = doCover;
  $('o_aspect').onchange = () => { fitPreview(); markDirty(); save(); };
  $('o_preset').addEventListener('change', () => {
    const pr = PRESETS[val('o_preset')];
    if (!pr) return;
    $('o_theme').value = pr.theme;
    $('o_theme').dispatchEvent(new Event('input'));
    $('o_theme').dispatchEvent(new Event('change'));
  });
  $('selIsoMode').addEventListener('change', async () => {
    // tốc độ mặc định đổi theo phương tiện, trừ khi người dùng đã tự nhập tốc độ riêng
    if (Object.values(USUAL_SPEED).includes(val('inSpeed'))) $('inSpeed').value = USUAL_SPEED[val('selIsoMode')];
    for (const p of allPois()) p.route = p.trip = null;
    if (state.pois.length && await loadTrips()) renderPoiList();
  });
  for (const id of ['o_timing', 'inSpeed']) $(id).addEventListener('change', () => { syncTiming(); renderPoiList(); });
  // Đổi phong cách thì lấy luôn màu của phong cách đó, trừ khi người dùng đã tự chọn màu riêng
  $('o_videoLook').addEventListener('change', () => {
    const theme = $('o_theme'), own = Object.values(VIDEO_LOOKS).map((l) => l.theme);
    if (val('o_preset') || !own.includes(theme.value.toLowerCase())) return;
    theme.value = VIDEO_LOOKS[val('o_videoLook')].theme;
    save();
  });
  for (const id of FIELDS) {
    const el = $(id);
    const changed = () => {
      const refreshDemo = (demoActive || demoPromise) && !state.center && ['o_videoLook', 'o_theme', 'o_preset', 'o_aspect'].includes(id);
      if (id === 'musicVol' && musicPreviewGain) musicPreviewGain.gain.value = +val(id);
      markDirty({ keepMusicPreview: id === 'musicVol' });
      if (refreshDemo) {
        const epoch = demoEpoch;
        void Promise.resolve(demoPromise).then(() => { if (epoch === demoEpoch && !state.center) return playDemo(); });
      }
    };
    el.addEventListener('change', () => { changed(); save(); });
    if (el.tagName === 'TEXTAREA' || ['text', 'number', 'range', 'color'].includes(el.type) || !el.type) el.addEventListener('input', () => { changed(); clearTimeout(bind._s); bind._s = setTimeout(save, 600); });
  }
  $('btnSaveProject').onclick = () => {
    saveFile(new Blob([JSON.stringify(snapshot(), null, 1)], { type: 'application/json' }), slug(val('f_title') || 'du-an') + '.json');
    toast('Đã lưu file dự án (không gồm ảnh, video, âm thanh).');
  };
  $('fileProject').onchange = async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    try {
      restore(JSON.parse(await f.text()), true);
      afterRestore();
      const saved = save();
      document.dispatchEvent(new CustomEvent('va:project-opened', { bubbles: true }));
      if (saved) toast('Đã mở dự án.');
    } catch (err) { toast('Không mở được dự án: ' + err.message, true, 7000); }
    e.target.value = '';
  };
  $('btnReset').onclick = () => {
    if (!confirm('Xoá toàn bộ để làm video mới?')) return;
    try { localStorage.removeItem(STORE); } catch (e) { reportStorageError(e); return; }
    location.reload();
  };
  window.addEventListener('resize', () => { clearTimeout(bind._r); bind._r = setTimeout(fitPreview, 150); });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && exportAbort) toast('Đang xuất video – hãy quay lại tab này, nếu không quá trình sẽ rất chậm.', true, 8000);
  });
}

const syncTiming = () => { $('speedRow').hidden = val('o_timing') !== 'speed'; };

function afterRestore() {
  syncTiming();
  if (!$('o_style').value) $('o_style').value = 'satellite';
  if (!$('o_orbit').value) $('o_orbit').value = '360';
  if (!$('selProvince').value) $('selProvince').value = 'auto';
  $('inLon0').hidden = $('selProvince').value !== 'manual';
  if (state.center) {
    centerMarker.setLngLat(state.center).addTo(editor);
    editor.jumpTo({ center: state.center, zoom: 16.5 });
    showCenter(state.center);
  } else { centerMarker.remove(); $('inLink').value = ''; }
  resetCornerPreview();
  refreshEditor(); renderPoiList(); renderRoads(); renderRegional(); renderReview(); fitPreview();
  if (!demoActive && !demoPromise) markDirty();
  renderSceneScripts();
  syncStudioUI();
}

async function main() {
  fillSelects();
  $('o_style').value = 'satellite';
  captureFieldDefaults();
  let saved = null;
  try { saved = localStorage.getItem(STORE); } catch (e) { reportStorageError(e); }
  if (saved) {
    try { restore(JSON.parse(saved)); } catch (e) { toast('Không khôi phục được dự án đã lưu: ' + e.message, true, 8000); }
  }
  initEditor();
  bind();
  initAdminSettings({ syncModels: syncAiModelChoices, notify: toast });
  registerCloudless(maplibregl);
  stage = new Stage($('stageMap'));
  fitPreview();
  await stage.init(val('o_style'), state.center || [106.7009, 10.7769]);
  initStudioUI({ getState: () => state, getTimeline: activeTimeline, isDemoActive: () => demoActive, isMusicPreviewing: () => !!musicPreviewSrc, buildPreview: buildAndPlay, exportVideo: doExport, setEditMode, fitPreview, fitEditor: () => editor.resize(), openApiSettings: openAdminSettings, toast });
  initViewer({ fit: fitPreview, seekBy, blockedReason: viewerBlocked, isLandscape: () => stageSize()[0] > stageSize()[1], notify: toast });
  fitPreview();
  editor.once('load', () => afterRestore());
  if (editor.loaded()) afterRestore();
  renderAudioInfo();
  renderSceneScripts(); syncAiButtons();
  $('btnCancelOcr').hidden = true;
  if (!canExport()) status('⚠️ Trình duyệt này không xuất được video – hãy mở bằng Chrome/Edge/Safari mới.');
  window.__va = { state, get timeline() { return timeline; }, get demoTimeline() { return demoTimeline; }, get demoActive() { return demoActive; }, stage, ensureBuilt, renderPreview, setCenter, doExport, playDemo };
  initializing = false;
  if (!hasProjectContent()) await playDemo();
}

main().catch((e) => { console.error('Không khởi tạo được ứng dụng:', e); toast('Không khởi tạo được ứng dụng: ' + e.message, true, 10000); });
