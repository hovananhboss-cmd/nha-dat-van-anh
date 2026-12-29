const assert = require('node:assert/strict');
const { test } = require('node:test');
const { createHarness } = require('./studio.test.cjs');

const read = () => ({
  open: document.body.classList.contains('is-viewing'),
  quiet: document.body.classList.contains('is-quiet'),
  playing: document.getElementById('btnPlay').classList.contains('is-playing'),
  fills: document.getElementById('stageWrap').clientWidth === innerWidth && document.getElementById('stageWrap').clientHeight === innerHeight,
  focus: document.activeElement.id,
  inert: document.querySelectorAll('[inert]').length,
  time: Number(document.getElementById('scrub').value),
});

test('V01: toàn màn hình phủ kín, tự ẩn thanh điều khiển, phím tắt và Esc', (t) => {
  const { browser, evaluate, checkScreen, open } = createHarness(t, 'viewer-v01');
  open();
  browser('wait', '--fn', 'window.__va.demoActive && document.getElementById("btnPlay").classList.contains("is-playing")');
  browser('click', '#previewFullscreen');
  browser('wait', '--fn', '!!document.fullscreenElement && document.getElementById("stageWrap").clientHeight === innerHeight');
  let now = evaluate(read);
  assert.ok(now.open && now.fills && now.playing, 'Đang phát thì mở toàn màn hình vẫn phát tiếp');
  assert.equal(now.focus, 'btnPlay');
  browser('wait', '--fn', 'document.body.classList.contains("is-quiet")');
  browser('press', 'Space');
  now = evaluate(read);
  assert.equal(now.playing, false);
  assert.equal(now.quiet, false, 'Tạm dừng thì hiện lại thanh điều khiển');
  checkScreen();
  browser('press', 'ArrowRight');
  assert.ok(evaluate(read).time > now.time, 'Mũi tên phải tua tới');
  browser('press', 'Alt+ArrowRight');
  assert.equal(evaluate(() => document.querySelector('.wizard-tab[aria-selected=true]').dataset.step), '1', 'Không chuyển bước ngầm phía sau');
  browser('press', 'Escape');
  browser('wait', '--fn', '!document.fullscreenElement && !document.body.classList.contains("is-viewing")');
  now = evaluate(read);
  assert.equal(now.inert, 0);
  assert.equal(now.focus, 'previewFullscreen');
  checkScreen();
});

test('V02: điện thoại không có Fullscreen API vẫn phủ kín; chạm để hiện rồi tạm dừng', (t) => {
  const { browser, evaluate, checkScreen, open } = createHarness(t, 'viewer-v02', 390);
  open();
  browser('wait', '--fn', 'window.__va.demoActive && document.getElementById("btnPlay").classList.contains("is-playing")');
  evaluate(() => { Element.prototype.requestFullscreen = undefined; });
  browser('click', '#previewFullscreen');
  browser('wait', '--fn', 'document.body.classList.contains("is-quiet")');
  assert.ok(evaluate(read).fills);
  const taps = evaluate(() => [1, 2].map(() => {
    document.getElementById('stageWrap').click();
    return document.getElementById('btnPlay').classList.contains('is-playing');
  }));
  assert.deepEqual(taps, [true, false]);
  browser('click', '#previewFullscreen');
  assert.equal(evaluate(read).open, false);
  // Dự án trống, không có demo: báo rõ thay vì mở màn hình đen.
  evaluate(() => { const aspect = document.getElementById('o_aspect'); aspect.value = '16:9'; aspect.dispatchEvent(new Event('change', { bubbles: true })); });
  browser('wait', '--fn', '!window.__va.demoActive');
  browser('click', '#previewFullscreen');
  assert.equal(evaluate(read).open, false);
  assert.match(evaluate(() => document.getElementById('toast').textContent), /Chưa có video để xem/);
  checkScreen();
});
