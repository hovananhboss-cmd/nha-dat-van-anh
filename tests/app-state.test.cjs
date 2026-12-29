const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');

const source = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8')
  .replace(/^import\s[\s\S]*?\sfrom\s+'[^']+';\r?\n/gm, '')
  .replace(/^main\(\)\.catch\([^\n]+\);\s*$/m, '');
const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const plain = (value) => JSON.parse(JSON.stringify(value));
const point = (id) => ({ id, name: 'Trường ' + id, cat: 'school', lngLat: [106.72, 10.94], dist: 100 });
const deferred = () => {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
};

function harness(overrides = {}) {
  const elements = new Map(), events = [], revoked = [], errors = [], timers = [], syncs = [];
  const nodes = () => [];
  function element(id) {
    if (elements.has(id)) return elements.get(id);
    const tag = html.match(new RegExp('<(input|select|textarea)\\b[^>]*\\bid="' + id + '"[^>]*>', 'i'));
    const attrs = tag ? tag[0] : '';
    const read = (key) => attrs.match(new RegExp('\\b' + key + '="([^"]*)"'))?.[1] || '';
    const el = {
      id, tagName: tag ? tag[1].toUpperCase() : 'DIV', type: read('type') || 'text',
      value: read('value'), checked: /\bchecked\b/.test(attrs), min: read('min'), max: read('max'),
      textContent: '', innerHTML: '', hidden: false, disabled: false,
      children: [],
      style: { setProperty() {} }, classList: { remove() {}, toggle() {}, add() {} },
      options: [], listeners: {}, querySelectorAll: nodes,
      addEventListener(type, callback) { (this.listeners[type] ||= []).push(callback); },
      appendChild(child) { this.children.push(child); }, append(...children) { this.children.push(...children); },
      setAttribute(name, value) { this[name] = value; }, removeAttribute(name) { delete this[name]; },
      getContext: () => ({ clearRect() {} }),
    };
    if (el.tagName === 'SELECT') {
      const content = html.slice(tag.index + attrs.length).split('</select>')[0];
      const options = [...content.matchAll(/<option\s+value="([^"]*)"([^>]*)>/g)];
      el.options = options.map((o) => ({ value: o[1] }));
      el.value = (options.find((o) => /\bselected\b/.test(o[2])) || options[0])?.[1] || '';
    }
    elements.set(id, el);
    return el;
  }
  const stage = { async setStyle() {}, setTheme() {}, setData() {}, map: { setPixelRatio() {}, resize() {} } };
  const builds = [], mixes = [];
  const context = vm.createContext({
    console: { error: (...args) => errors.push(args), warn() {} },
    document: { getElementById: element, querySelectorAll: nodes, addEventListener() {},
      createElement(tagName) { const node = element('created-' + elements.size); node.tagName = tagName.toUpperCase(); return node; },
      dispatchEvent: (e) => events.push(e.type), documentElement: { style: { setProperty() {} } },
      fonts: { check: () => true, async load() {} },
    },
    window: { addEventListener() {}, innerWidth: 1000, innerHeight: 900 },
    navigator: {}, performance: { now: () => 0 }, requestAnimationFrame() {},
    CustomEvent: class { constructor(type) { this.type = type; } },
    URL: { revokeObjectURL: (url) => revoked.push(url), createObjectURL: () => 'blob:test' },
    setTimeout: (callback) => { timers.push(callback); return timers.length; }, clearTimeout() {},
    localStorage: { setItem() {}, getItem: () => null },
    CATS: { school: { label: 'Trường', color: '#fff', icon: '' } },
    LANDMARKS: [], INFRA_LIST: [], PRESETS: {},
    MAP_STYLES: { satellite: { credit: 'OSM', haze: false }, day: { credit: 'OSM', haze: false } },
    centroid: (points) => points[0], haversine: () => 100, poiDistance: () => 100, fmtDist: String, TRAVEL_MODES: { motor_scooter: 'xe máy', auto: 'ô tô' },
    feature: (type, coordinates, properties = {}) => ({ type: 'Feature', properties, geometry: { type, coordinates } }),
    collection: (features = []) => ({ type: 'FeatureCollection', features }), polygonFC: (ring) => ({ type: 'FeatureCollection', features: ring?.length >= 3 ? [ring] : [] }),
    tripMinutes: () => 3, tripTimes: async () => new Map(), edgeOf: () => [106, 10], unclearName: () => false, polygonArea: () => 130,
    shortlist: (pois) => pois, pickPois: (pois) => pois.slice(0, 1).map((p) => p.id), reviewProject: () => [], updateStep() {},
    connectRoad: async () => ({ coords: [[106, 10], [107, 11]], distance: 100, road: true, point: [107, 11] }),
    pickImagery: async () => ({ wide: 'latest', maxzoom: 19 }), iconSvg: () => '', lookFonts: () => ['600 20px x', '700 20px x', '800 20px x'],
    fetchPlaceName: async () => 'Phường Thuận Giao, TP. Hồ Chí Minh',
    fetchRoute: async () => ({ coords: [[106, 10], [107, 11]], distance: 100, road: true }),
    buildTimeline: (input) => { builds.push(input); return { duration: 10, scenes: [], applyMap() {}, prepare() {}, drawOverlay() {} }; },
    mixAudio: async (input) => { mixes.push(input); return null; },
    levelAudio: (buffer) => buffer,
    canExport: () => true, AbortController,
    generateSceneScript: ({ scenes }) => scenes.map(({ sceneKey }) => ({ sceneKey, text: 'Lời mẫu ' + sceneKey })),
    VIDEO_LOOKS: { signature: { label: 'Ánh kim', theme: '#e9b13c' } }, MUSIC_TRACKS: { studio: { label: 'Studio' } },
    initStudioUI() {}, syncStudioUI: () => syncs.push(true),
    ...overrides,
  });
  vm.runInContext(source + `
    globalThis.app = { state, snapshot, restore, prepareProject, captureFieldDefaults, bind, markDirty, ensureBuilt, save, doExport,
      playDemo, startPreview, stopPreview, renderSceneScripts, generateSceneNarration, generateSceneVoices, previewMusic,
      previewSceneVoice,
      selectCornersImage, readCornersImage, cancelOcr, hasProjectContent,
      get demoActive() { return demoActive; }, get activeTimeline() { return activeTimeline(); },
      get aiTask() { return aiTask; }, get ocrTask() { return ocrTask; },
      get timeline() { return timeline; }, get dirty() { return dirty; },
      setStage(value) { stage = value; }, setRecorder(value) { recorder = value; },
      refreshEditor, setEditor(value) { editor = value; },
      useEditorRenders() { refreshEditor = globalThis.app.refreshEditor; },
      setCornersPreview(points, area, edges) { cornerResult = points; cornerArea = area; cornerLens = edges; },
      setAudioContext(value) { audioCtx = value; }, finishInit() { initializing = false; },
      setVoiceDecoder(value) { decodeFile = value; },
      stubRenders() { renderPoiList = renderRoads = renderRegional = refreshEditor = fitPreview = resetCornerPreview = afterRestore = () => {}; },
    };
  `, context, { filename: 'app.js' });
  element('o_style').options = [{ value: 'satellite' }, { value: 'day' }];
  element('o_style').value = 'satellite';
  element('selTone').options = [{ value: 'natural' }]; element('selTone').value = 'natural';
  element('selProvince').options = [{ value: 'auto' }, { value: 'manual' }]; element('selProvince').value = 'auto';
  for (const [id, values] of Object.entries({ o_videoLook: ['signature', 'aurora', 'editorial', 'minimal', 'garden', 'pulse', 'blueprint'], musicTrack: ['studio', 'cinema', 'bright', 'calm', 'modern', 'warm'], aiGender: ['female', 'male'], aiSpeed: ['1', '0.85', '1.15'] })) {
    Object.assign(element(id), { tagName: 'SELECT', type: 'select-one', options: values.map((value) => ({ value })), value: values[0] });
  }
  Object.assign(element('o_autoReadCorners'), { tagName: 'INPUT', type: 'checkbox', checked: true });
  Object.assign(element('aiConsent'), { tagName: 'INPUT', type: 'checkbox', checked: false });
  context.app.captureFieldDefaults();
  context.app.setStage(stage);
  context.app.stubRenders();
  return { app: context.app, context, element, events, revoked, errors, builds, mixes, stage, timers, syncs };
}

test('Snapshot giữ POI được chọn ở vị trí 551 trong ngân sách 500 và lọc orphan', () => {
  const { app } = harness();
  app.state.pois = Array.from({ length: 600 }, (_, i) => point('poi/' + i));
  app.state.custom = [point('custom/1')];
  app.state.selected = ['poi/550', 'poi/599', 'custom/1'];
  const saved = plain(app.snapshot());
  assert.equal(saved.pois.length, 500);
  assert.ok(saved.pois.some((p) => p.id === 'poi/550'));
  saved.selected.push('missing');
  app.restore(saved);
  assert.deepEqual(plain(app.state.selected), ['poi/550', 'poi/599', 'custom/1']);
});

test('Nhãn editor sau restore dùng diện tích XY VN-2000, dự án GPS vẫn tính từ polygon', async () => {
  const geoSource = fs.readFileSync(path.join(__dirname, '..', 'js', 'geo.js'), 'utf8');
  const { polygonArea, fmtArea, circlePolygon } = await import('data:text/javascript;base64,' + Buffer.from(geoSource).toString('base64'));
  const project = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'samples', 'du-an-mau-van-anh.json'), 'utf8'));
  const { app, element } = harness({ polygonArea, fmtArea, circlePolygon });
  element('selTone').options = [{ value: 'pro' }];
  app.setEditor({ getSource: () => ({ setData() {} }) });
  app.restore(project);
  app.refreshEditor();
  assert.equal(element('plotArea').textContent, 'Diện tích đo: 130 m² · 4 góc');
  assert.equal(app.state.plotAreaExact, 130.003225);
  assert.notEqual(fmtArea(polygonArea(project.plot)), fmtArea(project.plotAreaExact));
  app.restore({ v: 4, center: project.center, plot: project.plot });
  app.refreshEditor();
  assert.equal(element('plotArea').textContent, `Diện tích đo: ${fmtArea(polygonArea(project.plot))} · 4 góc`);
});

test('Áp dụng góc cập nhật ngay nhãn và thông báo theo diện tích XY; GPS giữ diện tích polygon', async () => {
  const geoSource = fs.readFileSync(path.join(__dirname, '..', 'js', 'geo.js'), 'utf8');
  const { polygonArea, fmtArea, circlePolygon, centroid, haversine, bboxOf } = await import('data:text/javascript;base64,' + Buffer.from(geoSource).toString('base64'));
  const project = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'samples', 'du-an-mau-van-anh.json'), 'utf8'));
  const { app, element } = harness({ polygonArea, fmtArea, circlePolygon, centroid, haversine, bboxOf });
  app.bind(); app.useEditorRenders();
  app.setEditor({ getSource: () => ({ setData() {} }), fitBounds() {} });
  app.state.center = project.center;
  for (const [exact, edges] of [[project.plotAreaExact, project.plotEdgesExact], [0, null]]) {
    app.setCornersPreview(project.plot, exact, edges);
    element('btnCorners').onclick();
    const areaText = fmtArea(exact > 0 ? exact : polygonArea(project.plot));
    assert.equal(element('plotArea').textContent, `Diện tích đo: ${areaText} · 4 góc`);
    assert.ok(element('toast').textContent.startsWith(`Đã vẽ ranh lô đất 4 góc · ${areaText}.`));
    assert.equal(app.state.plotAreaExact, exact);
    assert.deepEqual(plain(app.state.plotEdgesExact), edges);
    assert.equal(app.snapshot().plotAreaExact, exact);
  }
});

test('Restore kiểm tra toàn bộ trước mutate, giữ state/UI và tài nguyên khi dữ liệu lỗi', () => {
  const { app, element, revoked } = harness();
  app.restore({ v: 3, center: [106, 11], fields: { f_title: 'Dự án A' } });
  app.state.media = [{ url: 'blob:a' }];
  const before = plain(app.state);
  for (const invalid of [
    { pois: {} }, { custom: null }, { plot: [[181, 10]] }, { center: [106, Infinity] },
    { center: [106, 10, 0] }, { selected: [42] }, { fields: [] },
    { fields: { o_clean: 'false' } }, { fields: { o_aspect: 'bad' } },
    { fields: { inSpeed: 'NaN' } }, { fields: { musicVol: '2' } },
    { fields: { o_theme: '#bad' } }, { center: ['106', 10] },
    { pois: [{ ...point('p'), lngLat: [106, 91] }] }, { lmCustom: [null] },
    { roadSel: {} }, { roads: [{ name: 'Đường', lines: [] }] },
    { pois: [point('p'), point('p')] },
    { pois: [{ ...point('p'), cat: 'bad' }] }, { roads: [{ name: 'Đường', lines: [[106, 10]] }] },
    { v: 7 }, { plotEdgesExact: [1] },
  ]) {
    assert.throws(() => app.restore({ v: 3, ...invalid }, true), /không hợp lệ/, JSON.stringify(invalid));
    assert.deepEqual(plain(app.state), before);
    assert.equal(element('f_title').value, 'Dự án A');
    assert.equal(revoked.length, 0);
  }
});

test('Migration v1/v2 bỏ các lựa chọn mặc định cũ, giữ lựa chọn người dùng', () => {
  const { app, context } = harness();
  const defaults = ['tdm_center', 'hcm_center', 'tsn', 'long_thanh', 'cat_lai'];
  context.LANDMARKS.push(...defaults.map((id) => ({ id })));
  context.INFRA_LIST.push({ id: 'infra' });
  for (const v of [1, 2]) {
    app.restore({ v, lmSel: defaults, infraSel: ['infra'] });
    assert.deepEqual(plain(app.state.lmSel), []);
    assert.deepEqual(plain(app.state.infraSel), []);
    app.restore({ v, lmSel: ['tsn'] });
    assert.deepEqual(plain(app.state.lmSel), ['tsn']);
  }
});

test('Restore v1–v4 dùng defaults độc lập, không rò fields hoặc selection từ dự án trước', () => {
  const { app, element } = harness();
  for (const version of [undefined, 1, 2, 3, 4]) {
    app.restore({ v: 3, center: [106, 11], fields: { f_title: 'A', f_phone: '123', o_style: 'day', o_clean: false } });
    app.state.lmSel = ['old']; app.state.infraSel = ['old'];
    app.restore({ ...(version === undefined ? {} : { v: version }), fields: { f_title: 'B' } });
    assert.equal(element('f_title').value, 'B');
    assert.equal(element('f_phone').value, '');
    assert.equal(element('o_style').value, 'satellite');
    assert.equal(element('o_clean').checked, true);
    assert.equal(app.state.center, null);
    assert.deepEqual(plain(app.state.lmSel), []);
    assert.deepEqual(plain(app.state.infraSel), []);
  }
});

test('Mở file B dọn media, recorder và audio A chỉ sau validate, phát event thành công', async () => {
  const { app, element, events, revoked } = harness();
  app.bind();
  const calls = [];
  const video = { pause: () => calls.push('pause'), removeAttribute: (name) => calls.push('remove:' + name), load: () => calls.push('load') };
  app.state.media = [{ type: 'video', el: video, url: 'blob:a' }];
  app.state.voice = { duration: 2 }; app.state.voiceName = 'A';
  app.state.music = { duration: 2 }; app.state.musicName = 'A';
  const recorder = { state: 'recording', stop: () => calls.push('stop'), stream: { getTracks: () => [{ stop: () => calls.push('track') }] } };
  app.setRecorder(recorder);
  const open = (data) => element('fileProject').onchange({ target: { files: [{ text: async () => JSON.stringify(data) }], value: 'file' } });
  await open({ v: 3, pois: {} });
  assert.equal(calls.length, 0);
  assert.equal(events.length, 0);
  await open({ v: 3, fields: { f_title: 'B' } });
  assert.deepEqual(calls, ['stop', 'track', 'pause', 'remove:src', 'load']);
  assert.deepEqual(revoked, ['blob:a']);
  assert.equal(app.state.voice, null); assert.equal(app.state.music, null);
  assert.equal(app.state.voiceName, ''); assert.equal(app.state.musicName, '');
  assert.deepEqual(plain(app.state.media), []);
  assert.equal(element('voiceInfo').textContent, '');
  assert.equal(element('musicInfo').textContent, '');
  assert.deepEqual(events, ['va:project-opened']);
});

test('Audio đang decode của A không quay lại dự án B', async () => {
  const { app, element } = harness();
  app.bind();
  const wait = deferred();
  app.setVoiceDecoder(() => wait.promise);
  const reading = element('fileVoice').onchange({ target: { files: [{ name: 'A.wav' }], value: '' } });
  app.restore({ v: 3 }, true);
  wait.resolve({ duration: 3 });
  await reading;
  assert.equal(app.state.voice, null);
});

test('Quét chỉ phát va:scan-complete khi dữ liệu được nhận thành công', async () => {
  let fail = true;
  const { app, element, events } = harness({ fetchSurroundings: async () => {
    if (fail) throw new Error('Quét lỗi');
    return { pois: [point('p')], roads: [], seconds: 1, sources: ['test'] };
  } });
  app.bind();
  app.state.center = [106, 10]; app.state.selected = ['p'];
  await element('btnScan').onclick();
  assert.deepEqual(events, []);
  fail = false;
  await element('btnScan').onclick();
  assert.deepEqual(events, ['va:scan-complete']);
});

test('Quét điền tên khu vực nhưng giữ chữ người dùng tự gõ; tắt tuỳ chọn thì không đưa vào video', async () => {
  const { app, element, builds } = harness({ fetchSurroundings: async () => ({ pois: [point('p')], roads: [], seconds: 1, sources: ['test'] }) });
  app.bind();
  app.state.center = [106, 10]; app.state.selected = ['p'];
  await element('btnScan').onclick();
  assert.equal(element('f_place').value, 'Phường Thuận Giao, TP. Hồ Chí Minh');
  await app.ensureBuilt();
  assert.equal(builds.at(-1).place, 'Phường Thuận Giao, TP. Hồ Chí Minh');
  element('f_place').value = 'Khu dân cư Thuận Giao';
  await element('btnScan').onclick();
  assert.equal(element('f_place').value, 'Khu dân cư Thuận Giao');
  element('o_place').checked = false; app.markDirty();
  await app.ensureBuilt();
  assert.equal(builds.at(-1).place, '');
});

test('Tắt dòng ghi công cuối video thì video và bản lưu đều nhớ', async () => {
  const { app, element, builds } = harness();
  app.state.center = [106, 10]; app.state.pois = [point('p')]; app.state.selected = ['p'];
  element('o_madeWith').checked = true;
  await app.ensureBuilt();
  assert.equal(builds.at(-1).opts.madeWith, true);
  element('o_madeWith').checked = false; app.markDirty();
  await app.ensureBuilt();
  assert.equal(builds.at(-1).opts.madeWith, false);
  assert.equal(app.snapshot().fields.o_madeWith, false);
});

test('ensureBuilt dùng chung promise và dựng lại snapshot mới khi đổi trong await route', async () => {
  const wait = deferred();
  let routes = 0;
  const h = harness({ fetchRoute: async () => { routes++; if (routes === 1) await wait.promise; return { coords: [[106, 10], [107, 11]], distance: 100 }; } });
  const { app, element, builds } = h;
  app.state.center = [106, 10]; app.state.pois = [point('p')]; app.state.selected = ['p'];
  const first = app.ensureBuilt(), second = app.ensureBuilt();
  assert.equal(first, second);
  element('f_title').value = 'Mới'; app.markDirty();
  wait.resolve();
  await first;
  assert.equal(routes, 2);
  assert.equal(builds.length, 1);
  assert.equal(builds[0].info.title, 'Mới');
  assert.equal(app.dirty, false);
});

for (const phase of ['style', 'font', 'audio']) {
  test('Revision trong await ' + phase + ' không commit timeline cũ', async () => {
    const entered = deferred(), wait = deferred();
    let calls = 0;
    const h = harness(phase === 'audio' ? { mixAudio: async () => { calls++; if (calls === 1) { entered.resolve(); await wait.promise; } return null; } } : {});
    if (phase === 'style') h.stage.setStyle = async () => { calls++; if (calls === 1) { entered.resolve(); await wait.promise; } };
    if (phase === 'font') h.context.document.fonts = { check: () => false, load: async () => { calls++; if (calls <= 3) { entered.resolve(); await wait.promise; } } };
    h.app.state.center = [106, 10]; h.element('o_mode').value = 'radar';
    const building = h.app.ensureBuilt();
    await entered.promise;
    h.element('f_title').value = 'Mới'; h.app.markDirty();
    wait.resolve();
    await building;
    assert.equal(h.builds.at(-1).info.title, 'Mới');
    assert.equal(h.app.dirty, false);
    assert.equal(h.builds.length, phase === 'audio' ? 2 : 1);
  });
}

test('Build lỗi giữ dirty và cho phép thử lại, không nuốt font/audio error', async () => {
  let failed = true;
  const { app, element } = harness({ mixAudio: async () => { if (failed) throw new Error('audio lỗi'); return null; } });
  app.state.center = [106, 10]; element('o_mode').value = 'radar';
  await assert.rejects(app.ensureBuilt(), /audio lỗi/);
  assert.equal(app.dirty, true);
  assert.equal(app.timeline, null);
  failed = false;
  await app.ensureBuilt();
  assert.equal(app.dirty, false);
});

test('Lỗi tác vụ đã cũ không ngăn dựng lại dự án mới', async () => {
  const wait = deferred();
  let attempts = 0;
  const { app, element, errors, builds } = harness({ fetchRoute: async () => { attempts++; if (attempts === 1) return wait.promise; return { coords: [[106, 10], [107, 11]], distance: 100 }; } });
  app.state.center = [106, 10]; app.state.pois = [point('p')]; app.state.selected = ['p'];
  const building = app.ensureBuilt();
  element('f_title').value = 'B'; app.markDirty();
  wait.reject(new Error('Tuyến của A lỗi'));
  await building;
  assert.equal(builds[0].info.title, 'B');
  assert.equal(errors.length, 1);
  assert.equal(app.dirty, false);
});

test('Export dựng sau khi chờ wake-lock, không dùng snapshot cũ', async () => {
  const lock = deferred();
  const { app, element, builds } = harness({ navigator: { wakeLock: { request: () => lock.promise } }, exportVideo: async () => { throw new Error('Dừng test'); } });
  app.state.center = [106, 10]; element('o_mode').value = 'radar';
  const exporting = app.doExport();
  assert.equal(builds.length, 0);
  element('f_title').value = 'B'; app.markDirty();
  lock.resolve(null);
  await exporting;
  assert.equal(builds[0].info.title, 'B');
});

test('Export đồng thời chỉ xuất một lần và không cho dựng đè sân khấu đang xuất', async () => {
  const entered = deferred(), wait = deferred();
  let exports = 0;
  const { app, element } = harness({ exportVideo: async () => { exports++; entered.resolve(); await wait.promise; throw new Error('Dừng test'); } });
  app.state.center = [106, 10]; element('o_mode').value = 'radar';
  const first = app.doExport(), second = app.doExport();
  assert.equal(first, second);
  await entered.promise;
  app.markDirty();
  await assert.rejects(app.ensureBuilt(), /Đang xuất/);
  assert.throws(() => app.restore({ v: 3 }, true), /chờ/);
  wait.resolve();
  await first;
  assert.equal(exports, 1);
});

test('localStorage failure thông báo một lần mỗi đợt lỗi và vẫn cho lưu lại', () => {
  let failing = true, notifications = 0;
  const h = harness({ localStorage: { setItem() { if (failing) throw new Error('quota'); } } });
  const toast = h.element('toast');
  Object.defineProperty(toast, 'textContent', { set() { notifications++; } });
  h.app.save(); h.app.save();
  assert.equal(notifications, 1);
  assert.equal(h.errors.length, 2);
  failing = false; h.app.save();
  failing = true; h.app.save();
  assert.equal(notifications, 2);
});

test('Thông báo mở thành công không che lỗi lưu localStorage', async () => {
  const { app, element, events } = harness({ localStorage: { setItem() { throw new Error('quota'); } } });
  app.bind();
  await element('fileProject').onchange({ target: { files: [{ text: async () => '{"v":3}' }], value: '' } });
  assert.match(element('toast').textContent, /Không thể lưu\/đọc/);
  assert.deepEqual(events, ['va:project-opened']);
});

test('Input số/range/color đánh dấu revision ngay và đồng bộ UI', () => {
  const { app, element, syncs } = harness();
  app.bind();
  for (const id of ['inSpeed', 'musicVol', 'o_theme']) {
    const before = syncs.length;
    assert.ok(element(id).listeners.input.length);
    element(id).listeners.input.forEach((listener) => listener());
    assert.ok(syncs.length > before);
  }
});

const twoScenes = (input) => {
  const rows = input.narration || [];
  const scenes = [{ name: 'intro', dur: 2 }, { name: 'outro', dur: 3 }];
  let start = 0;
  for (const scene of scenes) {
    const row = rows.find((row) => row.sceneKey === scene.name + ':0');
    scene.dur = Math.max(scene.dur, (row?.duration || 0) + 0.25);
    scene.start = start; start += scene.dur;
  }
  return { duration: start, scenes, applyMap() {}, prepare() {}, drawOverlay() {} };
};
const demoProject = () => ({ center: [106.72126, 10.94027], plot: [], roads: [], opts: { theme: '#123456' } });
function prepareAi(h) {
  h.app.state.center = [106, 10]; h.element('o_mode').value = 'radar';
  h.element('aiConsent').checked = true;
  h.element('aiVoiceConsent').checked = true;
  h.element('aiKey').value = 'text-secret'; h.element('aiVoiceKey').value = 'voice-secret';
  h.element('aiTextProvider').value = 'motapis'; h.element('aiTextModel').value = 'model-text';
  h.element('aiVoiceProvider').value = 'kie'; h.element('aiVoiceModel').value = 'model-voice';
}

test('v5 lưu look/nhạc/giới tính/tốc độ/OCR và chỉ giữ sceneKey/text, không lưu key/consent/audio', () => {
  const { app, element } = harness();
  for (const [id, value] of Object.entries({ o_videoLook: 'garden', musicTrack: 'warm', aiGender: 'male', aiSpeed: '1.15', aiKey: 'text-secret', aiVoiceKey: 'voice-secret' })) element(id).value = value;
  element('aiConsent').checked = true;
  app.state.narration = [{ sceneKey: 'intro:0', text: 'Lời đọc', buffer: { secret: 'audio-data' }, duration: 4, apiKey: 'row-secret' }];
  const saved = plain(app.snapshot());
  assert.equal(saved.v, 6);
  assert.deepEqual(saved.narration, [{ sceneKey: 'intro:0', text: 'Lời đọc' }]);
  assert.equal(saved.fields.musicTrack, 'warm'); assert.equal(saved.fields.o_videoLook, 'garden');
  assert.equal(saved.fields.aiGender, 'male'); assert.equal(saved.fields.aiSpeed, '1.15');
  assert.equal(saved.fields.o_autoReadCorners, true);
  assert.doesNotMatch(JSON.stringify(saved), /secret|aiConsent|audio-data|buffer|duration/);
  app.restore(saved);
  assert.equal(app.state.narration[0].buffer, undefined);
  assert.equal(element('musicTrack').value, 'warm');
  app.restore({ v: 3 });
  assert.deepEqual(plain(app.state.narration), []);
  assert.equal(element('o_videoLook').value, 'signature'); assert.equal(element('musicTrack').value, 'studio');
  assert.equal(element('aiGender').value, 'female'); assert.equal(element('aiSpeed').value, '1');
});

test('v4 từ chối narration sai/trùng/khóa lạ và option sai trước khi mutate', () => {
  const { app } = harness();
  app.restore({ v: 4, narration: [{ sceneKey: 'poi:0', text: 'Giữ nguyên' }] });
  const before = plain(app.snapshot());
  for (const narration of [null, {}, [null], [{ sceneKey: 'intro:00', text: 'x' }], [{ sceneKey: 'unknown:0', text: 'x' }], [{ sceneKey: 'intro:0', text: 2 }], [{ sceneKey: 'poi:0', text: 'a' }, { sceneKey: 'poi:0', text: 'b' }]]) {
    assert.throws(() => app.restore({ v: 4, narration }, true), /không hợp lệ/);
    assert.deepEqual(plain(app.snapshot()), before);
  }
  for (const fields of [{ musicTrack: 'missing' }, { o_videoLook: 'missing' }, { aiGender: 'other' }, { aiSpeed: '9' }, { o_autoReadCorners: 'yes' }]) assert.throws(() => app.restore({ v: 4, fields }), /không hợp lệ/);
});

test('Demo chạy riêng, không tạo AudioContext/lưu project; export thiếu center không xuất mẫu', async () => {
  let audioOpened = 0, saves = 0, exports = 0;
  const h = harness({ createDemoProject: demoProject, buildTimeline: twoScenes, localStorage: { setItem() { saves++; } },
    window: { AudioContext: class { constructor() { audioOpened++; } }, addEventListener() {} }, exportVideo: async () => { exports++; } });
  const before = plain(h.app.snapshot());
  h.app.finishInit();
  await h.app.playDemo();
  assert.equal(h.app.demoActive, true); assert.equal(h.app.timeline, null);
  assert.equal(h.element('demoBadge').hidden, false);
  assert.deepEqual(plain(h.app.snapshot()), before);
  assert.equal(audioOpened, 0); assert.equal(saves, 0);
  await h.app.doExport();
  assert.equal(exports, 0); assert.equal(h.app.demoActive, false);
  assert.match(h.element('toast').textContent, /Chưa có vị trí/);
});

test('Demo trên dự án có sẵn không ghi đè state; edit dừng mẫu và dựng lại timeline thật', async () => {
  const h = harness({ createDemoProject: demoProject, buildTimeline: twoScenes });
  h.app.state.center = [106, 10]; h.element('o_mode').value = 'radar'; h.element('f_title').value = 'Dự án thật';
  await h.app.ensureBuilt();
  h.app.finishInit();
  const before = plain(h.app.snapshot());
  await h.app.playDemo();
  assert.deepEqual(plain(h.app.snapshot()), before);
  h.element('f_title').value = 'Mới'; h.app.markDirty();
  assert.equal(h.app.demoActive, false); assert.equal(h.element('demoBadge').hidden, true);
  await h.app.ensureBuilt();
  assert.deepEqual(plain(h.app.state.center), [106, 10]);
  assert.equal(h.app.activeTimeline, h.app.timeline); assert.equal(h.app.dirty, false);
});

test('Build chờ demo đổi style, không để demo muộn ghi đè dự án thật', async () => {
  const entered = deferred(), wait = deferred();
  const h = harness({ createDemoProject: demoProject, buildTimeline: twoScenes });
  let styles = 0;
  h.stage.setStyle = async () => { if (++styles === 1) { entered.resolve(); await wait.promise; } };
  const demo = h.app.playDemo(); await entered.promise;
  h.app.state.center = [106, 10]; h.element('o_mode').value = 'radar';
  const building = h.app.ensureBuilt();
  wait.resolve(); await Promise.all([demo, building]);
  assert.equal(h.app.demoActive, false); assert.ok(h.app.timeline); assert.equal(h.app.dirty, false);
  assert.equal(h.element('demoBadge').hidden, true);
});

test('Narration timeline kéo dài đúng cảnh và mix start+0.1, không trộn giọng toàn bài cùng lúc', async () => {
  const h = harness({ buildTimeline: twoScenes });
  h.app.state.center = [106, 10]; h.element('o_mode').value = 'radar'; h.element('musicTrack').value = 'cinema';
  const buffer = { duration: 4 };
  h.app.state.voice = { duration: 40 };
  h.app.state.narration = [{ sceneKey: 'intro:0', text: 'Cảnh đầu', buffer, duration: 4 }];
  await h.app.ensureBuilt();
  assert.equal(h.mixes[0].voice, null);
  assert.equal(h.mixes[0].musicTrack, 'cinema');
  assert.equal(h.mixes[0].narration[0].buffer, buffer); assert.equal(h.mixes[0].narration[0].start, 0.1);
  assert.equal(h.app.timeline.scenes[0].dur, 4.25); assert.equal(h.app.timeline.scenes[1].start, 4.25);
  h.app.bind(); h.app.setVoiceDecoder(async () => ({ duration: 7 }));
  await h.element('fileVoice').onchange({ target: { files: [{ name: 'manual.wav' }], value: '' } });
  await h.app.ensureBuilt();
  assert.equal(h.mixes.at(-1).voice.duration, 7);
  assert.deepEqual(plain(h.mixes.at(-1).narration), []);
});

test('Tạo kịch bản mẫu theo cảnh giữ nguyên inScript thủ công và cho dựng lại khi cảnh đã bị bỏ', async () => {
  const h = harness({ buildTimeline: twoScenes }); prepareAi(h);
  h.element('inScript').value = 'Bản thủ công';
  h.app.state.narration = [{ sceneKey: 'poi:99', text: 'Cảnh đã bỏ' }];
  await h.app.generateSceneNarration();
  assert.deepEqual(plain(h.app.state.narration).map((row) => row.sceneKey), ['intro:0', 'outro:0']);
  assert.equal(h.element('inScript').value, 'Bản thủ công');
});

test('AI yêu cầu consent, khóa current/provider/model; double-click chỉ gửi một lần và edit hủy kết quả cũ', async () => {
  const entered = deferred(), wait = deferred();
  const requests = [];
  const h = harness({ buildTimeline: twoScenes, generateAiSceneScript: async (input) => { requests.push(input); entered.resolve(); return wait.promise; } });
  prepareAi(h); h.app.bind(); h.element('aiConsent').checked = false;
  await h.app.generateSceneNarration(true);
  assert.equal(requests.length, 0); assert.match(h.element('aiStatus').textContent, /đồng ý/);
  h.element('aiConsent').checked = true;
  const first = h.app.generateSceneNarration(true), second = h.app.generateSceneNarration(true);
  await entered.promise;
  assert.equal(requests.length, 1); assert.equal(requests[0].apiKey, 'text-secret');
  assert.equal(requests[0].provider, 'motapis'); assert.equal(requests[0].model, 'model-text');
  h.element('f_title').value = 'Mới'; h.app.markDirty();
  assert.equal(requests[0].signal.aborted, true);
  wait.resolve([{ sceneKey: 'intro:0', text: 'Cũ' }, { sceneKey: 'outro:0', text: 'Cũ' }]);
  await Promise.all([first, second]);
  assert.deepEqual(plain(h.app.state.narration), []); assert.equal(h.app.aiTask, null);
  assert.doesNotMatch(h.element('aiStatus').textContent, /Đã tạo kịch bản bằng AI/);
});

test('Giọng đọc yêu cầu xác nhận dịch vụ có phí trước khi gửi', async () => {
  const requests = [];
  const h = harness({ buildTimeline: twoScenes, synthesizeSceneVoice: async (input) => { requests.push(input); return { blob: { arrayBuffer: async () => new ArrayBuffer(1) } }; } });
  prepareAi(h); h.app.bind(); h.app.state.narration = [{ sceneKey: 'intro:0', text: 'Đầu' }];
  h.element('aiVoiceConsent').checked = false;
  await h.app.generateSceneVoices();
  assert.equal(requests.length, 0);
  assert.match(h.element('aiStatus').textContent, /xác nhận.*phí/i);
  h.element('aiVoiceConsent').checked = true;
  await h.app.generateSceneVoices();
  assert.equal(requests.length, 1);
});

test('Tạo giọng từng cảnh tuần tự, decode và commit atomically; sửa textarea bỏ buffer/duration', async () => {
  let active = 0, peak = 0;
  const requests = [];
  const h = harness({ buildTimeline: twoScenes, synthesizeSceneVoice: async (input) => {
    active++; peak = Math.max(peak, active); requests.push(input); await Promise.resolve(); active--;
    return { blob: { arrayBuffer: async () => new ArrayBuffer(1) }, voice: 'stub' };
  } });
  prepareAi(h); h.app.bind(); h.app.setAudioContext({ decodeAudioData: async () => ({ duration: 4 }) });
  h.app.state.narration = [{ sceneKey: 'intro:0', text: 'Đầu' }, { sceneKey: 'outro:0', text: 'Cuối' }];
  await h.app.generateSceneVoices();
  assert.equal(peak, 1); assert.equal(requests.length, 2); assert.equal(requests[0].apiKey, 'voice-secret');
  assert.equal(requests[0].provider, 'kie'); assert.equal(requests[0].gender, 'female'); assert.equal(requests[0].speed, 1);
  assert.ok(h.app.state.narration.every((row) => row.buffer && row.duration === 4));
  const holder = h.element('sceneScripts').children.at(-2);
  const input = holder.children[0].children[0];
  input.value = 'Đã sửa'; input.oninput();
  assert.equal(h.app.state.narration[0].text, 'Đã sửa');
  assert.equal(h.app.state.narration[0].buffer, undefined); assert.equal(h.app.state.narration[0].duration, undefined);
  assert.ok(h.app.state.narration[1].buffer);
});

test('Mở dự án khi AI đang decode giọng không đưa audio trở lại và lỗi AI không giả thành thành công', async () => {
  const entered = deferred(), wait = deferred();
  const h = harness({ buildTimeline: twoScenes, synthesizeSceneVoice: async () => ({ blob: { arrayBuffer: async () => new ArrayBuffer(1) } }) });
  prepareAi(h); h.app.state.narration = [{ sceneKey: 'intro:0', text: 'A' }];
  h.app.setAudioContext({ decodeAudioData: async () => { entered.resolve(); return wait.promise; } });
  const generating = h.app.generateSceneVoices(); await entered.promise;
  h.app.restore({ v: 4, center: [107, 11], narration: [{ sceneKey: 'intro:0', text: 'B' }] }, true);
  wait.resolve({ duration: 4 }); await generating;
  assert.equal(h.app.state.narration[0].text, 'B'); assert.equal(h.app.state.narration[0].buffer, undefined);
  const failing = harness({ buildTimeline: twoScenes, generateAiSceneScript: async () => { throw new Error('Nhà cung cấp lỗi'); } });
  prepareAi(failing); await failing.app.generateSceneNarration(true);
  assert.deepEqual(plain(failing.app.state.narration), []); assert.match(failing.element('aiStatus').textContent, /Nhà cung cấp lỗi/);
});

test('Nhạc preview toggle/cancel pending/volume và dọn source khi người dùng sửa dự án', async () => {
  const wait = deferred(), requests = [], sources = [], gains = [];
  const h = harness({ musicLoop: async (sr, track) => { requests.push([sr, track]); return wait.promise; } });
  h.app.finishInit(); h.app.bind();
  h.app.setAudioContext({ sampleRate: 48000, destination: {}, resume: async () => {},
    createBufferSource() { const src = { connect: () => ({ connect() {} }), start() {}, stop() { this.stopped = true; }, disconnect() { this.disconnected = true; } }; sources.push(src); return src; },
    createGain() { const gain = { gain: { value: 0 }, disconnect() {} }; gains.push(gain); return gain; } });
  const pending = h.app.previewMusic(); await Promise.resolve();
  assert.equal(h.element('btnMusicPreview')['aria-pressed'], 'false');
  await h.app.previewMusic(); wait.resolve({ duration: 2 }); await pending;
  assert.equal(sources.length, 0);
  assert.equal(h.element('btnMusicPreview')['aria-pressed'], 'false');
  const beforeStart = h.syncs.length;
  await h.app.previewMusic(); assert.equal(sources.length, 1);
  assert.equal(h.element('btnMusicPreview')['aria-pressed'], 'true');
  assert.ok(h.syncs.length > beforeStart);
  h.element('musicVol').value = '0.2'; h.element('musicVol').listeners.input.forEach((fn) => fn());
  assert.equal(gains[0].gain.value, 0.2); assert.equal(sources[0].stopped, undefined);
  h.element('f_title').value = 'Mới'; h.app.markDirty();
  assert.equal(sources[0].stopped, true); assert.equal(sources[0].disconnected, true);
  assert.equal(h.element('btnMusicPreview')['aria-pressed'], 'false');
  assert.deepEqual(requests[0], [48000, 'studio']);
});

test('Ảnh OCR chỉ gửi sau chọn file/consent; kết quả chỉ điền tọa độ và không lưu ảnh', async () => {
  const requests = [];
  const h = harness({ parseCornerRows: () => ({ vn: [{ X: 1 }, { X: 2 }, { X: 3 }], gps: [] }),
    extractCornerRows: async (input) => { requests.push(input); return { rows: '1210022,957 605979,2481\n1210017,957 605979,2231\n1210018,086 605953,2231', meridian: 105.75, warnings: ['Đối chiếu ảnh'] }; } });
  prepareAi(h); h.element('aiVisionModel').value = 'vision-model';
  h.element('aiConsent').checked = false;
  await h.app.selectCornersImage({ type: 'image/png', name: 'synthetic-coordinates.png' });
  assert.equal(requests.length, 0); assert.match(h.element('ocrStatus').textContent, /đồng ý/);
  h.element('aiConsent').checked = true;
  await h.app.readCornersImage();
  assert.equal(requests.length, 1); assert.equal(requests[0].provider, 'motapis'); assert.equal(requests[0].model, 'vision-model');
  assert.match(h.element('inCorners').value, /1210022,957/); assert.equal(h.element('inLon0').value, '105.75');
  assert.deepEqual(plain(h.app.state.plot), []); assert.equal(h.app.state.center[0], 106);
  assert.doesNotMatch(JSON.stringify(h.app.snapshot()), /synthetic-coordinates|blob:test|text-secret/);
});

test('OCR đang chờ bị hủy khi mở dự án; checkbox tắt không tự gửi ảnh', async () => {
  const entered = deferred(), wait = deferred(); let calls = 0;
  const h = harness({ extractCornerRows: async () => { calls++; entered.resolve(); return wait.promise; } });
  prepareAi(h); h.element('aiVisionModel').value = 'vision-model';
  const selecting = h.app.selectCornersImage({ type: 'image/png' }); await entered.promise;
  h.app.restore({ v: 4, fields: { inCorners: 'Tọa độ B' } }, true);
  wait.resolve({ rows: 'Dữ liệu cũ', meridian: 105.75, warnings: [] }); await selecting;
  assert.equal(h.element('inCorners').value, 'Tọa độ B'); assert.equal(h.app.ocrTask, null);
  h.element('o_autoReadCorners').checked = false;
  await h.app.selectCornersImage({ type: 'image/png' });
  assert.equal(calls, 1); assert.equal(h.element('cornersImagePreview').hidden, false);
});

test('Viết lại một cảnh giữ nguyên lời và âm thanh các cảnh còn lại', async () => {
  const requests = [];
  const h = harness({ buildTimeline: twoScenes, generateAiSceneScript: async (input) => {
    requests.push(input); return [{ sceneKey: input.targetSceneKey, text: 'Mở đầu mới' }];
  } });
  prepareAi(h);
  const buffer = { duration: 4 };
  h.app.state.narration = [{ sceneKey: 'intro:0', text: 'Đầu cũ', buffer, duration: 4 }, { sceneKey: 'outro:0', text: 'Giữ cuối', buffer, duration: 4 }];
  await h.app.generateSceneNarration(true, 'intro:0');
  assert.equal(requests[0].targetSceneKey, 'intro:0');
  assert.equal(requests[0].scenes.length, 2);
  assert.equal(h.app.state.narration[0].text, 'Mở đầu mới');
  assert.equal(h.app.state.narration[0].buffer, undefined);
  assert.equal(h.app.state.narration[1].text, 'Giữ cuối');
  assert.equal(h.app.state.narration[1].buffer, buffer);
});

test('Tạo giọng bỏ qua cảnh đã có cùng giọng, tạo lại một cảnh và xác nhận lại sau mỗi lần', async () => {
  const requests = [];
  const h = harness({ buildTimeline: twoScenes, synthesizeSceneVoice: async (input) => {
    requests.push(input); return { blob: { arrayBuffer: async () => new ArrayBuffer(1) } };
  } });
  prepareAi(h); h.app.bind();
  h.app.setAudioContext({ decodeAudioData: async () => ({ duration: 3 }) });
  h.app.state.narration = [{ sceneKey: 'intro:0', text: 'Đầu' }, { sceneKey: 'outro:0', text: 'Cuối' }];
  await h.app.generateSceneVoices();
  assert.equal(requests.length, 2); assert.equal(h.element('aiVoiceConsent').checked, false);
  h.element('aiVoiceConsent').checked = true;
  await h.app.generateSceneVoices();
  assert.equal(requests.length, 2);
  const firstBuffer = h.app.state.narration[0].buffer;
  h.element('aiVoiceConsent').checked = true;
  await h.app.generateSceneVoices('outro:0');
  assert.equal(requests.length, 3); assert.equal(requests[2].text, 'Cuối');
  assert.equal(h.app.state.narration[0].buffer, firstBuffer);
  h.element('aiGender').value = 'male';
  h.element('aiGender').listeners.change.forEach((fn) => fn());
  assert.ok(h.app.state.narration.every((row) => !row.buffer));
  assert.equal(h.element('aiVoiceConsent').checked, false);
});

test('Nghe riêng cảnh không dựng/xuất và dừng được khi nhấn lại', async () => {
  const sources = [];
  const h = harness();
  h.app.state.narration = [{ sceneKey: 'intro:0', text: 'Đầu', buffer: { duration: 3 }, duration: 3 }];
  h.app.setAudioContext({ destination: {}, resume: async () => {}, createBufferSource() {
    const source = { connect() {}, start() { this.started = true; }, stop() { this.stopped = true; }, disconnect() {} };
    sources.push(source); return source;
  } });
  await h.app.previewSceneVoice('intro:0');
  assert.equal(sources.length, 1); assert.equal(sources[0].started, true);
  assert.equal(h.builds.length, 0); assert.equal(h.mixes.length, 0);
  await h.app.previewSceneVoice('intro:0');
  assert.equal(sources[0].stopped, true); assert.equal(sources.length, 1);
});

test('OCR gửi ảnh đã cắt tại máy, vùng lỗi và đổi vùng khi chờ không gửi ảnh', async () => {
  const pending = deferred(), entered = deferred(), requests = [], cropped = { type: 'image/png', name: 'cropped.png' };
  const h = harness({ cropCornerImage: async (input) => { entered.resolve(input); return pending.promise; },
    parseCornerRows: () => ({ vn: [{}, {}, {}] }), extractCornerRows: async (input) => {
      requests.push(input); return { rows: 'tọa độ', warnings: [], meridian: null };
    } });
  prepareAi(h); h.app.bind(); h.element('aiVisionModel').value = 'vision-model';
  h.element('o_autoReadCorners').checked = false;
  await h.app.selectCornersImage({ type: 'image/png', name: 'original.png' });
  h.element('ocrCropX').value = '20'; h.element('ocrCropWidth').value = '90';
  await h.app.readCornersImage();
  assert.match(h.element('ocrStatus').textContent, /Vùng ảnh/); assert.equal(requests.length, 0);
  h.element('ocrCropWidth').value = '60';
  const reading = h.app.readCornersImage();
  const input = await entered.promise;
  assert.deepEqual(plain(input.crop), { x: 20, y: 0, width: 60, height: 100 });
  h.element('ocrCropY').value = '10'; h.element('ocrCropY').listeners.input[0]();
  pending.resolve(cropped); await reading;
  assert.equal(requests.length, 0); assert.equal(input.signal.aborted, true);
  h.element('ocrCropY').value = '0';
  await h.app.readCornersImage();
  assert.equal(requests.length, 1); assert.equal(requests[0].file, cropped);
  assert.equal(h.app.state.plot.length, 0);
});

test('Dự án cũ dùng màu đỏ mặc định được đổi sang màu của phong cách; màu tự chọn giữ nguyên', () => {
  const { app, element } = harness();
  app.restore({ v: 4, fields: { o_theme: '#e11d48' } });
  assert.notEqual(element('o_theme').value, '#e11d48');
  app.restore({ v: 4, fields: { o_theme: '#123456' } });
  assert.equal(element('o_theme').value, '#123456');
  app.restore({ v: 5, fields: { o_theme: '#e11d48' } });
  assert.equal(element('o_theme').value, '#e11d48', 'Dự án mới chọn đỏ thì giữ đỏ');
});

test('v6: số phút sát thực tế mặc định; ai tự đặt tốc độ riêng thì giữ cách tính cũ; giữ tên tiện ích đã sửa', () => {
  const { app, element } = harness();
  app.restore({ v: 5, fields: { inSpeed: '30' } });
  assert.equal(element('o_timing').value, 'real');
  app.restore({ v: 5, fields: { inSpeed: '42' } });
  assert.equal(element('o_timing').value, 'speed'); assert.equal(element('inSpeed').value, '42');
  app.restore({ v: 6, fields: { o_timing: 'real', inSpeed: '42' }, pois: [{ ...point('a'), renamed: true }] });
  assert.equal(element('o_timing').value, 'real');
  assert.equal(plain(app.snapshot()).pois[0].renamed, true);
  assert.throws(() => app.restore({ v: 6, pois: [{ ...point('a'), renamed: 'có' }] }), /renamed/);
});
