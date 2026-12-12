const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');

const root = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const ui = fs.readFileSync(path.join(root, 'js', 'studio-ui.js'), 'utf8');
const stripModule = (source) => source.replace(/^import .*;\r?\n/gm, '').replace(/^export /gm, '');
function readMetadata(file, names) {
  const source = stripModule(fs.readFileSync(path.join(root, 'js', file), 'utf8'));
  return vm.runInNewContext(`${source}\n;({${names.join(',')}});`);
}
const { VIDEO_LOOKS, resolveVideoLook } = readMetadata('video-looks.js', ['VIDEO_LOOKS', 'resolveVideoLook']);
const { MUSIC_TRACKS } = readMetadata('sound.js', ['MUSIC_TRACKS']);
const { AI_MODEL_CATALOG } = readMetadata('ai-client.js', ['AI_MODEL_CATALOG']);

for (const id of [
  'inLink', 'inSearch', 'editorMap', 'selRadius', 'btnScan', 'poiList', 'step1', 'step2', 'step3', 'step4', 'step5', 'step6',
  'f_tag', 'f_price', 'o_aspect', 'o_preset', 'inScript', 'btnBuild', 'btnExport', 'stageMap', 'overlay', 'btnPlay', 'scrub',
  'o_style', 'btnGenScript', 'fileVoice', 'inCorners', 'btnReadCorners', 'btnCorners', 'selProvince', 'inLon0',
]) assert.match(html, new RegExp(`id="${id}"`), `Thiếu ID cũ: ${id}`);

for (const step of [1, 2, 3, 4]) {
  assert.match(html, new RegExp(`data-step="${step}"[^>]*aria-controls="studio-step-${step}"`));
}
assert.match(html, /id="wizardProgress"/);
assert.match(html, /id="previewBuild"/);
assert.match(html, /id="previewFullscreen"/);
assert.match(html, /id="previewEmpty"/);
assert.match(html, /id="studioSummary"/);
assert.match(ui, /export function initStudioUI\(/);
assert.match(ui, /export function syncStudioUI\(/);
assert.match(ui, /data-content-tab/);
assert.match(ui, /data-content-panel/);
assert.match(ui, /va:scan-complete/);
assert.match(ui, /va:project-opened/);
assert.match(ui, /requestFullscreen\(\)\.catch/);

function controlTag(id) {
  const tag = html.match(new RegExp(`<[^>]+\\bid="${id}"[^>]*>`))?.[0];
  assert.ok(tag, `Thiếu control: ${id}`);
  return tag;
}

function options(id) {
  const body = html.match(new RegExp(`<select[^>]+\\bid="${id}"[^>]*>([\\s\\S]*?)<\\/select>`))?.[1];
  assert.ok(body, `Thiếu danh sách lựa chọn: ${id}`);
  return [...body.matchAll(/<option value="([^"]*)"([^>]*)>/g)].map((match) => ({
    value: match[1], selected: /\bselected\b/.test(match[2]),
  }));
}

test('Phong cách video, bộ màu và nhạc có contract độc lập cho coordinator', () => {
  for (const [id, catalog, selected] of [['o_videoLook', VIDEO_LOOKS, 'signature'], ['musicTrack', MUSIC_TRACKS, 'studio']]) {
    assert.deepEqual(options(id), Object.keys(catalog).map((value) => ({ value, selected: value === selected })));
    for (const [value, item] of Object.entries(catalog)) assert.ok(html.includes(`<option value="${value}"${value === selected ? ' selected' : ''}>${item.label}</option>`));
  }
  assert.deepEqual(options('o_preset').map((item) => item.value), ['', 'gold', 'modern', 'neon']);
  for (const id of ['btnDemo', 'btnMusicPreview', 'btnSceneScript', 'btnAiScript', 'btnAiVoice', 'btnCancelAi']) {
    assert.match(controlTag(id), /<button\b/);
  }
  assert.match(controlTag('btnMusicPreview'), /aria-pressed="false"/);
  assert.match(controlTag('demoBadge'), /role="status"/);
  assert.match(controlTag('aiStatus'), /role="status"/);
  assert.match(html, /id="sceneScripts"[^>]*><\/div>/, 'Coordinator sở hữu nội dung từng cảnh');
  assert.match(ui, /import \{ drawVideoLookPreview \} from '\.\/overlay\.js'/);
  assert.match(ui, /import \{ resolveVideoLook, VIDEO_LOOKS \} from '\.\/video-looks\.js'/);
  assert.match(ui, /import \{ MUSIC_TRACKS \} from '\.\/sound\.js'/);
  assert.match(ui, /import \{ AI_MODEL_CATALOG \} from '\.\/ai-client\.js'/);
  assert.match(ui, /export function syncAiModelChoices\(/);
});

test('Nguồn AI viết và giọng tách riêng; khoá và đồng ý không tự điền sẵn', () => {
  assert.deepEqual(options('aiTextProvider').map((item) => item.value), ['motapis', 'kie']);
  assert.deepEqual(options('aiVoiceProvider').map((item) => item.value), ['kie', 'motapis']);
  for (const id of ['aiKey', 'aiVoiceKey']) {
    const tag = controlTag(id);
    assert.match(tag, /type="password"/);
    assert.match(tag, /autocomplete="off"/);
    assert.doesNotMatch(tag, /\b(?:value|name)=/);
  }
  for (const id of ['aiConsent', 'aiVoiceConsent']) {
    assert.match(controlTag(id), /type="checkbox"/);
    assert.match(controlTag(id), /autocomplete="off"/);
    assert.doesNotMatch(controlTag(id), /\bchecked\b/);
  }
  for (const [id, source, kind] of [['aiTextModel', 'motapis', 'text'], ['aiVoiceModel', 'kie', 'voice'], ['aiVisionModel', 'motapis', 'vision']]) {
    assert.match(controlTag(id), /^<select\b/);
    const ids = Array.from(AI_MODEL_CATALOG[source][kind], ({ id }) => id);
    assert.deepEqual(options(id).map((item) => item.value), ids.length ? ids : ['']);
  }
  assert.deepEqual(options('aiGender').map((item) => item.value), ['female', 'male']);
  assert.deepEqual(options('aiSpeed').filter((item) => item.selected).map((item) => item.value), ['1']);
  const speedOptions = html.match(/<select[^>]+id="aiSpeed"[^>]*>([\s\S]*?)<\/select>/)[1];
  for (const speed of ['0.85', '1.15']) assert.ok(speedOptions.includes(`<option value="${speed}" disabled>`));
  assert.match(controlTag('aiSpeed'), /aria-describedby="aiSpeedHint"/);
  assert.match(html, /Chọn 1×: nguồn giọng hiện chưa hỗ trợ đổi tốc độ/);
  assert.match(html, /Tạo giọng \(dịch vụ có phí\)/);
  assert.match(html, /Nhà cung cấp AI có hạn mức và phí riêng/);
  assert.doesNotMatch(ui, /localStorage|sessionStorage|fetch\(|aiKey|aiVoiceKey/, 'UI không đọc, lưu hoặc gửi khoá');
});

test('OCR chỉ nhận ảnh cho phép, mặc định tự đọc nhưng giữ kiểm tra thủ công và nút áp dụng', () => {
  assert.match(controlTag('fileCornersImage'), /accept="image\/png,image\/jpeg,image\/webp"/);
  assert.match(controlTag('o_autoReadCorners'), /\bchecked\b/);
  assert.match(controlTag('ocrStatus'), /role="status"/);
  assert.match(controlTag('cornersImagePreview'), /\bhidden\b/);
  for (const id of ['btnReadImage', 'btnCancelOcr']) assert.match(controlTag(id), /type="button"/);
  assert.match(controlTag('inCorners'), /^<textarea\b/);
  assert.match(controlTag('btnCorners'), /\bdisabled\b/);
  assert.match(html, /Chỉ ảnh bạn mới chọn được tự gửi/);
  assert.match(html, /Kết quả đọc ảnh chỉ điền vào bảng bên dưới/);
});

function wizardHarness(overrides = {}) {
  const element = (extra = {}) => ({
    children: [], style: { setProperty(name, value) { this[name] = value; } },
    hidden: false, open: false, dataset: {}, listeners: {},
    value: '', disabled: false, focusCount: 0,
    attributes: {}, classList: { toggle() {} },
    setAttribute(name, value) { this.attributes[name] = value; }, focus() { this.focusCount++; }, closest() { return null; },
    setCustomValidity(message) { this.validationMessage = message; },
    appendChild(child) { this.children.push(child); return child; },
    append(...children) { this.children.push(...children); },
    replaceChildren(...children) { this.children = children; this.value = children[0]?.value || ''; },
    insertBefore(child) { this.children.unshift(child); },
    addEventListener(type, fn) { this.listeners[type] = fn; },
    dispatchEvent(event) { this.listeners[event.type]?.(event); return true; },
    querySelectorAll(selector) {
      return this.children.flatMap((child) => [
        ...(selector === '[data-video-look]' && child.dataset.videoLook ? [child] : []), ...child.querySelectorAll(selector),
      ]);
    }, ...extra,
  });
  const nested = element({ id: 'vnBox', matches: (selector) => selector === 'details' });
  const step = element({
    matches: (selector) => selector === 'details' || selector === 'details.step',
    closest() { return null; },
  });
  const panel = element({
    querySelectorAll(selector) { return [step, nested].filter((item) => item.matches(selector)); },
  });
  let scrolls = 0, fits = 0;
  const editor = element({ scrollIntoView() { scrolls++; } });
  const edit = element({ dataset: { edit: 'plot' } });
  const settings = element();
  const styleBody = element();
  const elements = new Map([
    ['editorMap', editor], ['studioSummary', element()], ['previewEmpty', element()],
    ['demoBadge', element()], ['btnDemo', element()], ['aiTools', element({ scrollIntoView() {} })],
    ['aiTextProvider', element()], ['wizardNext', element()], ['wizardPrev', element()],
    ['previewBuild', element()], ['btnBuild', element()], ['btnExport', element()],
    ['o_videoLook', element({ value: 'signature' })], ['btnMusicPreview', element()],
    ['step4', element({ querySelector: () => styleBody })],
    ['musicTrack', element({ value: 'studio' })], ['musicTrackHint', element()], ['videoLookHint', element()],
    ['aiVoiceProvider', element({ value: 'kie' })],
    ['aiTextModel', element({ value: 'claude-opus-4-8' })], ['aiVisionModel', element()],
    ['aiVoiceModel', element({ value: 'elevenlabs/text-to-speech-v4' })],
    ['ocrCropX', element({ value: '0' })], ['ocrCropY', element({ value: '0' })],
    ['ocrCropWidth', element({ value: '100' })], ['ocrCropHeight', element({ value: '100' })],
    ['ocrCropOverlay', element()], ['ocrCropHint', element()],
  ]);
  elements.get('aiTextProvider').value = 'motapis';
  const videoLooks = ['signature', 'aurora', 'editorial', 'minimal', 'garden', 'pulse', 'blueprint'].map((videoLook) => element({ dataset: { videoLook } }));
  const draws = [];
  const context = vm.createContext({
    VIDEO_LOOKS, MUSIC_TRACKS, AI_MODEL_CATALOG, resolveVideoLook, Event,
    drawVideoLookPreview: (ctx, width, height, look) => draws.push({ ctx, width, height, look }),
    ...overrides,
    document: {
      readyState: 'loading', addEventListener() {},
      createElement: (tag) => element(tag === 'canvas' ? { getContext: () => ({}) } : {}),
      getElementById: (id) => elements.get(id),
      querySelectorAll: (selector) => selector === '[data-edit]' ? [edit] : selector === '[data-ai-settings]' ? [settings]
        : selector === '[data-video-look]' ? (styleBody.querySelectorAll(selector).length ? styleBody.querySelectorAll(selector) : videoLooks) : [],
      querySelector() { return null; },
    },
    requestAnimationFrame: (fn) => fn(),
  });
  vm.runInContext(stripModule(ui) + `
    ready = true;
    globalThis.wizard = {
      updateStep, bindPreviewActions, bindNavigation, initStudioUI, syncStudioUI,
      addQuickChoices, bindCatalogChoices, syncAiModelChoices, bindOcrCropPreview, syncOcrCropPreview,
      setPanel(panel) { panels = new Map([[1, panel], [3, { hidden: false, classList: { toggle() {} }, querySelectorAll() { return []; } }]]); },
      setApi(value) { api = value; },
      get currentStep() { return currentStep; },
    };
  `, context);
  context.wizard.setPanel(panel);
  context.wizard.setApi({ setEditMode(mode) { assert.equal(mode, 'plot'); }, fitEditor() { fits++; } });
  return { wizard: context.wizard, elements, videoLooks, nested, step, edit, settings, styleBody, draws,
    get scrolls() { return scrolls; }, get fits() { return fits; } };
}

test('Đổi bước giữ trạng thái mở/đóng mục VN-2000 của người dùng', () => {
  const h = wizardHarness();
  h.wizard.updateStep(1);
  assert.equal(h.step.open, true);
  assert.equal(h.nested.open, false);
  h.nested.open = true;
  h.wizard.updateStep(3);
  h.wizard.updateStep(1);
  assert.equal(h.nested.open, true);
});

test('Chỉnh nhanh mở bản đồ ở bước Vị trí, cập nhật kích thước và đưa vào tầm nhìn', () => {
  const h = wizardHarness();
  h.wizard.updateStep(3);
  h.wizard.bindPreviewActions();
  h.edit.listeners.click();
  assert.equal(h.wizard.currentStep, 1);
  assert.ok(h.fits > 0);
  assert.equal(h.scrolls, 1);
});

test('Demo theo callback, không gán thời lượng mẫu cho dự án và trả lại trạng thái khi kết thúc', () => {
  const h = wizardHarness();
  let demoActive = true, timeline = { duration: 65 };
  const project = Object.freeze({ center: null, plot: [], selected: [] });
  h.wizard.initStudioUI({ getState: () => project, getTimeline: () => timeline, isDemoActive: () => demoActive });
  assert.equal(h.elements.get('demoBadge').dataset.demoActive, 'true');
  assert.match(h.elements.get('demoBadge').textContent, /Đang xem demo/);
  assert.match(h.elements.get('btnDemo').textContent, /Xem lại demo/);
  assert.equal(h.elements.get('previewEmpty').hidden, true);
  assert.match(h.elements.get('studioSummary').textContent, /Dự án của bạn · Chưa có vị trí/);
  assert.doesNotMatch(h.elements.get('studioSummary').textContent, /Video/);
  demoActive = false;
  h.wizard.syncStudioUI();
  assert.match(h.elements.get('studioSummary').textContent, /Video 1:05/);
  assert.equal(h.elements.get('demoBadge').dataset.demoActive, 'false');
  timeline = null;
  h.wizard.syncStudioUI();
  assert.equal(h.elements.get('previewEmpty').hidden, false);
  assert.equal(project.center, null);
});

test('Callback demo tuỳ chọn và init nhiều lần giữ callback dựng/xuất đã cung cấp', () => {
  const h = wizardHarness();
  let builds = 0, exports = 0;
  h.wizard.initStudioUI({ getState: () => ({ center: [106, 10] }), buildPreview: () => { builds++; }, exportVideo: () => { exports++; } });
  h.wizard.initStudioUI({ isDemoActive: () => true });
  h.wizard.bindPreviewActions();
  h.wizard.bindNavigation();
  h.elements.get('previewBuild').listeners.click();
  h.wizard.updateStep(4);
  h.elements.get('wizardNext').listeners.click();
  assert.equal(builds, 1);
  assert.equal(exports, 1);
  assert.equal(h.elements.get('demoBadge').dataset.demoActive, 'true');
});

test('Từ OCR mở đúng mục AI mà không kích hoạt gửi dữ liệu hay tạo nội dung', () => {
  const h = wizardHarness();
  h.wizard.bindPreviewActions();
  h.settings.listeners.click();
  assert.equal(h.wizard.currentStep, 3);
  assert.equal(h.elements.get('aiTools').open, true);
  assert.equal(h.nested.open, false);
});

test('OCR dùng cửa sổ quản trị khi app đã cấp callback và không đổi bước', () => {
  const h = wizardHarness();
  let opened = 0;
  h.wizard.setApi({ openApiSettings: () => { opened++; } });
  h.wizard.bindPreviewActions();
  h.settings.listeners.click({ currentTarget: h.settings });
  assert.equal(opened, 1);
  assert.equal(h.wizard.currentStep, 1);
  assert.equal(h.elements.get('aiTools').open, false);
});

test('Nút chọn nhanh phong cách phản ánh select, trạng thái nhạc phản ánh coordinator', () => {
  const h = wizardHarness();
  let playing = false;
  h.wizard.initStudioUI({ isMusicPreviewing: () => playing });
  assert.deepEqual(h.videoLooks.filter((button) => button.attributes['aria-pressed'] === 'true').map((button) => button.dataset.videoLook), ['signature']);
  h.elements.get('o_videoLook').value = 'garden';
  playing = true;
  h.wizard.syncStudioUI();
  assert.deepEqual(h.videoLooks.filter((button) => button.attributes['aria-pressed'] === 'true').map((button) => button.dataset.videoLook), ['garden']);
  assert.equal(h.elements.get('btnMusicPreview').attributes['aria-pressed'], 'true');
  playing = false;
  h.wizard.syncStudioUI();
  assert.equal(h.elements.get('btnMusicPreview').attributes['aria-pressed'], 'false');
});

test('Bảy thẻ vẽ mẫu bằng helper thật của video, dùng tên và mô tả từ metadata', () => {
  const h = wizardHarness();
  h.wizard.addQuickChoices();
  h.wizard.bindCatalogChoices();
  const buttons = h.styleBody.querySelectorAll('[data-video-look]');
  assert.deepEqual(buttons.map((button) => button.dataset.videoLook), Object.keys(VIDEO_LOOKS));
  assert.equal(h.draws.length, Object.keys(VIDEO_LOOKS).length);
  for (const [index, button] of buttons.entries()) {
    const metadata = VIDEO_LOOKS[button.dataset.videoLook];
    const [canvas, title, caption] = button.children;
    assert.equal(canvas.attributes['aria-hidden'], 'true');
    assert.equal(title.textContent, metadata.label);
    assert.equal(caption.textContent, metadata.description);
    assert.deepEqual(h.draws[index].look, resolveVideoLook(button.dataset.videoLook));
    assert.equal(h.draws[index].width, canvas.width);
    assert.equal(h.draws[index].height, canvas.height);
  }
  const select = h.elements.get('o_videoLook');
  let inputs = 0, changes = 0;
  select.listeners.input = () => { inputs++; };
  select.listeners.change = () => { changes++; };
  buttons[4].listeners.click();
  assert.equal(select.value, 'garden');
  assert.equal(buttons[4].attributes['aria-pressed'], 'true');
  const key = (button, value) => {
    let prevented = false;
    button.listeners.keydown({ key: value, preventDefault() { prevented = true; } });
    assert.ok(prevented);
  };
  key(buttons[4], 'ArrowRight');
  assert.equal(select.value, 'pulse');
  assert.equal(buttons[5].focusCount, 1);
  key(buttons[5], 'End');
  assert.equal(select.value, 'blueprint');
  key(buttons[6], 'ArrowDown');
  assert.equal(select.value, 'signature');
  key(buttons[0], 'ArrowLeft');
  assert.equal(select.value, 'blueprint');
  key(buttons[6], 'Home');
  assert.equal(select.value, 'signature');
  assert.equal(inputs, 6);
  assert.equal(changes, 6);
  assert.deepEqual(buttons.filter((button) => button.attributes['aria-pressed'] === 'true').map((button) => button.dataset.videoLook), ['signature']);
});

test('Danh sách nhạc dùng toàn bộ catalog, giữ bài đang chọn và đồng bộ mô tả', () => {
  const h = wizardHarness();
  const music = h.elements.get('musicTrack');
  music.value = 'upbeat';
  h.wizard.bindCatalogChoices();
  assert.equal(music.value, 'upbeat');
  assert.deepEqual(music.children.map((option) => [option.value, option.textContent]),
    Object.entries(MUSIC_TRACKS).map(([id, item]) => [id, item.label]));
  music.listeners.change();
  assert.equal(h.elements.get('musicTrackHint').textContent, MUSIC_TRACKS.upbeat.description);
  const look = h.elements.get('o_videoLook');
  look.value = 'aurora';
  look.listeners.input();
  assert.equal(h.elements.get('videoLookHint').textContent, VIDEO_LOOKS.aurora.description);
});

test('Model cập nhật theo nguồn, giữ model còn hợp lệ và vô hiệu hoá tác vụ chưa xác minh', () => {
  const kieText = AI_MODEL_CATALOG.kie.text[0];
  const catalog = { ...AI_MODEL_CATALOG, motapis: { ...AI_MODEL_CATALOG.motapis, text: [...AI_MODEL_CATALOG.motapis.text, kieText] } };
  const h = wizardHarness({ AI_MODEL_CATALOG: catalog });
  const text = h.elements.get('aiTextModel'), vision = h.elements.get('aiVisionModel'), voice = h.elements.get('aiVoiceModel');
  text.value = kieText.id;
  h.wizard.bindCatalogChoices();
  assert.equal(text.value, kieText.id, 'Không đặt lại lựa chọn hợp lệ về option đầu');
  assert.equal(vision.value, '');
  assert.equal(vision.disabled, true);
  assert.match(vision.children[0].textContent, /Chọn nguồn Kie/);
  h.elements.get('aiTextProvider').value = 'kie';
  h.elements.get('aiTextProvider').listeners.change();
  assert.equal(text.value, kieText.id);
  assert.equal(vision.value, AI_MODEL_CATALOG.kie.vision[0].id);
  assert.equal(vision.disabled, false);
  assert.deepEqual(vision.children.map((option) => option.value), Array.from(AI_MODEL_CATALOG.kie.vision, ({ id }) => id));
  h.elements.get('aiVoiceProvider').value = 'motapis';
  h.elements.get('aiVoiceProvider').listeners.change();
  assert.equal(voice.value, '');
  assert.equal(voice.disabled, true);
  assert.match(voice.children[0].textContent, /Chưa có model giọng/);
  h.elements.get('aiVoiceProvider').value = 'kie';
  h.wizard.syncAiModelChoices();
  assert.equal(voice.value, AI_MODEL_CATALOG.kie.voice[0].id);
  assert.equal(voice.disabled, false);
  text.value = 'model-khong-hop-le';
  h.wizard.syncAiModelChoices();
  assert.equal(text.value, kieText.id);
  h.elements.get('aiTextProvider').value = 'motapis';
  h.wizard.syncAiModelChoices();
  assert.equal(vision.value, '');
  assert.equal(vision.disabled, true);
});

test('Crop OCR dùng bốn input phần trăm, preview chỉ quan sát và không đọc ảnh hay gửi AI', () => {
  const h = wizardHarness();
  h.wizard.bindOcrCropPreview();
  const overlay = h.elements.get('ocrCropOverlay');
  assert.match(controlTag('ocrCropOverlay'), /aria-hidden="true"/);
  for (const [name, value] of [['X', 0], ['Y', 0], ['Width', 100], ['Height', 100]]) {
    const tag = controlTag(`ocrCrop${name}`);
    assert.match(tag, /type="number"/);
    assert.match(tag, new RegExp(`value="${value}"`));
    assert.match(tag, /max="100"/);
  }
  for (const [name, value] of [['x', '0%'], ['y', '0%'], ['width', '100%'], ['height', '100%']]) {
    assert.equal(overlay.style[`--ocr-crop-${name}`], value);
  }
  for (const [name, value] of [['X', '12.5'], ['Y', '10'], ['Width', '70.5'], ['Height', '50.5']]) {
    h.elements.get(`ocrCrop${name}`).value = value;
    h.elements.get(`ocrCrop${name}`).listeners.input();
  }
  assert.equal(overlay.hidden, false);
  assert.equal(overlay.style['--ocr-crop-x'], '12.5%');
  assert.equal(overlay.style['--ocr-crop-y'], '10%');
  assert.equal(overlay.style['--ocr-crop-width'], '70.5%');
  assert.equal(overlay.style['--ocr-crop-height'], '50.5%');
  assert.equal(h.elements.get('ocrCropWidth').validationMessage, '');
  assert.doesNotMatch(ui, /btnReadImage|extractCornerRows|requestStructuredText|synthesizeSceneVoice/);
});

test('Crop vượt biên hoặc thiếu số được báo rõ, không hiện preview sai vùng gửi', () => {
  const h = wizardHarness();
  h.wizard.bindOcrCropPreview();
  const overlay = h.elements.get('ocrCropOverlay');
  const width = h.elements.get('ocrCropWidth');
  h.elements.get('ocrCropX').value = '40';
  h.elements.get('ocrCropX').listeners.input();
  assert.equal(overlay.hidden, true);
  assert.equal(width.attributes['aria-invalid'], 'true');
  assert.match(width.validationMessage, /Vùng chọn/);
  assert.match(h.elements.get('ocrCropHint').textContent, /vượt khỏi ảnh/);
  width.value = '60';
  width.listeners.change();
  assert.equal(overlay.hidden, false, 'Chấp nhận vùng vừa chạm biên phải');
  width.value = '';
  width.listeners.input();
  assert.equal(overlay.hidden, true);
  width.value = '0';
  width.listeners.input();
  assert.equal(overlay.hidden, true);
  width.value = '60';
  width.listeners.input();
  assert.equal(overlay.hidden, false);
  assert.equal(width.attributes['aria-invalid'], 'false');
  assert.equal(width.validationMessage, '');
});
