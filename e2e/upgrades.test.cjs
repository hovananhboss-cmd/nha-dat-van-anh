const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');

const { createHarness } = require('./studio.test.cjs');

const repoRoot = path.join(__dirname, '..');
const samplePath = path.join(repoRoot, 'samples', 'du-an-mau-van-anh.json');
const sampleGps = [106.72126, 10.94027];
const sampleRows = [
  '1210022,957 605979,2481',
  '1210017,957 605979,2231',
  '1210018,086 605953,2231',
  '1210023,086 605953,2481',
];
const sampleOcrResult = JSON.stringify({
  coordinates: [
    { x: '1210022,957', y: '605979,2481', uncertain: false },
    { x: '1210017,957', y: '605979,2231', uncertain: false },
    { x: '1210018,086', y: '605953,2231', uncertain: false },
    { x: '1210023,086', y: '605953,2481', uncertain: false },
  ],
  meridian: '105°45\'',
  meridianUncertain: false,
});

const kieStructuredResponse = {
  status: 'completed',
  output: [{
    type: 'message', role: 'assistant', status: 'completed',
    content: [{ type: 'output_text', text: sampleOcrResult }],
  }],
};

const project = (fields = {}) => ({
  v: 4,
  center: sampleGps,
  plot: [], pois: [], custom: [], selected: [], roads: [], roadSel: [], roadMinor: [],
  lmSel: [], lmCustom: [], infraSel: [], narration: [], fields: { o_bgm: false, o_sfx: false, ...fields },
});

function openAudioTools(harness) {
  harness.tab('3 Nội dung Thông tin · Phong cách · Âm thanh');
  harness.browser('click', '#content-tab-audio');
  harness.browser('click', '#aiTools > summary');
}

function routeVerifiedKie(harness) {
  // Endpoint và response shape lấy từ tài liệu KIE đã xác minh; không dùng OpenAI.
  harness.browser(
    'network', 'route', 'https://api.kie.ai/codex/v1/responses',
    '--body', JSON.stringify(kieStructuredResponse),
    '--allow-origin', 'http://127.0.0.1:8000',
  );
  harness.evaluate(() => { window.__qa.mockUrls = ['https://api.kie.ai/codex/v1/responses']; });
}

function routeText(harness, provider, rows) {
  const body = provider === 'motapis'
    ? { choices: [{ finish_reason: 'stop', message: { role: 'assistant', content: JSON.stringify({ scenes: rows }) } }] }
    : { status: 'completed', output: [{ type: 'message', role: 'assistant', status: 'completed', content: [{ type: 'output_text', text: JSON.stringify({ scenes: rows }) }] }] };
  const url = provider === 'motapis' ? 'https://motapis.com/v1/chat/completions' : 'https://api.kie.ai/codex/v1/responses';
  harness.browser('network', 'route', url, '--body', JSON.stringify(body), '--allow-origin', 'http://127.0.0.1:8000');
  harness.evaluate((mockUrl) => { window.__qa.mockUrls = [mockUrl]; }, url);
  return url;
}

async function buildSceneRows(harness) {
  await harness.evaluate(async () => { await window.__va.ensureBuilt(); });
  return harness.evaluate(() => {
    const counts = new Map();
    return window.__va.timeline.scenes.map((scene) => {
      const occurrence = counts.get(scene.name) || 0;
      counts.set(scene.name, occurrence + 1);
      return { sceneKey: `${scene.name}:${occurrence}`, text: `Lời đọc QA ${scene.name} ${occurrence}` };
    });
  });
}

function writeSyntheticImage() {
  const file = path.join(os.tmpdir(), `va-corners-${process.pid}-${Date.now()}.png`);
  // 1x1 PNG: chỉ dùng để kiểm tra đường truyền/schema, không phải ảnh sổ của người dùng.
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64');
  fs.writeFileSync(file, png);
  return file;
}

test('U01: bảy kiểu video đồng bộ, mười nhạc nền và nghe thử có thể dừng', (t) => {
  const h = createHarness(t, 'studio-u01', 1440);
  h.open();
  h.tab('3 Nội dung Thông tin · Phong cách · Âm thanh');
  h.browser('click', '#content-tab-style');
  h.checkScreen();

  const looks = ['signature', 'aurora', 'editorial', 'minimal', 'garden', 'pulse', 'blueprint'];
  assert.deepEqual(h.evaluate(() => [...document.querySelectorAll('#o_videoLook option')].map((option) => option.value)), looks);
  for (const look of looks) {
    h.browser('click', `[data-video-look="${look}"]`);
    assert.equal(h.evaluate(() => document.getElementById('o_videoLook').value), look);
    assert.deepEqual(h.evaluate(() => [...document.querySelectorAll('[data-video-look][aria-pressed="true"]')].map((button) => button.dataset.videoLook)), [look]);
    h.browser('select', '#o_videoLook', look === 'signature' ? 'blueprint' : 'signature');
    h.browser('select', '#o_videoLook', look);
    assert.equal(h.evaluate(() => document.getElementById('o_videoLook').value), look);
    assert.deepEqual(h.evaluate(() => [...document.querySelectorAll('[data-video-look][aria-pressed="true"]')].map((button) => button.dataset.videoLook)), [look]);
    assert.equal(h.evaluate(() => window.__va.state.center), null);
  }
  h.browser('click', '#content-tab-audio');
  h.checkScreen();

  const tracks = ['studio', 'cinema', 'bright', 'calm', 'modern', 'warm', 'luxury', 'acoustic', 'ambient', 'upbeat'];
  assert.deepEqual(h.evaluate(() => [...document.querySelectorAll('#musicTrack option')].map((option) => option.value)), tracks);
  for (const track of tracks) {
    h.browser('select', '#musicTrack', track);
    assert.equal(h.evaluate(() => document.getElementById('musicTrack').value), track);
  }
  h.browser('click', '#btnMusicPreview');
  h.browser('wait', '--fn', 'document.getElementById("btnMusicPreview").textContent.includes("Dừng")');
  assert.match(h.evaluate(() => document.getElementById('btnMusicPreview').textContent), /Dừng/);
  assert.equal(h.evaluate(() => document.getElementById('btnMusicPreview').getAttribute('aria-pressed')), 'true');
  h.browser('click', '#btnMusicPreview');
  h.browser('wait', '--fn', '!document.getElementById("btnMusicPreview").textContent.includes("Dừng")');
  assert.doesNotMatch(h.evaluate(() => document.getElementById('btnMusicPreview').textContent), /Dừng/);
  assert.equal(h.evaluate(() => document.getElementById('btnMusicPreview').getAttribute('aria-pressed')), 'false');
  h.checkRuntime();
});

test('U02: tạo kịch bản theo cảnh offline, sửa một dòng và lưu v4', (t) => {
  const h = createHarness(t, 'studio-u02');
  h.open();
  h.loadProject(project());
  openAudioTools(h);
  h.checkScreen();
  h.browser('click', '#btnSceneScript');
  h.browser('wait', '--fn', 'document.querySelectorAll("#sceneScripts textarea").length > 0');
  const count = h.evaluate(() => document.querySelectorAll('#sceneScripts textarea').length);
  assert.equal(count, h.evaluate(() => window.__va.timeline.scenes.length), 'Mỗi cảnh cần một dòng kịch bản');
  const edited = 'Lời đọc QA đã chỉnh sửa, không dùng AI.';
  h.browser('fill', '#sceneScripts > :first-child textarea', edited);
  const saved = h.waitStored(`saved.narration[0]?.text === ${JSON.stringify(edited)}`);
  assert.equal(saved.v, 4);
  assert.equal(saved.narration[0].text, edited);
  assert.equal(h.evaluate(() => document.querySelector('#sceneScripts textarea').value), edited);
  assert.equal(Object.hasOwn(saved.fields, 'aiKey'), false);
  assert.equal(Object.hasOwn(saved.fields, 'aiVoiceKey'), false);
  h.checkScreen();
});

test('U03: AI thiếu khoá/đồng ý báo lỗi rõ ràng và không fetch', (t) => {
  const h = createHarness(t, 'studio-u03');
  h.open();
  h.loadProject(project());
  openAudioTools(h);
  h.checkScreen();
  assert.equal(h.evaluate(() => document.getElementById('aiConsent').checked), false);
  assert.equal(h.evaluate(() => document.getElementById('aiVoiceConsent').checked), false);
  assert.deepEqual(h.evaluate(() => [
    [...document.getElementById('aiTextProvider').options].map((o) => o.value),
    [...document.getElementById('aiVoiceProvider').options].map((o) => o.value),
    document.getElementById('aiGender').value,
    document.getElementById('aiSpeed').value,
  ]), [['motapis', 'kie'], ['kie', 'motapis'], 'female', '1']);

  h.browser('click', '#btnAiScript');
  h.browser('wait', '--fn', 'document.getElementById("aiStatus").classList.contains("err")');
  assert.match(h.evaluate(() => document.getElementById('aiStatus').textContent), /đồng ý|khoá|khóa/i);
  h.browser('click', '#btnAiVoice');
  h.browser('wait', '--fn', 'document.getElementById("aiStatus").classList.contains("err")');
  assert.match(h.evaluate(() => document.getElementById('aiStatus').textContent), /đồng ý|xác nhận|khoá|khóa/i);

  h.browser('check', '#aiConsent');
  h.browser('click', '#btnAiScript');
  h.browser('wait', '--fn', 'document.getElementById("aiStatus").classList.contains("err")');
  assert.match(h.evaluate(() => document.getElementById('aiStatus').textContent), /khoá|khóa/i);
  h.browser('click', '#btnAiVoice');
  h.browser('wait', '--fn', 'document.getElementById("aiStatus").classList.contains("err")');
  assert.match(h.evaluate(() => document.getElementById('aiStatus').textContent), /xác nhận|phí/i);

  h.browser('check', '#aiVoiceConsent');
  h.browser('click', '#btnAiVoice');
  h.browser('wait', '--fn', 'document.getElementById("aiStatus").classList.contains("err")');
  assert.match(h.evaluate(() => document.getElementById('aiStatus').textContent), /khoá|khóa/i);

  h.openApiSettings();
  h.browser('fill', '#aiKey', 'qa-not-a-real-key');
  h.browser('fill', '#aiVoiceKey', 'qa-not-a-real-voice-key');
  h.closeApiSettings();
  h.browser('uncheck', '#aiConsent');
  for (const button of ['#btnAiScript', '#btnAiVoice']) {
    h.browser('click', button);
    h.browser('wait', '--fn', 'document.getElementById("aiStatus").classList.contains("err")');
    assert.match(h.evaluate(() => document.getElementById('aiStatus').textContent), /đồng ý/i);
  }
  const saved = h.stored();
  assert.equal(JSON.stringify(saved).includes('qa-not-a-real'), false, 'Không được lưu API key');
  for (const field of ['aiKey', 'aiVoiceKey', 'aiConsent', 'aiVoiceConsent']) assert.equal(Object.hasOwn(saved.fields, field), false);
  assert.equal(h.evaluate(() => window.__qa.requests.some((item) => /api\.kie\.ai|motapis\.com/.test(item.url))), false, 'AI negative flow đã gửi request');
  h.checkRuntime();
});

test('U04: demo tách khỏi dự án, tự tắt khi người dùng sửa và không ghi demo vào localStorage', (t) => {
  const h = createHarness(t, 'studio-u04');
  h.open();
  h.browser('wait', '--fn', '!document.getElementById("demoBadge").hidden');
  assert.equal(h.evaluate(() => window.__va.state.center), null);
  assert.equal(h.evaluate(() => window.__va.demoActive), true);
  assert.deepEqual(h.evaluate(() => window.__qa.writes), []);
  assert.equal(h.stored(), null);
  h.checkScreen();

  h.tab('3 Nội dung Thông tin · Phong cách · Âm thanh');
  h.tab('Thông tin');
  h.checkScreen();
  h.browser('fill', '#f_title', 'Dự án thật không phải demo');
  h.browser('wait', '--fn', 'window.__va.demoActive === false');
  assert.equal(h.evaluate(() => document.getElementById('demoBadge').hidden), true);
  assert.equal(h.evaluate(() => document.getElementById('f_title').value), 'Dự án thật không phải demo');
  const saved = h.waitStored('saved.fields.f_title === "Dự án thật không phải demo"');
  assert.equal(saved.center, null);
  assert.equal(saved.f_title, undefined);
  assert.equal(saved.fields.f_title, 'Dự án thật không phải demo');
  assert.equal(JSON.stringify(saved).includes('va-demo:'), false);
  h.browser('click', '#btnDemo');
  h.browser('wait', '--fn', 'window.__va.demoActive === true');
  assert.equal(h.evaluate(() => document.getElementById('demoBadge').hidden), false);
  assert.equal(h.evaluate(() => document.getElementById('f_title').value), 'Dự án thật không phải demo');
  assert.equal(h.evaluate(() => window.__va.state.center), null);
  assert.equal(h.stored().center, null);
  assert.equal(h.stored().fields.f_title, 'Dự án thật không phải demo');
  h.checkRuntime();
});

for (const provider of ['motapis', 'kie']) {
  test(`U${provider === 'motapis' ? '07' : '08'}: AI viết kịch bản mock đúng contract ${provider}`, async (t) => {
    const h = createHarness(t, `studio-ai-${provider}`);
    h.open();
    h.loadProject(project());
    openAudioTools(h);
    const rows = await buildSceneRows(h);
    const url = routeText(h, provider, rows);
    h.openApiSettings();
    h.browser('select', '#aiTextProvider', provider);
    h.browser('select', '#aiTextModel', provider === 'motapis' ? 'claude-opus-4-8' : 'gpt-6-2-sol');
    h.browser('fill', '#aiKey', 'qa-not-a-real-key');
    h.closeApiSettings();
    h.browser('check', '#aiConsent');
    h.browser('click', '#btnAiScript');
    h.browser('wait', '--fn', 'document.getElementById("aiStatus").textContent.includes("Đã tạo kịch bản bằng AI")');
    assert.deepEqual(h.evaluate(() => window.__va.state.narration.map(({ sceneKey, text }) => ({ sceneKey, text }))), rows);
    const requests = h.evaluate((expectedUrl) => window.__qa.requests.filter((request) => request.url === expectedUrl), url);
    assert.equal(requests.length, 1);
    const body = JSON.parse(requests[0].body);
    if (provider === 'motapis') {
      assert.equal(body.stream, false);
      assert.equal(body.model, 'claude-opus-4-8');
      assert.ok(Array.isArray(body.messages));
      assert.equal(body.messages.some((message) => message.content.includes('sceneKey') && message.content.includes('durationSeconds') && message.content.includes('sourceText')), true);
    } else {
      assert.equal(body.stream, false);
      assert.equal(body.model, 'gpt-6-2-sol');
      assert.ok(Array.isArray(body.input));
      assert.equal(body.text.format.type, 'json_schema');
      assert.equal(body.text.format.strict, true);
      assert.deepEqual(body.text.format.schema.required, ['scenes']);
    }

    assert.equal(h.evaluate(() => window.__qa.requests.some((request) => /openai\.com/.test(request.url))), false);
    assert.equal(JSON.stringify(h.stored()).includes('qa-not-a-real-key'), false);
    h.checkScreen();
    h.browser('network', 'unroute', url);
  });
}

test('U09: giọng đọc chỉ nhận Kie, consent có phí riêng và speed chưa xác minh bị từ chối trước fetch', async (t) => {
  const h = createHarness(t, 'studio-ai-voice');
  h.open();
  h.loadProject(project({ aiSpeed: '0.85' }));
  openAudioTools(h);
  const rows = await buildSceneRows(h);
  h.browser('click', '#btnSceneScript');
  h.browser('wait', '--fn', 'document.querySelectorAll("#sceneScripts textarea").length > 0');
  h.openApiSettings();
  h.browser('select', '#aiVoiceProvider', 'kie');
  h.browser('select', '#aiVoiceModel', 'elevenlabs/text-to-speech-v4');
  h.browser('fill', '#aiVoiceKey', 'qa-not-a-real-voice-key');
  h.closeApiSettings();
  h.browser('check', '#aiConsent');
  h.browser('click', '#btnAiVoice');
  h.browser('wait', '--fn', 'document.getElementById("aiStatus").classList.contains("err")');
  assert.match(h.evaluate(() => document.getElementById('aiStatus').textContent), /đồng ý|xác nhận|phí/i);
  assert.equal(h.evaluate(() => window.__qa.requests.some((request) => /jobs\//.test(request.url))), false);
  h.browser('check', '#aiVoiceConsent');
  assert.equal(h.evaluate(() => document.querySelector('#aiSpeed option[value="0.85"]').disabled), true);
  h.browser('click', '#btnAiVoice');
  h.browser('wait', '--fn', 'document.getElementById("aiStatus").classList.contains("err")');
  assert.match(h.evaluate(() => document.getElementById('aiStatus').textContent), /tốc độ|speed|xác minh/i);
  assert.equal(h.evaluate(() => window.__qa.requests.some((request) => /jobs\//.test(request.url))), false);
  assert.equal(rows.length > 0, true);
  h.checkRuntime();
});

test('U05: mẫu dự án v4 giữ GPS, bốn góc unique và diện tích chính xác', { skip: !fs.existsSync(samplePath) }, (t) => {
  const h = createHarness(t, 'studio-u05');
  h.open();
  const data = JSON.parse(fs.readFileSync(samplePath, 'utf8'));
  assert.equal(data.v, 4);
  assert.deepEqual(data.center, sampleGps);
  assert.equal(new Set(data.plot.map((point) => point.join(','))).size, 4);
  assert.equal(data.plot.length, 4);
  assert.ok(Math.abs(data.plotAreaExact - 130.003225) < 0.0001);
  h.loadProject(data);
  assert.equal(h.evaluate(() => window.__va.demoActive), false);
  assert.deepEqual(h.evaluate(() => window.__va.state.center), sampleGps);
  assert.equal(h.evaluate(() => window.__va.state.plot.length), 4);
  assert.ok(Math.abs(h.evaluate(() => window.__va.state.plotAreaExact) - 130.003225) < 0.0001);
  assert.equal(h.evaluate(() => document.getElementById('inCorners').value.split(/\n/).length), 5);
  assert.equal(h.evaluate(() => {
    const rows = document.getElementById('inCorners').value.split(/\n/);
    return rows.length === 5 && rows[0] === rows[rows.length - 1];
  }), true);
  assert.equal(h.evaluate(() => document.getElementById('plotArea').textContent), 'Diện tích đo: 130 m² · 4 góc');
  assert.deepEqual(h.evaluate(() => window.__qa.requests
    .filter(({ url }) => {
      const parsed = new URL(url);
      return [
        'motapis.com', 'api.kie.ai', 'photon.komoot.io', 'nominatim.openstreetmap.org',
        'router.project-osrm.org', 'valhalla1.openstreetmap.de',
      ].some((host) => parsed.hostname === host || parsed.hostname.endsWith('.' + host));
    })
    .map((request) => request.url)), [], 'Nạp mẫu không được gọi API dữ liệu/provider external');
  h.checkScreen();
});

test('U06: OCR mock KIE điền hàng để rà soát, không tự áp dụng; đổi dự án huỷ kết quả cũ', (t) => {
  const h = createHarness(t, 'studio-u06');
  h.open();
  h.loadProject(project());
  openAudioTools(h);
  h.openApiSettings();
  h.browser('select', '#aiTextProvider', 'kie');
  h.browser('fill', '#aiKey', 'qa-not-a-real-kie-key');
  h.browser('select', '#aiVisionModel', 'gpt-6-2-sol');
  h.closeApiSettings();
  h.browser('check', '#aiConsent');
  h.tab('1 Vị trí Ranh đất');
  h.browser('click', '#vnBox > summary');
  h.checkScreen();
  routeVerifiedKie(h);
  const image = writeSyntheticImage();
  t.after(() => fs.rmSync(image, { force: true }));
  try {
    h.browser('upload', '#fileCornersImage', image);
    h.browser('wait', '--fn', 'document.getElementById("ocrStatus").textContent.includes("Đã điền")');
    assert.equal(h.evaluate(() => window.__va.state.plot.length), 0, 'OCR không được tự áp dụng ranh');
    assert.equal(h.evaluate(() => document.getElementById('inCorners').value.split(/\n/).length), 4);
    assert.deepEqual(h.evaluate(() => document.getElementById('inCorners').value.split(/\n/)), sampleRows);
    h.browser('click', '#btnReadCorners');
    h.browser('wait', '--fn', 'document.querySelectorAll("#cornerPreview tbody tr").length === 4');
    assert.equal(h.evaluate(() => window.__va.state.plot.length), 0);
    h.browser('click', '#btnCorners');
    h.browser('wait', '--fn', 'window.__va.state.plot.length === 4');
    assert.ok(Math.abs(h.evaluate(() => window.__va.state.plotAreaExact) - 130.003225) < 0.0001);
    const saved = h.stored();
    assert.equal(JSON.stringify(saved).includes('qa-not-a-real'), false);
    assert.equal(JSON.stringify(saved).includes('data:image'), false);
    assert.equal(Object.hasOwn(saved.fields, 'aiConsent'), false);

    h.evaluate(() => { window.__qa.holdMockResponses = true; });
    h.browser('upload', '#fileCornersImage', image);
    h.browser('wait', '--fn', 'window.__qa.pendingResponses?.length === 1');
    h.loadProject(project({ f_title: 'Dự án mới trong lúc OCR' }));
    h.evaluate(async () => {
      window.__qa.pendingResponses.splice(0).forEach((release) => release());
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    assert.equal(h.evaluate(() => document.getElementById('inCorners').value), '');
    assert.equal(h.evaluate(() => window.__va.state.plot.length), 0);
  } finally {
    h.browser('network', 'unroute', 'https://api.kie.ai/codex/v1/responses');
  }
  h.checkRuntime();
});
