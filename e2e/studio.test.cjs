const assert = require('node:assert/strict');
const { execFileSync, execSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');

// Dùng CLI đã cài, không thêm phụ thuộc hay bước build vào ứng dụng.
const globalRoot = execSync('npm root -g', { encoding: 'utf8' }).trim();
const launcher = path.join(globalRoot, 'agent-browser', 'bin', 'agent-browser.js');
const url = process.env.STUDIO_TEST_URL || 'http://127.0.0.1:8000/';
const STORE = 'va-studio-v1';
let sequence = 0;

function browserGuards() {
  const qa = window.__qa = { writes: [], requests: [], blocked: [], blobs: [] };
  const setItem = Storage.prototype.setItem;
  Storage.prototype.setItem = function (key, value) {
    if (this === localStorage) qa.writes.push({ key, value: String(value) });
    return setItem.call(this, key, value);
  };
  const createObjectURL = URL.createObjectURL;
  URL.createObjectURL = function (blob) {
    if (blob instanceof Blob && /json/.test(blob.type)) qa.blobs.push(blob);
    return createObjectURL.call(this, blob);
  };
  const fetch = window.fetch.bind(window);
  window.fetch = function (input, options = {}) {
    const request = input instanceof Request ? input : null;
    const address = new URL(request ? request.url : String(input), location.href);
    const method = String(options.method || request?.method || 'GET').toUpperCase();
    const headers = new Headers(options.headers || request?.headers);
    qa.requests.push({ url: address.href, method, body: typeof options.body === 'string' ? options.body : null });
    // Chặn gửi dữ liệu/dùng tín dụng thật; không giả phản hồi khi chưa có schema xác minh.
    if (address.origin !== location.origin && !qa.mockUrls?.includes(address.href)
      && (!['GET', 'HEAD'].includes(method) || headers.has('authorization') || /qa-not-a-real-key/.test(address.href))) {
      qa.blocked.push({ url: address.href, method });
      return Promise.reject(new Error('QA đã chặn yêu cầu API bên ngoài.'));
    }
    const response = fetch(input, options);
    return qa.holdMockResponses && qa.mockUrls?.includes(address.href)
      ? response.then((value) => new Promise((resolve) => {
        (qa.pendingResponses ||= []).push(() => resolve(value));
      }))
      : response;
  };
}

function createHarness(t, label = 'studio', width = 1440) {
  const session = `${label}-${process.pid}-${++sequence}`;
  const temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'va-e2e-'));
  const initPath = path.join(temporary, 'guards.js');
  fs.writeFileSync(initPath, `(${browserGuards.toString()})();`, 'utf8');
  let launched = false;
  function browser(...args) {
    const output = execFileSync(process.execPath, [launcher, '--session', session, '--json', ...args], {
      encoding: 'utf8', timeout: 60000, maxBuffer: 8 * 1024 * 1024,
    });
    const result = JSON.parse(output);
    assert.equal(result.success, true, result.error);
    return result.data;
  }
  function evaluate(fn, ...args) {
    const code = `(${fn.toString()})(...${JSON.stringify(args)})`;
    return browser('eval', '-b', Buffer.from(code).toString('base64')).result;
  }
  function tab(name) {
    const step = /^([1-4])\s/.exec(name);
    if (step) return browser('click', `.wizard-tab[data-step="${step[1]}"]`);
    browser('find', 'role', 'tab', 'click', '--name', name, '--exact');
  }
  function checkRuntime() {
    assert.deepEqual(browser('errors').errors, [], 'Lỗi JavaScript chưa xử lý');
    const entries = browser('console').messages;
    assert.deepEqual(entries.filter((entry) => entry.type === 'error' || entry.level === 'error'), [], 'Lỗi console');
    assert.deepEqual(evaluate(() => performance.getEntriesByType('resource')
      .filter((entry) => entry.responseStatus >= 500)
      .map((entry) => ({ url: entry.name, status: entry.responseStatus }))), [], 'HTTP 5xx');
    assert.deepEqual(evaluate(() => window.__qa.blocked), [], 'Ứng dụng đã cố gọi API ngoài trong QA');
  }
  function checkScreen() {
    browser('wait', '--fn', 'document.getAnimations().every(animation => animation.playState !== "running" || animation.effect?.getTiming().iterations === Infinity)');
    const audit = browser('a11y', '--tags', 'wcag2a,wcag2aa');
    assert.deepEqual(audit.violations, [], 'Lỗi axe trên màn hình hiện tại');
    assert.equal(evaluate(() => document.documentElement.scrollWidth > innerWidth), false, 'Trang tràn ngang');
    checkRuntime();
  }
  function stored() {
    return evaluate((key) => JSON.parse(localStorage.getItem(key)), STORE);
  }
  function waitStored(expression) {
    browser('wait', '--fn', `(() => { const saved = JSON.parse(localStorage.getItem(${JSON.stringify(STORE)})); return saved && (${expression}); })()`);
    return stored();
  }
  function open() {
    launched = true;
    browser('--init-script', initPath, 'open');
    browser('set', 'viewport', String(width), '900');
    browser('open', url);
    browser('wait', '--fn', '!!window.__va');
  }
  function loadProject(project) {
    evaluate((data) => {
      const transfer = new DataTransfer();
      transfer.items.add(new File([JSON.stringify(data)], 'qa-project.json', { type: 'application/json' }));
      const input = document.getElementById('fileProject');
      input.files = transfer.files;
      input.dispatchEvent(new Event('change', { bubbles: true }));
    }, project);
    browser('wait', '--fn', 'document.getElementById("toast").textContent.includes("Đã mở dự án")');
  }
  function openApiSettings() {
    browser('click', '#btnAdminSettings');
    browser('wait', '--fn', 'document.getElementById("adminSettings").open');
  }
  function closeApiSettings() {
    browser('click', '#btnDoneAdmin');
    browser('wait', '--fn', '!document.getElementById("adminSettings").open');
  }
  t.after(() => {
    try { if (launched) browser('close'); }
    finally { fs.rmSync(temporary, { recursive: true, force: true }); }
  });
  return { browser, evaluate, tab, checkScreen, checkRuntime, stored, waitStored, open, loadProject, openApiSettings, closeApiSettings };
}

module.exports = { createHarness, STORE };

if (require.main === module) {
test('F01: wizard, tab bàn phím và bố cục desktop/điện thoại', (t) => {
  const { browser, evaluate, tab, checkScreen, open } = createHarness(t, 'studio-f01');
  open();
  assert.equal(evaluate(() => window.__va.state.center), null, 'Demo không được trở thành dự án thật');
  checkScreen();
  tab('2 Tiện ích Xung quanh');
  checkScreen();
  tab('3 Nội dung Thông tin · Phong cách · Âm thanh');
  checkScreen();
  tab('Thông tin');
  browser('press', 'ArrowRight');
  assert.equal(evaluate(() => document.querySelector('[data-content-tab][aria-selected=true]').dataset.contentTab), 'style');
  checkScreen();
  for (const [name, value] of [['✦ Gold', 'gold'], ['◆ Modern', 'modern'], ['⚡ Neon', 'neon']]) {
    browser('find', 'role', 'button', 'click', '--name', name, '--exact');
    assert.equal(evaluate(() => document.getElementById('o_preset').value), value);
  }
  for (const aspect of ['16:9', '1:1', '9:16']) {
    browser('find', 'role', 'button', 'click', '--name', aspect, '--exact');
    assert.equal(evaluate(() => document.getElementById('o_aspect').value), aspect);
  }
  evaluate(() => {
    document.getElementById('o_preset').value = '';
    const theme = document.getElementById('o_theme');
    theme.value = '#e11d48';
    theme.dispatchEvent(new Event('input', { bubbles: true }));
    theme.dispatchEvent(new Event('change', { bubbles: true }));
  });
  tab('Phong cách');
  browser('press', 'End');
  assert.equal(evaluate(() => document.querySelector('[data-content-tab][aria-selected=true]').dataset.contentTab), 'audio');
  checkScreen();
  tab('4 Xuất Xem trước & MP4');
  checkScreen();
  for (const width of [900, 390, 320]) {
    browser('set', 'viewport', String(width), '844');
    assert.equal(evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
    assert.equal(evaluate(() => [...document.querySelectorAll('.wizard-tab')].every((item) => /Vị trí|Tiện ích|Nội dung|Xuất/.test(item.innerText))), true);
    checkScreen();
  }
});

test('F02: mở JSON sai giữ nguyên dự án đang chỉnh', (t) => {
  const { browser, evaluate, checkScreen, open, loadProject, stored } = createHarness(t, 'studio-f02');
  open();
  loadProject({ v: 3, center: [106.72126, 10.94027], fields: { f_title: 'Dự án đang chỉnh' } });
  const before = stored();
  for (const json of ['{"v":', '{"v":4,"center":"sai"}']) {
    evaluate((content) => {
      const input = document.getElementById('fileProject');
      const transfer = new DataTransfer();
      transfer.items.add(new File([content], 'invalid.json', { type: 'application/json' }));
      input.files = transfer.files;
      input.dispatchEvent(new Event('change', { bubbles: true }));
    }, json);
    browser('wait', '--fn', 'document.getElementById("toast").classList.contains("err")');
    assert.deepEqual(evaluate(() => window.__va.state.center), [106.72126, 10.94027]);
    assert.equal(evaluate(() => document.getElementById('f_title').value), 'Dự án đang chỉnh');
    assert.deepEqual(stored(), before);
    assert.match(evaluate(() => document.getElementById('toast').textContent), /Không mở được dự án/);
    checkScreen();
  }
});

test('F03: chỉnh nhanh từ Xuất mở lại bản đồ và giữ mục VN-2000 đóng', (t) => {
  const { browser, evaluate, tab, checkScreen, open, loadProject } = createHarness(t, 'studio-f03', 390);
  open();
  loadProject({ v: 3, center: [106.72126, 10.94027] });
  tab('4 Xuất Xem trước & MP4');
  checkScreen();
  evaluate(() => {
    const transfer = new DataTransfer();
    transfer.items.add(new File(['{"v":3,"center":"sai"}'], 'invalid.json', { type: 'application/json' }));
    document.getElementById('fileProject').files = transfer.files;
    document.getElementById('fileProject').dispatchEvent(new Event('change', { bubbles: true }));
  });
  browser('wait', '--fn', 'document.getElementById("toast").classList.contains("err")');
  assert.equal(evaluate(() => getComputedStyle(document.getElementById('toast')).pointerEvents), 'none', 'Toast không chặn nút chỉnh nhanh');
  browser('find', 'role', 'button', 'click', '--name', '✏️ Vẽ ranh', '--exact');
  browser('wait', '--fn', 'document.querySelector("#editorMap canvas").clientWidth === document.getElementById("editorMap").clientWidth');
  assert.equal(evaluate(() => document.querySelector('.wizard-tab[aria-selected=true]').dataset.step), '1');
  assert.equal(evaluate(() => document.getElementById('vnBox').open), false);
  assert.equal(evaluate(() => {
    const rect = document.getElementById('editorMap').getBoundingClientRect();
    return rect.width > 0 && rect.bottom > 0 && rect.top < innerHeight;
  }), true);
  checkScreen();
});
}
