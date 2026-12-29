/* Lớp giao diện wizard, tách khỏi trạng thái và lõi dựng video. */
import { drawVideoLookPreview } from './overlay.js';
import { resolveVideoLook, VIDEO_LOOKS } from './video-looks.js';
import { MUSIC_TRACKS } from './sound.js';
import { AI_MODEL_CATALOG } from './ai-client.js';

const $ = (id) => document.getElementById(id);

let api = {};
let ready = false;
let currentStep = 1;
let currentContentTab = 'info';
let panels = new Map();

const stepTitles = {
  1: 'Bước 1 · Vị trí & ranh đất',
  2: 'Bước 2 · Tiện ích xung quanh',
  3: 'Bước 3 · Nội dung video',
  4: 'Bước 4 · Xem trước & xuất',
};

function notify(message, error = false) {
  if (typeof api.toast === 'function') return api.toast(message, error);
  const box = $('toast');
  if (!box) return;
  box.textContent = message;
  box.className = `toast show${error ? ' err' : ''}`;
  clearTimeout(notify.timer);
  notify.timer = setTimeout(() => { box.className = 'toast'; }, 3800);
}

// Phím mũi tên, Home, End di chuyển trong một nhóm nút (tab, thẻ phong cách)
function roveKeys(button, group, choose, { vertical = false } = {}) {
  button.addEventListener('keydown', (event) => {
    const step = { ArrowRight: 1, ArrowLeft: -1, ...(vertical ? { ArrowDown: 1, ArrowUp: -1 } : {}) }[event.key];
    if (!step && event.key !== 'Home' && event.key !== 'End') return;
    event.preventDefault();
    const buttons = [...group()];
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1 : (buttons.indexOf(button) + step + buttons.length) % buttons.length;
    buttons[next].focus();
    choose(buttons[next]);
  });
}

function makePanel(step) {
  const panel = document.createElement('div');
  panel.className = 'wizard-panel';
  panel.id = `studio-step-${step}`;
  panel.dataset.stepPanel = String(step);
  panel.setAttribute('role', 'tabpanel');
  panel.setAttribute('aria-labelledby', `studio-tab-${step}`);
  panel.hidden = step !== currentStep;
  return panel;
}

function moveStepDetails() {
  const root = $('panel');
  if (!root || root.dataset.studioUiReady) return;
  root.dataset.studioUiReady = 'true';
  const step1 = $('step1');
  const step2 = $('step2');
  const step3 = $('step3');
  const step4 = $('step4');
  const step5 = $('step5');
  const step6 = $('step6');
  if (!step1 || !step2 || !step3 || !step4 || !step5 || !step6) return;

  panels = new Map([[1, makePanel(1)], [2, makePanel(2)], [3, makePanel(3)], [4, makePanel(4)]]);
  const tabBar = document.createElement('div');
  tabBar.className = 'content-tabs';
  tabBar.setAttribute('role', 'tablist');
  tabBar.setAttribute('aria-label', 'Nội dung video');
  for (const [id, label] of [['info', 'Thông tin'], ['style', 'Phong cách'], ['audio', 'Âm thanh']]) {
    const tab = document.createElement('button');
    tab.type = 'button';
    tab.className = `content-tab${id === currentContentTab ? ' is-active' : ''}`;
    tab.dataset.contentTab = id;
    tab.id = `content-tab-${id}`;
    tab.setAttribute('role', 'tab');
    tab.setAttribute('aria-controls', `content-panel-${id}`);
    tab.setAttribute('aria-selected', String(id === currentContentTab));
    tab.tabIndex = id === currentContentTab ? 0 : -1;
    tab.textContent = label;
    tabBar.appendChild(tab);
  }

  const content = panels.get(3);
  const contentPanels = new Map();
  for (const [id, detail] of [['info', step3], ['style', step4], ['audio', step5]]) {
    const holder = document.createElement('div');
    holder.className = `content-panel${id === currentContentTab ? ' is-active' : ''}`;
    holder.id = `content-panel-${id}`;
    holder.dataset.contentPanel = id;
    holder.setAttribute('role', 'tabpanel');
    holder.setAttribute('aria-labelledby', `content-tab-${id}`);
    holder.hidden = id !== currentContentTab;
    holder.appendChild(detail);
    contentPanels.set(id, holder);
  }
  content.append(tabBar, ...contentPanels.values());

  panels.get(1).appendChild(step1);
  panels.get(2).appendChild(step2);
  panels.get(4).appendChild(step6);
  for (const panel of panels.values()) root.appendChild(panel);

  const action = document.createElement('div');
  action.className = 'wizard-actions';
  action.setAttribute('role', 'group');
  action.setAttribute('aria-label', 'Điều hướng bước');
  action.innerHTML = '<button type="button" id="wizardPrev">Quay lại</button><span class="sr-only" id="wizardStepTitle"></span><button class="primary" type="button" id="wizardNext">Tiếp theo</button>';
  root.appendChild(action);

  const scan = $('btnScan');
  const radiusLabel = $('selRadius')?.closest('label');
  if (scan) {
    const scanAction = document.createElement('div');
    scanAction.className = 'step-action';
    if (radiusLabel) scanAction.appendChild(radiusLabel);
    scanAction.appendChild(scan);
    action.insertBefore(scanAction, $('wizardNext')); // nút chính của bước 1 luôn nằm ở chân bảng
  }
  addQuickChoices();
  bindCatalogChoices();
  bindOcrCropPreview();
  bindNavigation();
  bindContentTabs();
  bindPreviewActions();
  updateStep(currentStep, false);
  ready = true;
}

function addQuickChoices() {
  const styleBody = $('step4')?.querySelector('.body');
  if (!styleBody) return;
  const look = document.createElement('div');
  look.className = 'quick-choice';
  look.innerHTML = '<span class="quick-label">Bộ màu nhanh</span><button type="button" data-look="gold"><span class="swatch" style="--a:#17130a;--b:#d4af37"></span>Đen vàng</button><button type="button" data-look="modern"><span class="swatch" style="--a:#ffffff;--b:#2563eb"></span>Xanh dương</button><button type="button" data-look="neon"><span class="swatch" style="--a:#0f172a;--b:#22d3ee"></span>Neon</button>';
  styleBody.insertBefore(look, styleBody.firstChild);
  const aspect = document.createElement('div');
  aspect.className = 'quick-choice';
  aspect.innerHTML = '<span class="quick-label">Khung hình</span><button type="button" data-aspect="9:16"><span class="aspect-shape" style="--w:11px;--h:18px"></span>9:16</button><button type="button" data-aspect="16:9"><span class="aspect-shape" style="--w:20px;--h:12px"></span>16:9</button><button type="button" data-aspect="1:1"><span class="aspect-shape" style="--w:15px;--h:15px"></span>1:1</button>';
  styleBody.insertBefore(aspect, styleBody.firstChild);
  const videoLook = document.createElement('div');
  videoLook.className = 'quick-choice video-look-choices';
  videoLook.setAttribute('role', 'group');
  videoLook.setAttribute('aria-label', 'Xem mẫu và chọn phong cách chữ, đồ hoạ');
  const heading = document.createElement('span');
  heading.className = 'quick-label';
  heading.textContent = 'Chữ & đồ hoạ trong video';
  videoLook.appendChild(heading);
  for (const [id, { label, description }] of Object.entries(VIDEO_LOOKS)) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'video-look-card';
    button.dataset.videoLook = id;
    button.setAttribute('aria-pressed', 'false');
    const canvas = document.createElement('canvas');
    canvas.width = 560;
    canvas.height = 340;
    canvas.setAttribute('aria-hidden', 'true');
    const title = document.createElement('span');
    title.className = 'video-look-title';
    title.textContent = label;
    const caption = document.createElement('span');
    caption.className = 'video-look-description';
    caption.textContent = description;
    button.append(canvas, title, caption);
    videoLook.appendChild(button);
    const ctx = canvas.getContext('2d');
    const paint = () => drawVideoLookPreview(ctx, canvas.width, canvas.height, resolveVideoLook(id));
    if (ctx) { paint(); document.fonts?.ready?.then(paint); } // vẽ lại khi phông của mẫu tải xong
    else notify('Không thể vẽ mẫu phong cách. Hãy dùng danh sách phong cách bên dưới.', true);
    button.addEventListener('click', () => chooseValue('o_videoLook', id));
    roveKeys(button, () => videoLook.querySelectorAll('[data-video-look]'), (next) => chooseValue('o_videoLook', next.dataset.videoLook), { vertical: true });
  }
  styleBody.insertBefore(videoLook, styleBody.firstChild);
  for (const button of look.querySelectorAll('[data-look]')) button.addEventListener('click', () => chooseValue('o_preset', button.dataset.look));
  for (const button of aspect.querySelectorAll('[data-aspect]')) button.addEventListener('click', () => chooseValue('o_aspect', button.dataset.aspect));
}

function fillChoices(control, choices, emptyLabel) {
  if (!control) return;
  const value = control.value;
  const options = choices.length ? choices : [{ id: '', label: emptyLabel }];
  control.replaceChildren(...options.map(({ id, label }) => {
    const option = document.createElement('option');
    option.value = id;
    option.textContent = label;
    return option;
  }));
  control.value = choices.some((choice) => choice.id === value) ? value : options[0].id;
  control.disabled = !choices.length;
}

export function syncAiModelChoices() {
  const textSource = AI_MODEL_CATALOG[$('aiTextProvider')?.value];
  const voiceSource = AI_MODEL_CATALOG[$('aiVoiceProvider')?.value];
  fillChoices($('aiTextModel'), textSource?.text || [], 'Chưa có model viết đã xác minh');
  fillChoices($('aiVisionModel'), textSource?.vision || [], 'Chọn nguồn Kie để đọc ảnh');
  fillChoices($('aiVoiceModel'), voiceSource?.voice || [], 'Chưa có model giọng đã xác minh');
}

function bindCatalogChoices() {
  fillChoices($('o_videoLook'), Object.entries(VIDEO_LOOKS).map(([id, item]) => ({ id, label: item.label })));
  fillChoices($('musicTrack'), Object.entries(MUSIC_TRACKS).map(([id, item]) => ({ id, label: item.label })));
  syncAiModelChoices();
  for (const id of ['aiTextProvider', 'aiVoiceProvider']) $(id)?.addEventListener('change', syncAiModelChoices);
  for (const id of ['o_videoLook', 'musicTrack']) {
    $(id)?.addEventListener('input', syncStudioUI);
    $(id)?.addEventListener('change', syncStudioUI);
  }
}

function bindOcrCropPreview() {
  for (const id of ['ocrCropX', 'ocrCropY', 'ocrCropWidth', 'ocrCropHeight']) {
    $(id)?.addEventListener('input', syncOcrCropPreview);
    $(id)?.addEventListener('change', syncOcrCropPreview);
  }
  syncOcrCropPreview();
}

function syncOcrCropPreview() {
  const controls = ['ocrCropX', 'ocrCropY', 'ocrCropWidth', 'ocrCropHeight'].map($);
  if (controls.some((control) => !control)) return;
  const values = controls.map((control) => control.value.trim() === '' ? NaN : Number(control.value));
  const [x, y, width, height] = values;
  const invalid = values.map((value, index) => !Number.isFinite(value) || value > 100 || (index < 2 ? value < 0 : value <= 0));
  if (x + width > 100 + 1e-7) invalid[2] = true;
  if (y + height > 100 + 1e-7) invalid[3] = true;
  const valid = !invalid.some(Boolean);
  controls.forEach((control, index) => {
    control.setCustomValidity(invalid[index] ? 'Vùng chọn phải nằm trong ảnh; chiều rộng và cao phải lớn hơn 0%.' : '');
    control.setAttribute('aria-invalid', String(invalid[index]));
  });
  const overlay = $('ocrCropOverlay');
  if (overlay) {
    overlay.hidden = !valid;
    if (valid) {
      for (const [index, name] of ['x', 'y', 'width', 'height'].entries()) overlay.style.setProperty(`--ocr-crop-${name}`, `${values[index]}%`);
    }
  }
  const hint = $('ocrCropHint');
  if (hint) hint.textContent = valid
    ? 'Khung sáng là vùng sẽ cắt tại máy trước khi gửi AI. Đặt trái/trên = 0%, rộng/cao = 100% để dùng cả ảnh.'
    : 'Vùng chọn vượt khỏi ảnh hoặc thiếu số hợp lệ. Hãy sửa trước khi bấm đọc ảnh.';
}

function chooseValue(id, value) {
  const control = $(id);
  if (!control) return;
  control.value = value;
  control.dispatchEvent(new Event('input', { bubbles: true }));
  control.dispatchEvent(new Event('change', { bubbles: true }));
  syncStudioUI();
}

function bindNavigation() {
  for (const tab of document.querySelectorAll('.wizard-tab')) {
    tab.id = `studio-tab-${tab.dataset.step}`;
    tab.addEventListener('click', () => updateStep(Number(tab.dataset.step)));
    roveKeys(tab, () => document.querySelectorAll('.wizard-tab'), (next) => updateStep(Number(next.dataset.step)));
  }
  $('wizardPrev')?.addEventListener('click', () => updateStep(currentStep - 1));
  $('wizardNext')?.addEventListener('click', () => {
    if (currentStep === 4) return typeof api.exportVideo === 'function' ? api.exportVideo() : $('btnExport')?.click();
    if (!canAdvance()) return;
    updateStep(currentStep + 1);
  });
  document.addEventListener('keydown', (event) => {
    if (event.altKey && event.key === 'ArrowLeft') updateStep(currentStep - 1);
    if (event.altKey && event.key === 'ArrowRight') updateStep(currentStep + 1);
  });
  document.addEventListener('va:scan-complete', () => updateStep(2));
  document.addEventListener('va:project-opened', () => updateStep(1));
}

function canAdvance() {
  if (currentStep !== 1) return true;
  const state = typeof api.getState === 'function' ? api.getState() : null;
  if (state?.center) return true;
  const link = $('inLink');
  notify('Hãy xác định vị trí trước khi sang bước tiếp theo.', true);
  link?.focus();
  return false;
}

function bindContentTabs() {
  for (const tab of document.querySelectorAll('[data-content-tab]')) {
    tab.addEventListener('click', () => updateContentTab(tab.dataset.contentTab));
    roveKeys(tab, () => document.querySelectorAll('[data-content-tab]'), (next) => updateContentTab(next.dataset.contentTab));
  }
}

function updateContentTab(id) {
  if (!['info', 'style', 'audio'].includes(id)) return;
  currentContentTab = id;
  for (const tab of document.querySelectorAll('[data-content-tab]')) {
    const active = tab.dataset.contentTab === id;
    tab.classList.toggle('is-active', active);
    tab.setAttribute('aria-selected', String(active));
    tab.tabIndex = active ? 0 : -1;
  }
  for (const panel of document.querySelectorAll('[data-content-panel]')) {
    const active = panel.dataset.contentPanel === id;
    panel.hidden = !active;
    panel.classList.toggle('is-active', active);
  }
  requestAnimationFrame(() => api.fitPreview?.());
}

export function updateStep(step, focus = true) {
  if (!ready && !panels.size) return;
  const next = Math.max(1, Math.min(4, step));
  currentStep = next;
  for (const [number, panel] of panels) {
    const active = number === currentStep;
    panel.hidden = !active;
    panel.classList.toggle('is-active', active);
  }
  for (const tab of document.querySelectorAll('.wizard-tab')) {
    const active = Number(tab.dataset.step) === currentStep;
    tab.classList.toggle('is-active', active);
    tab.setAttribute('aria-selected', String(active));
    tab.tabIndex = active ? 0 : -1;
  }
  const progress = $('wizardProgress');
  if (progress) {
    progress.setAttribute('aria-valuenow', String(currentStep));
    progress.querySelector('span').style.width = `${((currentStep - 1) / 3) * 100}%`;
  }
  const title = $('wizardStepTitle');
  if (title) title.textContent = stepTitles[currentStep];
  const previous = $('wizardPrev');
  const nextButton = $('wizardNext');
  if (previous) previous.disabled = currentStep === 1;
  // Bước 4 đã có nút “Xuất MP4” lớn trong bảng, không lặp lại ở chân.
  if (nextButton) nextButton.hidden = currentStep === 4;
  const root = $('panel');
  if (root) root.dataset.step = String(currentStep);
  const shown = panels.get(currentStep);
  if (focus && shown) shown.scrollTop = 0;
  requestAnimationFrame(() => {
    api.fitPreview?.();
    if (currentStep === 1) api.fitEditor?.();
  });
  if (focus) document.querySelector(`.wizard-tab[data-step="${currentStep}"]`)?.focus();
}

function bindPreviewActions() {
  $('previewBuild')?.addEventListener('click', () => {
    if (typeof api.buildPreview === 'function') return api.buildPreview();
    $('btnBuild')?.click();
  });
  $('previewFullscreen')?.addEventListener('click', () => {
    const target = $('stageWrap');
    if (!target?.requestFullscreen) return notify('Trình duyệt này chưa hỗ trợ toàn màn hình.', true);
    target.requestFullscreen().catch(() => notify('Không thể mở chế độ toàn màn hình.', true));
  });
  for (const button of document.querySelectorAll('[data-edit]')) button.addEventListener('click', () => {
    updateStep(1);
    api.setEditMode?.(button.dataset.edit);
    requestAnimationFrame(() => $('editorMap')?.scrollIntoView({ block: 'center' }));
  });
  for (const button of document.querySelectorAll('[data-ai-settings]')) button.addEventListener('click', (event) => {
    if (typeof api.openApiSettings === 'function') {
      try { api.openApiSettings(event.currentTarget); }
      catch (error) { notify(error.message, true); }
      return;
    }
    updateStep(3);
    updateContentTab('audio');
    const tools = $('aiTools');
    if (tools) tools.open = true;
    requestAnimationFrame(() => {
      tools?.scrollIntoView({ block: 'start' });
      $('aiTextProvider')?.focus({ preventScroll: true });
    });
  });
}

function syncSummary() {
  const summary = $('studioSummary');
  if (!summary) return;
  const state = typeof api.getState === 'function' ? api.getState() : null;
  const timeline = typeof api.getTimeline === 'function' ? api.getTimeline() : null;
  const demoActive = typeof api.isDemoActive === 'function' && api.isDemoActive();
  const badge = $('demoBadge');
  if (badge) {
    badge.dataset.demoActive = String(!!demoActive);
    badge.textContent = demoActive
      ? 'Đang xem demo minh hoạ · Dữ liệu mẫu tách khỏi dự án của bạn.'
      : state?.center ? 'Video của bạn' : 'Xem demo để hình dung video trước khi nhập vị trí.';
  }
  const demoButton = $('btnDemo');
  if (demoButton) demoButton.textContent = demoActive ? 'Xem lại demo' : 'Xem demo';
  const parts = [];
  parts.push(state?.center ? 'Đã đặt vị trí' : 'Chưa có vị trí');
  parts.push(state?.plot?.length >= 3 ? `${state.plot.length} góc ranh` : 'Chưa vẽ ranh');
  parts.push(`${state?.selected?.length || 0} tiện ích`);
  if (demoActive) parts.unshift('Dự án của bạn');
  if (timeline?.duration && !demoActive) parts.push(`Video ${formatTime(timeline.duration)}`);
  summary.textContent = parts.join(' · ');
  const empty = $('previewEmpty');
  if (empty) empty.hidden = !!timeline;
  const canBuild = !!state?.center && !timeline;
  const emptyTitle = $('previewEmptyTitle'), emptyText = $('previewEmptyText'), build = $('previewBuild');
  if (emptyTitle) emptyTitle.textContent = canBuild ? 'Vị trí đã sẵn sàng' : 'Chưa có video để xem';
  if (emptyText) emptyText.textContent = !canBuild ? 'Nhập vị trí ở bước 1, hoặc bấm “Xem demo” để xem thử.'
    : state.selected?.length ? 'Bấm “Dựng & xem trước” để xem video của bạn.' : 'Bấm “Quét tiện ích” để tìm trường, chợ, bệnh viện quanh lô đất.';
  if (build) {
    build.textContent = canBuild ? 'Dựng & xem trước' : 'Dựng lại';
    build.disabled = !state?.center;
    build.classList.toggle('primary', canBuild);
  }
  const done = { 1: !!state?.center, 2: !!state?.selected?.length, 3: !!timeline && !demoActive };
  for (const tab of document.querySelectorAll('.wizard-tab')) tab.classList.toggle('is-done', !!done[tab.dataset.step]);
}

function formatTime(seconds) {
  return `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;
}

export function initStudioUI(options = {}) {
  api = { ...api, ...options };
  if (!ready) moveStepDetails();
  syncStudioUI();
}

export function syncStudioUI() {
  if (!ready) return;
  syncSummary();
  const style = $('o_preset')?.value;
  document.querySelectorAll('[data-look]').forEach((button) => {
    const selected = button.dataset.look === style;
    button.classList.toggle('is-selected', selected);
    button.setAttribute('aria-pressed', String(selected));
  });
  const aspect = $('o_aspect')?.value;
  document.querySelectorAll('[data-aspect]').forEach((button) => {
    const selected = button.dataset.aspect === aspect;
    button.classList.toggle('is-selected', selected);
    button.setAttribute('aria-pressed', String(selected));
  });
  const videoLook = $('o_videoLook')?.value;
  const lookHint = $('videoLookHint');
  if (lookHint && Object.hasOwn(VIDEO_LOOKS, videoLook)) lookHint.textContent = VIDEO_LOOKS[videoLook].description;
  document.querySelectorAll('[data-video-look]').forEach((button) => {
    const selected = button.dataset.videoLook === videoLook;
    button.classList.toggle('is-selected', selected);
    button.setAttribute('aria-pressed', String(selected));
  });
  const musicHint = $('musicTrackHint');
  const track = $('musicTrack')?.value;
  if (musicHint && Object.hasOwn(MUSIC_TRACKS, track)) musicHint.textContent = MUSIC_TRACKS[track].description;
  const musicPreview = $('btnMusicPreview');
  if (musicPreview && typeof api.isMusicPreviewing === 'function') {
    musicPreview.setAttribute('aria-pressed', String(!!api.isMusicPreviewing()));
  }
  syncOcrCropPreview();
}

function boot() {
  const version = $('appVer');
  if (version?.textContent.startsWith('__APP')) version.textContent = 'chạy thử trên máy';
  moveStepDetails();
  syncStudioUI();
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot, { once: true });
else boot();
