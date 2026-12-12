import { AI_GATEWAYS, AI_MODEL_CATALOG } from './ai-client.js';

const $ = (id) => document.getElementById(id);
const KEY_IDS = ['aiKey', 'aiVoiceKey'];
let trigger = null;
let initialized = false;

function setStatus(text, error = false) {
  $('adminSettingsStatus').textContent = text;
  $('adminSettingsStatus').classList.toggle('err', error);
}

function readyFor(provider, kind, model, key) {
  return typeof key === 'string' && !!key.trim() && key.trim().length <= 512 && !/\s/.test(key.trim()) &&
    !!AI_MODEL_CATALOG[provider]?.[kind]?.some((item) => item.id === model);
}

function updateSummary() {
  const textProvider = $('aiTextProvider').value, voiceProvider = $('aiVoiceProvider').value;
  const textKey = $('aiKey').value, voiceKey = $('aiVoiceKey').value;
  const ready = [
    readyFor(textProvider, 'text', $('aiTextModel').value, textKey) && 'kịch bản',
    readyFor(textProvider, 'vision', $('aiVisionModel').value, textKey) && 'đọc ảnh',
    readyFor(voiceProvider, 'voice', $('aiVoiceModel').value, voiceKey) && 'giọng đọc',
  ].filter(Boolean);
  $('aiConfigSummary').textContent = ready.length ? `Đã nhập cấu hình: ${ready.join(', ')} · chưa kiểm tra kết nối.` : 'Chưa cấu hình khóa API hợp lệ trong phiên.';
  $('adminTextEndpoint').textContent = 'API viết / đọc ảnh: ' + (AI_GATEWAYS[textProvider]?.textEndpoint || 'Nguồn chưa được hỗ trợ.');
  $('adminVoiceEndpoint').textContent = 'API giọng: ' + (AI_GATEWAYS[voiceProvider]?.voiceEndpoint || 'Nguồn này chưa hỗ trợ giọng đọc.');
}

function maskKeys() {
  for (const id of KEY_IDS) $(id).type = 'password';
  for (const button of document.querySelectorAll('[data-toggle-api-key]')) {
    button.setAttribute('aria-pressed', 'false');
    button.textContent = button.dataset.toggleApiKey === 'aiKey' ? 'Hiện khoá viết' : 'Hiện khoá giọng';
  }
}

function clearKey(id) {
  $(id).value = '';
  $(id).dispatchEvent(new Event('input', { bubbles: true }));
  maskKeys();
}

function revokeConsent() {
  for (const id of ['aiConsent', 'aiVoiceConsent']) {
    $(id).checked = false;
    $(id).dispatchEvent(new Event('change', { bubbles: true }));
  }
}

export function openAdminSettings(source = document.activeElement) {
  const dialog = $('adminSettings');
  if (typeof dialog?.showModal !== 'function') {
    throw new Error('Trình duyệt chưa hỗ trợ cửa sổ cài đặt. Hãy dùng Chrome, Edge hoặc Safari mới.');
  }
  if (dialog.open) return;
  trigger = source;
  maskKeys(); updateSummary();
  dialog.showModal();
  $('aiTextProvider').focus();
}

export function initAdminSettings({ syncModels, notify }) {
  if (initialized) return;
  const dialog = $('adminSettings');
  $('adminSettingsBody').appendChild($('aiConnectionSettings'));
  const open = (event) => {
    try { openAdminSettings(event.currentTarget); }
    catch (error) { notify(error.message, true); }
  };
  $('btnAdminSettings').addEventListener('click', open);
  for (const id of ['btnCloseAdmin', 'btnDoneAdmin']) $(id).addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => { maskKeys(); trigger?.focus({ preventScroll: true }); });
  dialog.addEventListener('keydown', (event) => {
    if (event.key !== 'Tab') return;
    const controls = [...dialog.querySelectorAll('button:not(:disabled), input:not(:disabled), select:not(:disabled), a[href]')]
      .filter((control) => control.tabIndex >= 0 && control.getClientRects().length);
    const first = controls[0], last = controls[controls.length - 1];
    if ((!event.shiftKey && document.activeElement === last) || (event.shiftKey && document.activeElement === first)) {
      event.preventDefault();
      (event.shiftKey ? last : first)?.focus();
    }
  });
  for (const [providerId, keyId] of [['aiTextProvider', 'aiKey'], ['aiVoiceProvider', 'aiVoiceKey']]) {
    $(providerId).addEventListener('change', () => {
      clearKey(keyId); revokeConsent(); syncModels(); updateSummary();
      setStatus('Đã đổi cổng và xoá khoá của nguồn cũ. Nhập khoá đúng cổng, rồi đồng ý gửi dữ liệu lại khi dùng AI.');
    });
  }
  for (const id of [...KEY_IDS, 'aiTextModel', 'aiVisionModel', 'aiVoiceModel']) {
    const changed = () => {
      revokeConsent(); updateSummary();
      setStatus('Cấu hình áp dụng trong phiên. Chưa kiểm tra kết nối hoặc quyền dùng model.');
    };
    $(id).addEventListener('input', changed);
    $(id).addEventListener('change', changed);
  }
  for (const button of document.querySelectorAll('[data-toggle-api-key]')) button.addEventListener('click', () => {
    const input = $(button.dataset.toggleApiKey);
    const show = input.type === 'password';
    input.type = show ? 'text' : 'password';
    button.setAttribute('aria-pressed', String(show));
    button.textContent = `${show ? 'Ẩn' : 'Hiện'} khoá ${input.id === 'aiKey' ? 'viết' : 'giọng'}`;
  });
  for (const button of document.querySelectorAll('[data-clear-api-key]')) button.addEventListener('click', () => {
    clearKey(button.dataset.clearApiKey); revokeConsent();
    setStatus('Đã xoá khoá trong phiên.');
  });
  $('btnClearApiSettings').addEventListener('click', () => {
    for (const id of KEY_IDS) clearKey(id);
    revokeConsent(); setStatus('Đã xoá cả hai khoá trong phiên.');
  });
  $('btnCheckApiSettings').addEventListener('click', () => {
    const issues = [], configured = [];
    for (const [keyId, providerId, modelId, kind, label] of [
      ['aiKey', 'aiTextProvider', 'aiTextModel', 'text', 'Viết kịch bản'],
      ['aiVoiceKey', 'aiVoiceProvider', 'aiVoiceModel', 'voice', 'Giọng đọc'],
    ]) {
      const key = $(keyId).value;
      if (!key.trim()) continue;
      if (readyFor($(providerId).value, kind, $(modelId).value, key)) configured.push(label);
      else issues.push(`${label}: khoá sai định dạng hoặc nguồn/model chưa hỗ trợ.`);
    }
    if (!configured.length && !issues.length) issues.push('Chưa nhập khoá API. Có thể chỉ cấu hình tác vụ bạn cần.');
    updateSummary();
    setStatus(issues.length ? issues.join(' ') : `${configured.join(', ')}: định dạng cấu hình hợp lệ. Chưa gọi API; chưa xác nhận khoá, hạn mức hoặc kết nối.`, !!issues.length);
  });
  updateSummary();
  initialized = true;
}
