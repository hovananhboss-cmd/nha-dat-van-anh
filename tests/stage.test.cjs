const assert = require('node:assert/strict');
const { readFile } = require('node:fs/promises');
const path = require('node:path');
const { test } = require('node:test');

const styles = {
  satellite: makeStyle('Vệ tinh'),
  night: makeStyle('Đêm'),
};

function makeStyle(name) {
  return {
    version: 8,
    name,
    transition: { duration: 300, delay: 20 },
    sources: {
      base: { type: 'vector', url: 'https://example.test/tiles.json', attribution: '© Ghi công kiểm thử' },
    },
    layers: [
      {
        id: 'transportation-name',
        type: 'symbol',
        source: 'base',
        'source-layer': 'transportation_name',
        paint: {
          'text-opacity': 0.8,
          'text-opacity-transition': { duration: 450, delay: 40 },
        },
      },
      { id: 'poi-shop', type: 'symbol', source: 'base', 'source-layer': 'poi' },
    ],
  };
}

class MockMap {
  constructor(options) {
    this.options = options;
    this.handlers = new Map();
    this.style = { version: 8, sources: {}, layers: [] };
    this.sources = {};
    this.setStyleCalls = [];
    this.hasLoaded = false;
  }

  on(name, callback) {
    const listeners = this.handlers.get(name) || [];
    listeners.push(callback);
    this.handlers.set(name, listeners);
  }

  once(name, callback) {
    const listener = (...args) => {
      this.handlers.set(name, (this.handlers.get(name) || []).filter((fn) => fn !== listener));
      callback(...args);
    };
    this.on(name, listener);
  }

  emit(name, ...args) {
    for (const listener of [...(this.handlers.get(name) || [])]) listener(...args);
  }

  setStyle(style, options) {
    const transformed = options.transformStyle(this.style, structuredClone(style));
    this.setStyleCalls.push({ style, options, transformed });
    this.style = transformed;
    this.sources = {};
    this.emit('style.load');
    if (!this.hasLoaded) {
      this.hasLoaded = true;
      this.emit('load');
    }
    return this;
  }

  getStyle() { return this.style; }
  getLayer(id) { return this.style.layers.find((layer) => layer.id === id); }
  getSource(id) { return this.sources[id]; }

  addSource(id, source) {
    this.style.sources[id] = source;
    this.sources[id] = { data: source.data, setData(data) { this.data = data; } };
  }

  addLayer(layer) { this.style.layers.push(layer); }

  setLayoutProperty(id, name, value) {
    const layer = this.getLayer(id);
    layer.layout = { ...layer.layout, [name]: value };
  }

  setPaintProperty() {}
  triggerRepaint() {}
}

const stageModule = readFile(path.join(__dirname, '..', 'js', 'stage.js'), 'utf8').then((source) => {
  const imports = "import { CUSTOM_STYLES, ARTISTIC_THEMES } from './mapstyles.js';";
  const stubs = `const CUSTOM_STYLES = { satellite: () => globalThis.__stageTestStyles.satellite, night: () => globalThis.__stageTestStyles.night };\nconst ARTISTIC_THEMES = {};`;
  assert.ok(source.includes(imports), 'stage.js giữ import MapLibre styles cần được mock');
  globalThis.__stageTestStyles = styles;
  globalThis.maplibregl = { Map: MockMap };
  globalThis.window = { devicePixelRatio: 1 };
  return import(`data:text/javascript;base64,${Buffer.from(source.replace(imports, stubs)).toString('base64')}`);
});

test('Tắt paint transition khi khởi tạo và đổi style, giữ lớp, nhãn, nguồn và ghi công', async () => {
  const { Stage } = await stageModule;
  const stage = new Stage({ id: 'stage' });
  await stage.init('satellite', [106, 10]);

  assert.equal(stage.map.options.style, undefined, 'style ban đầu đi qua transformStyle trước khi nạp');
  assert.equal(stage.map.options.fadeDuration, 0, 'không đổi thiết lập fade hiện có của MapLibre');
  assert.equal(stage.map.options.attributionControl, false);
  assert.equal(stage.map.setStyleCalls.length, 1);
  assertStyleTransitionsDisabled(stage.map.setStyleCalls[0].transformed);
  assertBaseStyleRetained(stage.map, 'Vệ tinh');
  assert.deepEqual(stage.labelIds, ['transportation-name']);
  assert.equal(stage.map.getLayer('poi-shop').layout.visibility, 'none');

  await stage.setStyle('night');

  assert.equal(stage.map.setStyleCalls.length, 2);
  assert.equal(stage.map.setStyleCalls[1].options.diff, false);
  assertStyleTransitionsDisabled(stage.map.setStyleCalls[1].transformed);
  assertBaseStyleRetained(stage.map, 'Đêm');
  assert.deepEqual(stage.labelIds, ['transportation-name']);
  assert.equal((stage.map.getLayer('transportation-name').layout || {}).visibility, undefined);
});

test('Đồng bộ geometry chính xác cả khi cache key cùng progress lượng tử hóa', async () => {
  const { Stage } = await stageModule;
  const stage = new Stage({ id: 'stage' });
  await stage.init('satellite', [106, 10]);
  const source = stage.map.getSource('va-routes');
  const progressState = (progress) => ({
    routesKey: `road-1-${Math.round(progress * 240)}`,
    routes: {
      type: 'FeatureCollection',
      features: [{ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: [[0, 0], [progress, 1]] } }],
    },
  });
  const first = progressState(0.5001);
  const seek = progressState(0.5002);
  assert.equal(first.routesKey, seek.routesKey, 'hai progress dùng cùng cache key lượng tử');

  stage.apply(first);
  stage.apply(seek);
  assert.deepEqual(source.data, seek.routes, 'cùng cache key nhưng geometry mới vẫn được đưa vào source');

  stage.apply(progressState(0.8));
  stage.apply(seek);
  assert.deepEqual(source.data, seek.routes, 'seek ngược về cùng thời điểm luôn khôi phục cùng geometry');
});

function assertStyleTransitionsDisabled(style) {
  assert.deepEqual(style.transition, { duration: 0, delay: 0 });
  const label = style.layers.find((layer) => layer.id === 'transportation-name');
  assert.deepEqual(label.paint['text-opacity-transition'], { duration: 0, delay: 0 });
  assert.equal(label.paint['text-opacity'], 0.8);
}

function assertBaseStyleRetained(map, name) {
  const style = map.getStyle();
  assert.equal(style.name, name);
  assert.equal(style.sources.base.attribution, '© Ghi công kiểm thử');
  assert.ok(style.layers.some((layer) => layer.id === 'transportation-name'));
  assert.ok(style.layers.some((layer) => layer.id === 'va-plot-line'));
  assert.ok(style.layers.some((layer) => layer.id === 'poi-shop'));
}
