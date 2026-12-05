// 数据包无损压缩（bundle-pack.js）：往返一致、浏览器加载方式、真实数据包体积。
// 发布到站点的 data-bundle.js 是压缩格式（Cloudflare Pages 单文件上限 25 MiB）；源目录与 Python 管线仍用原格式。
// 下列序列是测试 fixture（合成值），只存在于本测试。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const DIR = path.join(__dirname, '..');
const P = require('../bundle-pack.js');

const FIELDS = ['price', 'chg', 'pe', 'pb', 'dy', 'mcap', 'amt', 'turn', 'eps', 'roe', 'bps', 'volume', 'np'];
function fixture() {
  const d = ['2025-12-30', '2025-12-31', '2026-01-05', '2026-01-06', '2026-02-16'];
  const s = { code: 'T1.SH', name: '测试', category: '核心宽基', sources: { pe: { label: 'x' } }, warnings: ['a', 'b', 'c', 'd', 'e'], d };
  for (const f of FIELDS) s[f] = d.map(() => null);
  s.price = [1.5, 2, 3.25, 4, 5];
  s.pe = [null, 12.5, null, 13, null];      // 首尾与中间缺失
  s.amt = [null, null, null, null, 9];      // 只有末值
  s.extra = [1, 2, 3, 4, 5];                // 未知数组字段：原样保留
  const one = { code: 'T2.SH', name: '单日', d: ['2026-01-06'], warnings: [] };
  for (const f of FIELDS) one[f] = [null];
  one.price = [100];
  return { schemaVersion: 1, asOf: '2026-02-16', generatedAt: 'x', warnings: [], indices: [s, one] };
}

test('往返一致：首尾/中间缺失、整列全空、跨年与长假间隔、单日指数、非字段数组', () => {
  const D = fixture();
  const packed = P.pack(D);
  assert.deepEqual(P.unpack(packed), D);
  assert.deepEqual(P.unpack(JSON.parse(JSON.stringify(packed))), D, '经过 JSON 序列化后仍一致');
  assert.equal(packed.packed, 1);
  assert.equal(packed.indices[0].bps, undefined, '整列全空的字段不逐日写 null');
});

test('日期不是严格升序或不是 ISO 时拒绝压缩，不产生错误数据', () => {
  const bad = fixture(); bad.indices[0].d[2] = '2025-12-31';
  assert.throws(() => P.pack(bad), /升序/);
  const bad2 = fixture(); bad2.indices[0].d[0] = '2025/12/30';
  assert.throws(() => P.pack(bad2), /ISO/);
});

test('浏览器加载：先加载 bundle-pack.js，再执行压缩文本，得到原数据', () => {
  const D = fixture();
  const win = {}; win.window = win; vm.createContext(win);
  vm.runInContext(fs.readFileSync(path.join(DIR, 'bundle-pack.js'), 'utf8'), win);
  vm.runInContext(P.packedText(D), win);
  assert.deepEqual(JSON.parse(JSON.stringify(win.PANO_DATA)), D);
  assert.match(P.packedText(D), /^window\.PANO_DATA=PanoPack\.unpack\(/);
});

const REAL = path.join(DIR, 'data-bundle.js');
test('真实数据包：往返一致，压缩后小于 Cloudflare Pages 单文件上限 25 MiB', { skip: !fs.existsSync(REAL) && '缺 data-bundle.js' }, () => {
  const c = { window: {} }; vm.createContext(c);
  vm.runInContext(fs.readFileSync(REAL, 'utf8'), c);
  const D = JSON.parse(JSON.stringify(c.window.PANO_DATA));
  assert.deepEqual(P.unpack(JSON.parse(JSON.stringify(P.pack(D)))), D);
  assert.ok(Buffer.byteLength(P.packedText(D)) < 25 * 1024 * 1024);
});
