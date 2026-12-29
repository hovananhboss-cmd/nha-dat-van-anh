const assert = require('node:assert/strict');
const { getEventListeners } = require('node:events');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const { runInNewContext } = require('node:vm');

const source = readFileSync(path.join(__dirname, '..', 'js', 'ai-client.js'), 'utf8')
  .replace(/^import .*;\r?\n/gm, '').replace(/^export /gm, '');
const scriptSource = readFileSync(path.join(__dirname, '..', 'js', 'script.js'), 'utf8')
  .replace(/^import .*;\r?\n/gm, '').replace(/^export /gm, '');
const SECRET = 'test-only-private-key-not-real';
const structuredInput = {
  provider: 'kie', model: 'gpt-6-2-sol', apiKey: SECRET,
  messages: [{ role: 'user', content: 'Chào' }],
  schema: { type: 'object', additionalProperties: false, required: ['text'], properties: { text: { type: 'string', minLength: 1 } } },
};
const sceneInput = {
  provider: 'kie', model: 'gpt-6-2-sol', apiKey: SECRET,
  scenes: [{ name: 'intro', dur: 3 }, { name: 'poi', dur: 4 }, { name: 'poi', dur: 5 }],
  info: { title: 'Lô đất A' }, pois: [{ name: 'Chợ A', dist: 400 }, { name: 'Trường B', dist: 700 }],
};
const voiceInput = {
  provider: 'kie', model: 'elevenlabs/text-to-speech-v4', apiKey: SECRET, text: 'Xin chào quý khách.',
};
const entries = [
  { sceneKey: 'intro:0', text: 'Giới thiệu lô đất A.' },
  { sceneKey: 'poi:0', text: 'Chợ A cách khoảng 400 m.' },
  { sceneKey: 'poi:1', text: 'Trường B cách khoảng 700 m.' },
];

function json(body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

function kie(body, extra = {}) {
  return json({ status: 'completed', output: [
    { type: 'reasoning', summary: [{ type: 'summary_text', text: 'Không đọc phần này' }] },
    { type: 'message', role: 'assistant', status: 'completed', content: [{ type: 'output_text', text: JSON.stringify(body) }] },
  ], ...extra });
}

function motapis(body, extra = {}) {
  return json({ choices: [{ finish_reason: 'stop', message: { role: 'assistant', content: JSON.stringify(body) }, ...extra }] });
}

function mp3() {
  const bytes = new Uint8Array(417);
  bytes.set([0xff, 0xfb, 0x90, 0x00]);
  return new Response(bytes, { headers: { 'Content-Type': 'audio/mpeg' } });
}

function harness(fetchImpl, options = {}) {
  const calls = [], timers = new Set(), delays = [];
  const forbidden = new Proxy({}, { get() { throw new Error('Không được truy cập storage hoặc console'); } });
  const context = {
    AbortController, Blob, DataView, TextDecoder, TypeError, SyntaxError, Uint8Array, URL,
    localStorage: forbidden, sessionStorage: forbidden, console: forbidden,
    fmtDist: (value) => value + ' m', CATS: {}, poiSub: () => '1 km',
    setTimeout(fn, ms) {
      delays.push(ms);
      const delay = ms >= 60000 ? (options.expire ? 5 : ms) : 0;
      const timer = setTimeout(() => { timers.delete(timer); fn(); }, delay);
      timers.add(timer);
      return timer;
    },
    clearTimeout(timer) { timers.delete(timer); clearTimeout(timer); },
    fetch: async (url, init) => {
      calls.push({ url, init, payload: init.body ? JSON.parse(init.body) : undefined });
      return fetchImpl(url, init, calls);
    },
  };
  const api = runInNewContext(`${scriptSource}\n${source}\n;({AI_MODEL_CATALOG,requestStructuredText,generateAiSceneScript,synthesizeSceneVoice});`, context);
  return { ...api, calls, delays, timers, context };
}

function assertClean(h, signal) {
  assert.equal(h.timers.size, 0);
  if (signal) assert.equal(getEventListeners(signal, 'abort').length, 0);
}

test('Catalog chọn đúng mô hình mà helper chấp nhận và không quảng bá tác vụ chưa hỗ trợ', async () => {
  const h = harness((url) => url.includes('motapis') ? motapis({ text: 'Đã đọc' }) : kie({ text: 'Đã đọc' }));
  const catalog = h.AI_MODEL_CATALOG;
  assert.deepEqual(Object.keys(catalog).sort(), ['kie', 'motapis']);
  for (const [provider, tasks] of Object.entries(catalog)) {
    assert.deepEqual(Object.keys(tasks).sort(), ['text', 'vision', 'voice']);
    for (const [task, models] of Object.entries(tasks)) {
      for (const model of models) {
        assert.deepEqual(Object.keys(model).sort(), ['id', 'label']);
        assert.equal(typeof model.label, 'string');
        assert.ok(model.label.trim());
        if (task === 'voice') {
          const voice = harness((url) => url.endsWith('createTask') ? json({ code: 200, data: { taskId: 'a' } }) :
            url.includes('recordInfo') ? json({ code: 200, data: { state: 'success', response: { resultUrls: ['https://cdn.example.org/v.mp3'] } } }) : mp3());
          await voice.synthesizeSceneVoice({ ...voiceInput, provider, model: model.id });
          assert.equal(voice.calls[0].payload.model, model.id);
          assertClean(voice);
        } else {
          await h.requestStructuredText({ ...structuredInput, provider, model: model.id,
            messages: [{ role: 'user', content: task === 'vision' ? [
              { type: 'text', text: 'Đọc ảnh' }, { type: 'image_url', image_url: { url: 'data:image/jpeg;base64,AQID' } },
            ] : 'Viết lời đọc' }] });
          assert.equal(h.calls.at(-1).payload.model, model.id);
        }
      }
    }
  }
  assert.equal(catalog.motapis.vision.length, 0);
  assert.equal(catalog.motapis.voice.length, 0);
  assert.equal(catalog.motapis.text[0].id, 'claude-opus-4-8');
  assert.equal(catalog.kie.text[0].id, 'gpt-6-2-sol');
  assert.equal(catalog.kie.vision[0].id, 'gpt-6-2-sol');
  assert.equal(catalog.kie.voice[0].id, 'elevenlabs/text-to-speech-v4');
  assertClean(h);
});

test('KIE structured dùng endpoint/model/schema chính thức, đọc output_text và bỏ reasoning', async () => {
  const h = harness(() => kie({ text: 'Xin chào' }));
  const controller = new AbortController();
  const result = await h.requestStructuredText({ ...structuredInput, signal: controller.signal });
  assert.equal(result.text, 'Xin chào');
  const { url, init, payload } = h.calls[0];
  assert.equal(url, 'https://api.kie.ai/codex/v1/responses');
  assert.equal(payload.model, 'gpt-6-2-sol');
  assert.equal(payload.stream, false);
  assert.equal(payload.input[0].content[0].type, 'input_text');
  assert.equal(payload.text.format.type, 'json_schema');
  assert.equal(payload.text.format.strict, true);
  assert.equal(payload.text.format.name, 'studio_output');
  assert.deepEqual(payload.text.format.schema, structuredInput.schema);
  assert.equal(init.headers.Authorization, 'Bearer ' + SECRET);
  assert.equal(init.redirect, 'error');
  assert.equal(init.credentials, 'omit');
  assert.equal(init.cache, 'no-store');
  assert.equal(init.referrerPolicy, 'no-referrer');
  assert.equal(Object.hasOwn(payload, 'response_format'), false);
  assert.equal(Object.hasOwn(payload, 'temperature'), false);
  assertClean(h, controller.signal);
});

test('KIE vision chuyển data URL từ image_url sang input_image; Motapis từ chối ảnh', async () => {
  const h = harness(() => kie({ text: 'Đã đọc' }));
  const input = { ...structuredInput, messages: [{ role: 'user', content: [
    { type: 'text', text: 'Đọc tọa độ' },
    { type: 'image_url', image_url: { url: 'data:image/jpeg;base64,AQID' } },
  ] }] };
  await h.requestStructuredText(input);
  assert.deepEqual(h.calls[0].payload.input[0].content[1], { type: 'input_image', image_url: 'data:image/jpeg;base64,AQID' });
  await assert.rejects(h.requestStructuredText({ ...input, provider: 'motapis', model: 'claude-opus-4-8' }), /Chưa xác minh.*Motapis/);
  assert.equal(h.calls.length, 1);
  assertClean(h);
});

test('KIE vision nhận ảnh 10 MiB đã base64 và chặn tổng nội dung quá 16 MiB trước fetch', async () => {
  const h = harness(() => kie({ text: 'Đã đọc' }));
  const dataUrl = 'data:image/jpeg;base64,' + Buffer.alloc(10 * 1024 * 1024, 1).toString('base64');
  const messages = (url) => [{ role: 'user', content: [
    { type: 'text', text: 'Đọc bảng tọa độ' }, { type: 'image_url', image_url: { url } },
  ] }];
  const result = await h.requestStructuredText({ ...structuredInput, messages: messages(dataUrl) });
  assert.equal(result.text, 'Đã đọc');
  assert.equal(h.calls[0].payload.input[0].content[1].image_url, dataUrl);
  const oversized = 'data:image/jpeg;base64,' + 'A'.repeat(16 * 1024 * 1024);
  await assert.rejects(h.requestStructuredText({ ...structuredInput, messages: messages(oversized) }), /vượt giới hạn/);
  assert.equal(h.calls.length, 1);
  assertClean(h);
});

test('Motapis chỉ chat chữ bằng prompt JSON và vẫn validate schema cục bộ', async () => {
  const h = harness(() => motapis({ text: 'Xin chào' }));
  const result = await h.requestStructuredText({ ...structuredInput, provider: 'motapis', model: 'claude-opus-4-8' });
  assert.equal(result.text, 'Xin chào');
  assert.equal(h.calls[0].url, 'https://motapis.com/v1/chat/completions');
  const payload = h.calls[0].payload;
  assert.equal(payload.model, 'claude-opus-4-8');
  assert.match(payload.messages[0].content, /JSON.*schema/);
  assert.equal(payload.messages[1].content, 'Chào');
  assert.equal(Object.hasOwn(payload, 'response_format'), false);
  assertClean(h);
});

test('Kịch bản AI đúng từng occurrence/thứ tự, nguồn bám cảnh và prompt chống bịa dữ kiện', async () => {
  const h = harness(() => kie({ scenes: entries }));
  const result = await h.generateAiSceneScript(sceneInput);
  assert.deepEqual(JSON.parse(JSON.stringify(result)), entries);
  const payload = h.calls[0].payload;
  const prompt = payload.input[0].content[0].text;
  assert.match(prompt, /pháp lý.*giá.*mặt tiền.*tiếp giáp/s);
  const data = JSON.parse(payload.input[1].content[0].text);
  assert.equal(data.scenes[1].sourceText, 'Chợ A, cách khoảng 400 m.');
  assert.equal(data.scenes[2].durationSeconds, 5);
  assert.deepEqual(payload.text.format.schema.properties.scenes.items.properties.sceneKey.enum, ['intro:0', 'poi:0', 'poi:1']);
  assertClean(h);
});

test('Prompt AI bám thời lượng từng cảnh, giới hạn âm tiết và chỉ đặt CTA ở outro', async () => {
  const input = { ...sceneInput, scenes: [{ name: 'zoomlot', dur: 2 }, { name: 'zoomlot', dur: 12 }, { name: 'outro', dur: 4 }],
    info: { area: '130 m²', size: '5 x 26 m', legal: 'Sổ riêng', agent: 'Văn Anh' } };
  const response = [
    { sceneKey: 'zoomlot:0', text: '130 mét vuông.' },
    { sceneKey: 'zoomlot:1', text: 'Diện tích 130 mét vuông, kích thước 5 x 26 m, pháp lý theo thông tin cung cấp: Sổ riêng.' },
    { sceneKey: 'outro:0', text: 'Liên hệ Văn Anh để tìm hiểu thêm.' },
  ];
  const h = harness(() => kie({ scenes: response }));
  await h.generateAiSceneScript(input);
  const prompt = h.calls[0].payload.input[0].content[0].text;
  assert.match(prompt, /không vượt maxWords.*khoảng trắng/);
  assert.match(prompt, /Chỉ cảnh outro.*liên hệ/);
  assert.match(prompt, /không lặp.*CTA/);
  const { scenes } = JSON.parse(h.calls[0].payload.input[1].content[0].text);
  assert.deepEqual(scenes.map(({ durationSeconds }) => durationSeconds), [2, 12, 4]);
  assert.ok(scenes[0].maxWords < scenes[1].maxWords);
  assert.equal(scenes[0].sourceText, '130 mét vuông.');
  assert.match(scenes[1].sourceText, /Sổ riêng/);
  assert.doesNotMatch(scenes.slice(0, 2).map(({ sourceText }) => sourceText).join(' '), /Liên hệ/);
  const invalid = harness(() => kie({ scenes: [{ ...response[0], text: 'Một lời đọc dài quá nhiều cho cảnh chỉ có hai giây.' }, ...response.slice(1)] }));
  await assert.rejects(invalid.generateAiSceneScript(input), /vượt ngân sách thời lượng.*zoomlot:0/);
  assert.equal(invalid.calls.length, 1);
  assertClean(h);
  assertClean(invalid);
});

test('Tạo lại một cảnh giữ sceneKey và nguồn tiện ích/đường/điểm mốc đúng chỉ số gốc', async () => {
  const base = { ...sceneInput,
    scenes: [{ name: 'intro', dur: 4 }, { name: 'poi', dur: 6 }, { name: 'poi', dur: 6 },
      { name: 'road', dur: 8 }, { name: 'road', dur: 8 }, { name: 'region', dur: 10 }, { name: 'region', dur: 10 },
      { name: 'scan', dur: 10 }, { name: 'infra', dur: 10 }],
    speedKmh: 15, scanRadius: 2400,
    roads: [{ name: 'QL 13', connector: { distance: 100 } }, { name: 'ĐT 743', connector: { distance: 2400 } }],
    landmarks: [{ name: 'Điểm mốc A' }, { name: 'Điểm mốc B', dist: 12000 }],
    infra: [{ name: 'Vành đai 3' }],
  };
  const counts = new Map();
  base.scenes = base.scenes.map((scene) => {
    const index = counts.get(scene.name) || 0;
    counts.set(scene.name, index + 1);
    return { ...scene, sceneKey: `${scene.name}:${index}` };
  });
  const h = harness((url, init) => {
    const data = JSON.parse(JSON.parse(init.body).input[1].content[0].text);
    return kie({ scenes: data.scenes.map(({ sceneKey, sourceText }) => ({ sceneKey, text: sourceText })) });
  });
  const full = await h.generateAiSceneScript(base);
  for (const index of [2, 4, 6, 7, 8]) {
    const subset = await h.generateAiSceneScript({ ...base, scenes: [base.scenes[index]] });
    assert.deepEqual(JSON.parse(JSON.stringify(subset)), [JSON.parse(JSON.stringify(full[index]))]);
  }
  assert.match(full[2].text, /Trường B/);
  assert.match(full[4].text, /ĐT 743/);
  assert.match(full[6].text, /Điểm mốc B/);
  assert.match(full[7].text, /2400 m/);
  assert.match(full[8].text, /Vành đai 3/);
  assertClean(h);
});

test('targetSceneKey chỉ gửi và trả cảnh được chọn, giữ occurrence và mọi dữ kiện từ input đầy đủ', async () => {
  const input = { ...sceneInput, scenes: [
    { name: 'intro', dur: 3 }, { name: 'poi', dur: 6 }, { name: 'poi', dur: 8 },
    { name: 'region', dur: 8 }, { name: 'region', dur: 8 },
  ], landmarks: [{ name: 'Điểm mốc A' }, { name: 'Điểm mốc B', dist: 12000 }] };
  const h = harness((url, init) => {
    const data = JSON.parse(JSON.parse(init.body).input[1].content[0].text);
    return kie({ scenes: data.scenes.map(({ sceneKey, sourceText }) => ({ sceneKey, text: sourceText })) });
  });
  const full = await h.generateAiSceneScript(input);
  for (const [index, targetSceneKey] of [[2, 'poi:1'], [4, 'region:1']]) {
    const rows = await h.generateAiSceneScript({ ...input, targetSceneKey });
    assert.deepEqual(JSON.parse(JSON.stringify(rows)), [JSON.parse(JSON.stringify(full[index]))]);
    const payload = h.calls.at(-1).payload;
    const { scenes } = JSON.parse(payload.input[1].content[0].text);
    assert.equal(scenes.length, 1);
    assert.equal(scenes[0].sceneKey, targetSceneKey);
    assert.equal(scenes[0].durationSeconds, 8);
    assert.deepEqual(payload.text.format.schema.properties.scenes.items.properties.sceneKey.enum, [targetSceneKey]);
    assert.equal(payload.text.format.schema.properties.scenes.minItems, 1);
    assert.equal(payload.text.format.schema.properties.scenes.maxItems, 1);
  }
  assert.match(full[2].text, /Trường B/);
  assert.match(full[4].text, /Điểm mốc B/);
  const keyed = { ...input, scenes: input.scenes.map((scene, i) => ({ ...scene, sceneKey: full[i].sceneKey })) };
  assert.deepEqual(JSON.parse(JSON.stringify(await h.generateAiSceneScript({ ...keyed, targetSceneKey: 'poi:1' }))),
    [JSON.parse(JSON.stringify(full[2]))]);
  for (const targetSceneKey of ['poi:99', '', null, 1, {}]) {
    const before = h.calls.length;
    await assert.rejects(h.generateAiSceneScript({ ...input, targetSceneKey }), /Khóa cảnh.*không tồn tại/);
    assert.equal(h.calls.length, before);
  }
  const invalid = harness(() => kie({ scenes: [entries[1]] }));
  await assert.rejects(invalid.generateAiSceneScript({ ...input, targetSceneKey: 'poi:1' }), /schema|khóa cảnh/);
  assert.equal(invalid.calls.length, 1);
  assertClean(h);
  assertClean(invalid);
});

test('AI giữ lỗi nhà cung cấp khi tạo subset, không trả mẫu giả thành thành công', async () => {
  const h = harness(() => json({ error: { message: 'quota' } }));
  await assert.rejects(h.generateAiSceneScript({ ...sceneInput,
    scenes: [{ name: 'poi', sceneKey: 'poi:1', dur: 4 }] }), /Nhà cung cấp AI báo lỗi/);
  await assert.rejects(h.generateAiSceneScript({ ...sceneInput, targetSceneKey: 'poi:1' }), /Nhà cung cấp AI báo lỗi/);
  assert.equal(h.calls.length, 2);
  const invalid = harness(() => { throw new Error('Không được fetch'); });
  await assert.rejects(invalid.generateAiSceneScript({ ...sceneInput,
    scenes: [{ name: 'poi', sceneKey: 'road:1', dur: 4 }] }), /Khóa cảnh/);
  assert.equal(invalid.calls.length, 0);
  assertClean(h);
  assertClean(invalid);
});

test('AI dùng tốc độ người dùng tự đặt; không đặt thì để null cho số phút theo thời gian thật của tuyến', async () => {
  const h = harness((url, init) => {
    const data = JSON.parse(JSON.parse(init.body).input[1].content[0].text);
    return kie({ scenes: data.scenes.map(({ sceneKey, sourceText }) => ({ sceneKey, text: sourceText })) });
  });
  h.context.poiSub = (poi, speedKmh) => `${poi.route.distance} m · ${speedKmh === null ? 'thật' : Math.round(poi.route.distance / 1000 / speedKmh * 60)} phút`;
  const input = { ...sceneInput, scenes: [{ name: 'intro', dur: 3 }, { name: 'poi', dur: 10 }],
    pois: [{ name: 'Chợ A', route: { distance: 1500, road: true } }], targetSceneKey: 'poi:0' };
  const slow = await h.generateAiSceneScript({ ...input, speedKmh: 15 });
  const normal = await h.generateAiSceneScript(input);
  assert.match(slow[0].text, /1500 m.*6 phút/);
  assert.match(normal[0].text, /1500 m.*thật phút/);
  assertClean(h);
});

test('Kịch bản AI từ chối unknown/duplicate/missing/reordered và thuộc tính thừa', async () => {
  const variants = [
    [entries[0], entries[1]], [entries[0], entries[1], entries[1]], [entries[0], entries[2], entries[1]],
    [entries[0], entries[1], { ...entries[2], sceneKey: 'other:0' }],
    [entries[0], entries[1], { ...entries[2], extra: 'không nhận' }],
  ];
  for (const scenes of variants) {
    const h = harness(() => kie({ scenes }));
    await assert.rejects(h.generateAiSceneScript(sceneInput), /schema|khóa cảnh/);
    assertClean(h);
  }
  const h = harness(() => kie({ scenes: entries, extra: 'không nhận' }));
  await assert.rejects(h.generateAiSceneScript(sceneInput), /schema/);
});

test('Kịch bản AI từ chối text sai kiểu, rỗng, quá dài và vượt tổng giới hạn', async () => {
  for (const text of [null, 12, '', '  ', 'x'.repeat(601)]) {
    const h = harness(() => kie({ scenes: [entries[0], entries[1], { ...entries[2], text }] }));
    await assert.rejects(h.generateAiSceneScript(sceneInput), /schema|trống/);
    assertClean(h);
  }
  const scenes = Array.from({ length: 80 }, () => ({ name: 'poi' }));
  const longEntries = scenes.map((scene, i) => ({ sceneKey: 'poi:' + i, text: 'x'.repeat(400) }));
  const h = harness(() => kie({ scenes: longEntries }));
  await assert.rejects(h.generateAiSceneScript({ ...sceneInput, scenes, pois: [] }), /Tổng độ dài/);
});

test('Structured helper validate schema dùng bởi OCR: nullable, số, mảng, enum và unknown', async () => {
  const schema = { type: 'object', additionalProperties: false, required: ['rows', 'meridian'], properties: {
    rows: { type: 'array', minItems: 1, maxItems: 3, items: { type: 'object', additionalProperties: false,
      required: ['x', 'confidence'], properties: { x: { type: ['number', 'null'], minimum: 0 }, confidence: { type: 'string', enum: ['low', 'high'] } } } },
    meridian: { anyOf: [{ type: 'null' }, { type: 'number', minimum: 100, maximum: 110 }] },
  } };
  const good = { rows: [{ x: null, confidence: 'low' }], meridian: 105.75 };
  const h = harness(() => kie(good));
  assert.deepEqual(JSON.parse(JSON.stringify(await h.requestStructuredText({ ...structuredInput, schema }))), good);
  for (const body of [
    { rows: [], meridian: null }, { rows: [{ x: -1, confidence: 'low' }], meridian: null },
    { rows: [{ x: 1, confidence: 'guess' }], meridian: null }, { ...good, meridian: '105.75' },
    { ...good, meridian: 115 }, { ...good, rows: [{ x: null, confidence: 'low', unknown: true }] },
  ]) {
    const invalid = harness(() => kie(body));
    await assert.rejects(invalid.requestStructuredText({ ...structuredInput, schema }), /schema/);
  }
});

test('OCR dùng schema vn2000_table và giữ nguyên chuỗi tọa độ, nullable, boolean', async () => {
  const schema = {
    type: 'object', additionalProperties: false, required: ['coordinates', 'meridian', 'meridianUncertain'],
    properties: {
      coordinates: { type: 'array', minItems: 3, maxItems: 200, items: {
        type: 'object', additionalProperties: false, required: ['x', 'y', 'uncertain'],
        properties: { x: { type: ['string', 'null'] }, y: { type: ['string', 'null'] }, uncertain: { type: 'boolean' } },
      } },
      meridian: { type: ['string', 'null'] }, meridianUncertain: { type: 'boolean' },
    },
  };
  const coordinates = [
    { x: '1210022,957', y: '605979,2481', uncertain: false },
    { x: '1210017,957', y: '605979,2231', uncertain: false },
    { x: null, y: '605953,2231', uncertain: true },
  ];
  const body = { coordinates, meridian: null, meridianUncertain: true };
  const h = harness(() => kie(body));
  const result = await h.requestStructuredText({ ...structuredInput, schema, schemaName: 'vn2000_table' });
  assert.deepEqual(JSON.parse(JSON.stringify(result)), body);
  assert.equal(h.calls[0].payload.text.format.name, 'vn2000_table');
  for (const changed of [
    { coordinates: coordinates.slice(0, 2) }, { meridianUncertain: 'true' },
    { coordinates: [{ ...coordinates[0], x: 1210022.957 }, ...coordinates.slice(1)] },
  ]) {
    const invalid = harness(() => kie({ ...body, ...changed }));
    await assert.rejects(invalid.requestStructuredText({ ...structuredInput, schema, schemaName: 'vn2000_table' }), /schema/);
  }
  assertClean(h);
});

test('Từ chối JSON lỗi, refusal, response incomplete và body.error không lộ thông điệp key', async () => {
  const variants = [
    () => new Response('{bad'),
    () => kie({ text: 'x' }, { status: 'incomplete' }),
    () => kie({ text: 'x' }, { incomplete_details: { reason: 'max_output_tokens' } }),
    () => json({ status: 'completed', output: [{ type: 'message', role: 'assistant', status: 'completed', content: [{ type: 'refusal', refusal: SECRET }] }] }),
    () => json({ status: 'completed', output: [{ type: 'message', role: 'assistant', status: 'in_progress', content: [] }] }),
    () => json({ code: 500, msg: SECRET }), () => json({ error: { type: 'quota', message: SECRET } }),
    () => kie({ text: 'x' }, { output: [] }),
  ];
  for (const variant of variants) {
    const h = harness(variant);
    await assert.rejects(h.requestStructuredText(structuredInput), (error) => !error.message.includes(SECRET));
    assert.equal(h.calls.length, 1);
    assertClean(h);
  }
  const h = harness(() => motapis({ text: 'x' }, { finish_reason: 'length' }));
  await assert.rejects(h.requestStructuredText({ ...structuredInput, provider: 'motapis', model: 'claude-opus-4-8' }), /hoàn chỉnh/);
});

test('HTTP lỗi không retry, có tiếng Việt cho auth/hạn mức và không phản chiếu key', async () => {
  for (const status of [400, 401, 403, 429, 500]) {
    const h = harness(() => json({ error: SECRET }, status));
    await assert.rejects(h.requestStructuredText(structuredInput), (error) => {
      assert.match(error.message, new RegExp('HTTP ' + status));
      assert.doesNotMatch(error.message, new RegExp(SECRET));
      return true;
    });
    assert.equal(h.calls.length, 1);
    assertClean(h);
  }
  const h = harness(() => { throw new TypeError('network details ' + SECRET); });
  await assert.rejects(h.requestStructuredText(structuredInput), /Không thể kết nối/);
});

test('Không key/provider/model chưa hỗ trợ/schema sai không gửi request', async () => {
  const h = harness(() => { throw new Error('Không được fetch'); });
  for (const input of [{ apiKey: undefined }, { apiKey: '  ' }, { apiKey: 'a\nb' },
    { provider: 'openai' }, { model: 'guessed-model' }, { model: undefined }, { messages: [] },
    { schema: { type: 'object', unsupported: true } }, { schema: { type: 'wrong' } },
    { schemaName: '' }, { schemaName: 'tên schema' }, { schemaName: null }]) {
    await assert.rejects(h.requestStructuredText({ ...structuredInput, ...input }));
  }
  assert.equal(h.calls.length, 0);
  assertClean(h);
});

test('Abort trước request và trong fetch giữ AbortError, dọn timer/listener', async () => {
  const controller = new AbortController();
  controller.abort();
  const h = harness(() => { throw new Error('Không gọi'); });
  await assert.rejects(h.requestStructuredText({ ...structuredInput, signal: controller.signal }), { name: 'AbortError' });
  assert.equal(h.calls.length, 0);
  const active = new AbortController();
  const pending = harness((url, init) => new Promise((resolve, reject) => {
    init.signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')), { once: true });
    queueMicrotask(() => active.abort());
  }));
  await assert.rejects(pending.requestStructuredText({ ...structuredInput, signal: active.signal }), { name: 'AbortError' });
  assertClean(pending, active.signal);
});

test('Timeout và abort bao phủ cả body chưa đọc xong, hủy reader', async () => {
  let canceled = false;
  const h = harness(() => new Response(new ReadableStream({ cancel() { canceled = true; } })), { expire: true });
  const controller = new AbortController();
  await assert.rejects(h.requestStructuredText({ ...structuredInput, signal: controller.signal }), { name: 'TimeoutError' });
  assert.equal(canceled, true);
  assertClean(h, controller.signal);
  let abortBody = false;
  const active = new AbortController();
  const a = harness(() => new Response(new ReadableStream({
    start() { setTimeout(() => active.abort(), 2); }, cancel() { abortBody = true; },
  })));
  await assert.rejects(a.requestStructuredText({ ...structuredInput, signal: active.signal }), { name: 'AbortError' });
  assert.equal(abortBody, true);
  assertClean(a, active.signal);
});

test('Giới hạn body JSON theo content-length lẫn streaming', async () => {
  for (const response of [
    () => new Response('{}', { headers: { 'Content-Length': '2000000' } }),
    () => new Response(new Uint8Array(1024 * 1024 + 1)),
  ]) {
    const h = harness(response);
    await assert.rejects(h.requestStructuredText(structuredInput), /vượt giới hạn/);
    assertClean(h);
  }
});

test('TTS KIE tạo đúng một task, poll cho tới success và tải MP3 không có Bearer', async () => {
  const states = ['waiting', 'queuing', 'generating', 'success'];
  const h = harness((url, init, calls) => {
    if (url.endsWith('createTask')) return json({ code: 200, data: { taskId: 'task/a?b' } });
    if (url.includes('recordInfo')) {
      const state = states.shift();
      return json({ code: 200, data: { taskId: 'task/a?b', state, resultJson: state === 'success' ? JSON.stringify({ resultUrls: ['https://cdn.example.org/voice.mp3'] }) : undefined } });
    }
    return mp3();
  });
  const result = await h.synthesizeSceneVoice(voiceInput);
  assert.equal(result.voice, 'EXAVITQu4vr4xnSDxMaL');
  assert.equal(result.blob.type, 'audio/mpeg');
  assert.equal(result.blob.size, 417);
  assert.deepEqual(Array.from(new Uint8Array(await result.blob.arrayBuffer()).slice(0, 4)), [0xff, 0xfb, 0x90, 0]);
  assert.deepEqual(h.calls[0].payload, { model: 'elevenlabs/text-to-speech-v4', input: {
    text: voiceInput.text, voice: 'EXAVITQu4vr4xnSDxMaL', language_code: 'vi',
  } });
  assert.equal(h.calls[0].url, 'https://api.kie.ai/api/v1/jobs/createTask');
  assert.match(h.calls[1].url, /recordInfo\?taskId=task%2Fa%3Fb$/);
  for (const call of h.calls.slice(0, -1)) assert.equal(call.init.headers.Authorization, 'Bearer ' + SECRET);
  assert.deepEqual(Object.keys(h.calls.at(-1).init.headers), []);
  assert.equal(h.calls.at(-1).init.redirect, 'error');
  assert.ok(h.delays.includes(2000) && h.delays.includes(2250));
  assert.equal(h.calls.filter((call) => call.url.endsWith('createTask')).length, 1);
  assertClean(h);
});

test('Giọng nam dùng Liam và hỗ trợ response parsed đúng docs', async () => {
  const h = harness((url) => url.endsWith('createTask') ? json({ code: 200, data: { taskId: 'a' } }) :
    url.includes('recordInfo') ? json({ code: 200, data: { state: 'success', response: { resultUrls: ['https://cdn.example.org/v.mp3'] } } }) : mp3());
  const result = await h.synthesizeSceneVoice({ ...voiceInput, gender: 'male' });
  assert.equal(result.voice, 'TX3LPaxmHKxFdv7VOQHJ');
  assert.equal(h.calls[0].payload.input.voice, result.voice);
  assertClean(h);
});

test('TTS failCode/failMsg được báo rõ, key được ẩn; không resubmit task khi HTTP/body lỗi', async () => {
  for (const failed of [
    () => json({ code: 429, msg: SECRET }),
    () => json({ code: 200, data: { state: 'fail', failCode: '502', failMsg: 'upstream ' + SECRET } }),
    () => json({ code: 200, data: { state: 'unknown' } }),
    () => json({ code: 200, data: { state: 'success', resultJson: '{bad' } }),
  ]) {
    const h = harness((url) => url.endsWith('createTask') ? json({ code: 200, data: { taskId: 'a' } }) : failed());
    await assert.rejects(h.synthesizeSceneVoice(voiceInput), (error) => !error.message.includes(SECRET));
    assert.equal(h.calls.filter((call) => call.url.endsWith('createTask')).length, 1);
    assertClean(h);
  }
});

test('TTS không nhận URL private/http/credentials hay audio giả, không gửi key đến CDN', async () => {
  for (const url of ['http://cdn.example.org/a.mp3', 'https://localhost/a', 'https://127.0.0.1/a',
    'https://169.254.169.254/a', 'https://[::1]/a', 'https://user:pass@cdn.example.org/a', 'https://service.internal/a']) {
    const h = harness((endpoint) => endpoint.endsWith('createTask') ? json({ code: 200, data: { taskId: 'a' } }) :
      json({ code: 200, data: { state: 'success', resultJson: JSON.stringify({ resultUrls: [url] }) } }));
    await assert.rejects(h.synthesizeSceneVoice(voiceInput), /HTTPS công khai/);
    assert.equal(h.calls.length, 2);
  }
  for (const response of [
    () => new Response('<html>not audio</html>', { headers: { 'Content-Type': 'audio/mpeg' } }),
    () => new Response(new Uint8Array([0xff, 0xfb, 0x90, 0]), { headers: { 'Content-Type': 'audio/mpeg' } }),
    () => new Response('ID3', { headers: { 'Content-Type': 'audio/mpeg' } }),
    () => new Response('error', { headers: { 'Content-Type': 'application/json' } }),
  ]) {
    const h = harness((url) => url.endsWith('createTask') ? json({ code: 200, data: { taskId: 'a' } }) :
      url.includes('recordInfo') ? json({ code: 200, data: { state: 'success', response: { resultUrls: ['https://cdn.example.org/a.mp3'] } } }) : response());
    await assert.rejects(h.synthesizeSceneVoice(voiceInput), /MP3 hợp lệ/);
    assert.deepEqual(Object.keys(h.calls.at(-1).init.headers), []);
    assertClean(h);
  }
});

test('TTS abort polling/timeout không tải file, không tạo task lần hai và dọn listener', async () => {
  const controller = new AbortController();
  const h = harness((url) => {
    queueMicrotask(() => controller.abort());
    return json({ code: 200, data: { taskId: 'a' } });
  });
  await assert.rejects(h.synthesizeSceneVoice({ ...voiceInput, signal: controller.signal }), { name: 'AbortError' });
  assert.equal(h.calls.length, 1);
  assertClean(h, controller.signal);
  const timeout = harness((url) => json(url.endsWith('createTask') ? { code: 200, data: { taskId: 'a' } } : { code: 200, data: { state: 'generating' } }), { expire: true });
  await assert.rejects(timeout.synthesizeSceneVoice(voiceInput), { name: 'TimeoutError' });
  assert.equal(timeout.calls.filter((call) => call.url.endsWith('createTask')).length, 1);
  assertClean(timeout);
});

test('TTS chưa xác minh provider/speed và input lỗi bị chặn trước mọi API trả phí', async () => {
  const h = harness(() => { throw new Error('Không được fetch'); });
  for (const input of [{ provider: 'motapis' }, { model: 'guessed-tts' }, { text: '' }, { text: 'x'.repeat(10001) },
    { gender: 'other' }, { speed: 1.2 }, { speed: NaN }, { apiKey: '' }]) {
    await assert.rejects(h.synthesizeSceneVoice({ ...voiceInput, ...input }));
  }
  assert.equal(h.calls.length, 0);
  assertClean(h);
});

test('Khóa chỉ ở Authorization trong RAM, không persist/log/query hoặc trả trong output', async () => {
  const h = harness(() => kie({ scenes: entries }));
  const result = await h.generateAiSceneScript(sceneInput);
  for (const call of h.calls) {
    assert.equal(call.init.headers.Authorization, 'Bearer ' + SECRET);
    assert.equal(call.url.includes(SECRET), false);
    assert.equal(call.init.body.includes(SECRET), false);
  }
  assert.equal(JSON.stringify(result).includes(SECRET), false);
  for (const value of Object.values(h.context)) assert.notEqual(value, SECRET);
  assertClean(h);
});
