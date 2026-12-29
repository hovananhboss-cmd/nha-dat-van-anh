/* Chế độ xem toàn màn hình của khung xem trước.
   Khung được phủ kín cửa sổ bằng CSS (lớp `is-viewing`), nên chạy được cả trên iPhone – nơi trình duyệt
   không cho phóng to phần tử thường; máy nào hỗ trợ thì ẩn thêm thanh địa chỉ bằng Fullscreen API. */
const $ = (id) => document.getElementById(id);
const HIDE_AFTER = 2600; // ms không thao tác thì ẩn thanh điều khiển
const STEP = 5;          // giây mỗi lần bấm mũi tên

let api = {};
let hideTimer = 0;
let byTouch = false;
let covered = [];
let wakeLock = null;

export const isViewing = () => document.body.classList.contains('is-viewing');
const isPlaying = () => $('btnPlay').classList.contains('is-playing');

function showControls() {
  clearTimeout(hideTimer);
  document.body.classList.remove('is-quiet');
  if (!isViewing() || !isPlaying()) return;
  hideTimer = setTimeout(() => {
    if (isViewing() && isPlaying()) document.body.classList.add('is-quiet');
  }, HIDE_AFTER);
}

function refresh(open) {
  const button = $('previewFullscreen');
  button.dataset.icon = open ? 'shrink' : 'expand';
  button.title = open ? 'Thu nhỏ (Esc)' : 'Toàn màn hình (F)';
  button.setAttribute('aria-label', open ? 'Thoát toàn màn hình' : 'Xem video toàn màn hình');
  button.querySelector('span').textContent = open ? 'Thu nhỏ' : 'Toàn màn hình';
  showControls();
  requestAnimationFrame(() => api.fit());
}

function keepScreenOn() {
  navigator.wakeLock?.request('screen').then((lock) => {
    if (isViewing()) wakeLock = lock; else lock.release();
  }).catch(() => {});
}

export function openViewer() {
  if (isViewing()) return;
  const blocked = api.blockedReason();
  if (blocked) return api.notify(blocked, true);
  const preview = $('player').closest('.preview');
  covered = [document.querySelector('.top'), ...preview.parentElement.children].filter((el) => el && el !== preview && !el.inert);
  for (const el of covered) el.inert = true; // phím Tab không chạy ra phần đang bị che
  document.body.classList.add('is-viewing');
  refresh(true);
  $('btnPlay').focus({ preventScroll: true }); // phím cách = phát / tạm dừng
  keepScreenOn();
  // Phóng cả trang để thông báo vẫn hiện được; bị từ chối thì khung phủ kín cửa sổ vẫn dùng bình thường.
  document.documentElement.requestFullscreen?.({ navigationUI: 'hide' }).then(() => {
    if (!isViewing()) return document.exitFullscreen();
    if (api.isLandscape()) return screen.orientation?.lock?.('landscape');
  }).catch(() => {});
}

export function closeViewer() {
  if (!isViewing()) return;
  document.body.classList.remove('is-viewing');
  for (const el of covered) el.inert = false;
  covered = [];
  wakeLock?.release().catch(() => {});
  wakeLock = null;
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  refresh(false);
  $('previewFullscreen').focus({ preventScroll: true });
}

function onKey(event) {
  const typing = event.target.closest?.('input:not([type=range]), textarea, select, [contenteditable], dialog');
  const plain = !event.ctrlKey && !event.metaKey && !event.altKey;
  if (!isViewing()) {
    if (plain && !typing && !event.repeat && event.key.toLowerCase() === 'f') { event.preventDefault(); openViewer(); }
    return;
  }
  showControls();
  const onButton = event.target.closest?.('button');
  const actions = {
    escape: closeViewer,
    f: closeViewer,
    arrowleft: () => api.seekBy(-STEP),
    arrowright: () => api.seekBy(STEP),
    ' ': onButton ? null : () => $('btnPlay').click(), // đang đứng ở nút thì để nút tự nhận
  };
  const action = plain && actions[event.key.toLowerCase()];
  if (action) { event.preventDefault(); action(); }
  // Alt + ←/→ chuyển bước không được chạy ngầm phía sau.
  if (action || event.key.startsWith('Arrow')) event.stopImmediatePropagation();
}

export function initViewer(options) {
  api = options;
  const stage = $('stageWrap');
  $('previewFullscreen').addEventListener('click', () => (isViewing() ? closeViewer() : openViewer()));
  document.addEventListener('keydown', onKey, true);
  document.addEventListener('fullscreenchange', () => {
    if (!document.fullscreenElement) closeViewer(); // Esc hoặc nút Back của điện thoại
    else requestAnimationFrame(() => api.fit());
  });
  stage.addEventListener('pointerdown', (event) => { byTouch = event.pointerType !== 'mouse'; }, true);
  stage.addEventListener('click', () => {
    if (!isViewing()) return;
    // Thanh điều khiển đang ẩn: chạm lần đầu chỉ hiện lại, lần sau mới phát / tạm dừng.
    if (document.body.classList.contains('is-quiet')) return showControls();
    $('btnPlay').click();
  });
  stage.addEventListener('dblclick', () => {
    if (!byTouch) return isViewing() ? closeViewer() : openViewer();
  });
  for (const type of ['pointermove', 'pointerdown', 'input']) {
    $('player').addEventListener(type, showControls);
  }
  stage.addEventListener('pointermove', (event) => { if (event.pointerType === 'mouse') showControls(); });
  // Video chạy hết hoặc tạm dừng thì hiện lại thanh điều khiển.
  new MutationObserver(showControls).observe($('btnPlay'), { attributes: true, attributeFilter: ['class'] });
}
