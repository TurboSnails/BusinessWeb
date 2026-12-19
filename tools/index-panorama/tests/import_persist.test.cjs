// 导入 CSV 本机保存：重放顺序、同名替换、校验失败跳过、存储不可用降级、IndexedDB 适配层
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const A = require(path.join(__dirname, '..', 'app.js'));

const H = 'code,name,date,pb';
const base = [{ code: '399673.SZ', name: '创业板50', category: '宽基谱系', sources: { pb: { label: '国证指数' } }, warnings: [],
  d: ['2026-12-10', '2026-12-11'], price: [2300, 2274], chg: [null, -1.1], pe: [20, 19.8], pb: [null, 3.7], dy: [null, null],
  mcap: [null, null], amt: [1, 2], turn: [null, null], eps: [null, null], roe: [null, null], bps: [null, null], volume: [1, 2], np: [null, null] }];
const snapshot = JSON.stringify(base);
const csv = (rows) => H + '\n' + rows.map((r) => r.join(',')).join('\n') + '\n';

test('按保存顺序重放：后一个文件的 PB 整列替换前一个；PE/点位不动；原列表不被修改', () => {
  const entries = [
    { name: 'a.csv', savedAt: '2026-12-14T10:00:00Z', text: csv([['399673.SZ', '创业板50', '2026-12-10', '3.6'], ['399673.SZ', '创业板50', '2026-12-11', '3.68']]) },
    { name: 'b.csv', savedAt: '2026-12-14T11:00:00Z', text: csv([['399673.SZ', '创业板50', '2026-12-11', '3.5']]) },
  ];
  const r = A.replayImports(base, entries, '2026-12-11');
  const s = r.list[0];
  assert.deepEqual(s.pb, [null, 3.5]);
  assert.deepEqual(s.pe, [20, 19.8]);
  assert.deepEqual(s.price, [2300, 2274]);
  assert.match(s.sources.pb.label, /用户导入CSV（本机）：b\.csv/);
  assert.deepEqual(r.applied.map((x) => x.name), ['a.csv', 'b.csv']);
  assert.deepEqual(Object.keys(r.importedCodes), ['399673.SZ']);
  assert.equal(r.anchor, '2026-12-11');
  assert.equal(JSON.stringify(base), snapshot);
});

test('重放时某个文件校验不通过：跳过并给出原因，其余文件照常套用', () => {
  const entries = [
    { name: 'bad.csv', savedAt: 't1', text: 'code,name,date,pb\n399673.SZ,创业板50,2026-13-01,3.1\n' },
    { name: 'empty.csv', savedAt: 't2', text: '' },
    { name: 'good.csv', savedAt: 't3', text: csv([['399673.SZ', '创业板50', '2026-12-10', '3.6']]) },
  ];
  const r = A.replayImports(base, entries, '2026-12-11');
  assert.deepEqual(r.skipped.map((x) => x.name), ['bad.csv', 'empty.csv']);
  assert.match(r.skipped[0].errors[0], /date/);
  assert.deepEqual(r.applied.map((x) => x.name), ['good.csv']);
  assert.deepEqual(r.list[0].pb, [3.6, null]);
});

test('没有保存的文件：原样返回', () => {
  const r = A.replayImports(base, [], '2026-12-11');
  assert.equal(r.list, base);
  assert.deepEqual(r.applied, []);
  assert.deepEqual(r.skipped, []);
});

// 内存版后端：只实现 getAll/put/clear 三个原语
function memBackend() {
  const rows = new Map();
  return {
    rows,
    getAll: () => Promise.resolve([...rows.values()].map((e) => ({ ...e }))),
    put: (e) => { rows.set(e.name, { ...e }); return Promise.resolve(); },
    clear: () => { rows.clear(); return Promise.resolve(); },
  };
}

test('仓库：按保存顺序列出；同名再次保存替换旧条目并排到最后；清除', async () => {
  const be = memBackend();
  const st = A.createImportStore(be);
  assert.equal(st.available, true);
  await st.save('a.csv', 'A1', '2026-12-14T01:00:00Z');
  await st.save('b.csv', 'B1', '2026-12-14T02:00:00Z');
  await st.save('a.csv', 'A2', '2026-12-14T03:00:00Z');
  const list = await st.list();
  assert.deepEqual(list.map((e) => [e.name, e.text]), [['b.csv', 'B1'], ['a.csv', 'A2']]);
  assert.equal(be.rows.size, 2);
  be.rows.set('junk', { name: 'junk' }); // 结构不对的条目被忽略
  assert.equal((await st.list()).length, 2);
  await st.clear();
  assert.deepEqual(await st.list(), []);
});

test('浏览器不支持本机保存：list 为空、save 拒绝并说明原因、clear 不报错', async () => {
  const st = A.createImportStore(null);
  assert.equal(st.available, false);
  assert.deepEqual(await st.list(), []);
  await assert.rejects(st.save('a.csv', 'x'), /IndexedDB 不可用/);
  await st.clear();
});

// 最小的假 IndexedDB：只覆盖适配层用到的 API（open/upgrade/transaction/objectStore/getAll/put/clear）
function fakeIDB(opts = {}) {
  const stores = Object.create(null);
  const later = (fn) => setTimeout(fn, 0);
  function makeDb() {
    return {
      objectStoreNames: { contains: (n) => n in stores },
      createObjectStore(n, o) { stores[n] = { keyPath: o.keyPath, rows: new Map() }; },
      close() {},
      transaction(n, mode) {
        const s = stores[n];
        const tx = {};
        const finish = () => later(() => (tx.error ? tx.onerror && tx.onerror() : tx.oncomplete && tx.oncomplete()));
        tx.objectStore = () => ({
          getAll() { const r = {}; later(() => { r.result = [...s.rows.values()].map((x) => structuredClone(x)); r.onsuccess && r.onsuccess(); finish(); }); return r; },
          put(v) {
            if (mode !== 'readwrite') throw new Error('ReadOnlyError');
            const r = {};
            later(() => {
              if (opts.failPut) { const e = new Error('quota'); e.name = 'QuotaExceededError'; tx.error = e; }
              else s.rows.set(v[s.keyPath], structuredClone(v));
              finish();
            });
            return r;
          },
          clear() { const r = {}; later(() => { s.rows.clear(); finish(); }); return r; },
        });
        return tx;
      },
    };
  }
  return {
    stores,
    open(name, version) {
      const req = {};
      later(() => {
        if (opts.failOpen) { req.error = new Error('denied'); req.onerror && req.onerror(); return; }
        req.result = makeDb();
        if (!req.result.objectStoreNames.contains('files')) req.onupgradeneeded && req.onupgradeneeded();
        req.onsuccess && req.onsuccess();
      });
      return req;
    },
  };
}

test('IndexedDB 适配层：建表、写入、按顺序读出、同名替换、清除', async () => {
  const idb = fakeIDB();
  const st = A.createImportStore(A.idbBackend(idb));
  await st.save('x.csv', 'X1', 't1');
  await st.save('y.csv', 'Y1', 't2');
  await st.save('x.csv', 'X2', 't3');
  assert.equal(idb.stores.files.keyPath, 'name');
  assert.deepEqual((await st.list()).map((e) => [e.name, e.text, e.seq]), [['y.csv', 'Y1', 2], ['x.csv', 'X2', 3]]);
  await st.clear();
  assert.deepEqual(await st.list(), []);
});

test('IndexedDB 打不开或写入失败：Promise 拒绝而不是抛同步异常（页面据此提示「未能保存到本机」）', async () => {
  const st1 = A.createImportStore(A.idbBackend(fakeIDB({ failOpen: true })));
  await assert.rejects(st1.list(), /denied/);
  await assert.rejects(st1.save('a.csv', 'x'), /denied/);
  const st2 = A.createImportStore(A.idbBackend(fakeIDB({ failPut: true })));
  await assert.rejects(st2.save('a.csv', 'x'), (e) => e.name === 'QuotaExceededError');
  const st3 = A.createImportStore(A.idbBackend({ open() { throw new Error('SecurityError'); } }));
  await assert.rejects(st3.list(), /SecurityError/);
});
