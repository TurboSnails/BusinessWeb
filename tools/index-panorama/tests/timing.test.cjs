const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const timing = require('../timing.js');

function prices(values) {
  return values.map((value, i) => [new Date(Date.UTC(2020, 0, i + 1)).toISOString().slice(0, 10), value]);
}

test('a nine requires nine successive four-bar comparisons and emits once per streak', () => {
  const rising = prices(Array.from({ length: 22 }, (_, i) => 100 + i));
  const falling = prices(Array.from({ length: 22 }, (_, i) => 100 - i));
  assert.deepEqual(timing.events(rising), [{ date: rising[12][0], close: 112, kind: 'top-nine' }]);
  assert.deepEqual(timing.events(falling), [{ date: falling[12][0], close: 88, kind: 'bottom-nine' }]);
  assert.deepEqual(timing.events(rising.slice(0, 12)), []);
});

test('a close equal to the four-bar comparator resets the count', () => {
  const series = prices([1, 2, 3, 4, 5, 6, 7, 8, 5, 9, 10, 11, 12, 13, 14, 15, 16, 17]);
  assert.deepEqual(timing.events(series), [{ date: series[17][0], close: 17, kind: 'top-nine' }]);
});

// fetch_data.py 生成的数据包开头带一行注释，解析时从 window.PANO_DATA= 处开始取 JSON
const bundlePath = path.join(__dirname, '../data-bundle.js');
test('known close has a same-direction passivated nine on all three indices', { skip: !fs.existsSync(bundlePath) }, () => {
  const source = fs.readFileSync(bundlePath, 'utf8').trim();
  const bundle = JSON.parse(source.slice(source.indexOf('window.PANO_DATA=') + 'window.PANO_DATA='.length, -1));
  for (const code of ['000001.SH', '399001.SZ', '000905.SH']) {
    const series = bundle.indices.find(s => s.code === code);
    const closes = series.d.map((date, i) => [date, series.price[i]]).filter(point => point[1] > 0);
    const date = '2026-11-25';
    const through = closes.findIndex(point => point[0] === date);
    if (through < 0) continue;
    const full = timing.events(closes).filter(event => event.date <= date);
    assert.deepEqual(timing.events(closes.slice(0, through + 1)), full);
    const nine = full.filter(event => event.date === date && event.kind.endsWith('nine'));
    assert.deepEqual(nine, [{ date, close: closes[through][1], kind: 'bottom-blunt-nine' }], code);
  }
});

test('four-index resonance is date-aligned, direction-specific and skips missing closes', { skip: !fs.existsSync(bundlePath) }, () => {
  const source = fs.readFileSync(bundlePath, 'utf8').trim();
  const bundle = JSON.parse(source.slice(source.indexOf('window.PANO_DATA=') + 'window.PANO_DATA='.length, -1));
  const pricesByCode = Object.fromEntries(timing.resonanceCodes.map(code => {
    const series = bundle.indices.find(s => s.code === code);
    const points = series.d.map((date, i) => [date, series.price[i]]).filter(point => point[1] > 0);
    return [code, points];
  }));
  const resonance = timing.resonance(pricesByCode);
  const fourDate = '2026-01-06';
  const comboDate = '2026-11-25';
  assert.deepEqual(resonance.find(day => day.date === fourDate)?.groups, [
    { side: 'top', kind: 'blunt', codes: timing.resonanceCodes, mark: true }
  ]);
  assert.deepEqual(resonance.find(day => day.date === comboDate)?.groups.find(g => g.kind === 'blunt-nine'), {
    side: 'bottom', kind: 'blunt-nine', codes: ['000001.SH', '399001.SZ'], mark: true
  });
  const prefix = Object.fromEntries(Object.entries(pricesByCode).map(([code, prices]) => [
    code, prices.filter(point => point[0] <= comboDate)
  ]));
  assert.deepEqual(timing.resonance(prefix), resonance.filter(day => day.date <= comboDate));
  prefix['000688.SH'] = prefix['000688.SH'].filter(point => point[0] !== fourDate);
  assert.ok(!timing.resonance(prefix).some(day => day.date === fourDate));
});
