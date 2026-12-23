import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  START_MONTH, ZERO_SHA, checkDue, decide, e2pD, inputsFromFrozen, lastCalTradingDay, loadFrozen, monthData, parseLedger, prevTier, sha256, summarizeLedger, ym,
} from './erp-forward-record.mjs';
import { buildFrozenWindow, serialize } from './research/erp-forward/build-frozen-window.mjs';

const fr = loadFrozen();
const SCRIPT = fileURLToPath(new URL('./erp-forward-record.mjs', import.meta.url));

/** 冻结摘录 + 合成的 2026-11 起月末数据（不含任何真实的未来数据）。
 * 合成的 2026-11-30 值模拟 12 月下载时上游已有的 11 月月末数据；按 CLARIFY-2 它不得进入窗口或 prev_tier。 */
function inputsWith({ lg = {}, em = [], cs = [], sina = [], fail = [], novLg = 12.9 } = {}) {
  const base = inputsFromFrozen(fr);
  const lgRows = base.lg.rows.filter((r) => ym(r[0]) <= '2026-10');
  const NOV = { lg: ['2026-11-30', novLg], em: [['2026-11-27', 1.5972], ['2026-11-30', 1.6]], cs: [['2026-11-30', 13.3]] };
  const months = { '2026-11': NOV.lg, ...lg };
  for (const [, row] of Object.entries(months).sort()) if (row) lgRows.push(row);
  const inputs = {
    lg: { ok: true, rows: lgRows },
    em: { ok: true, rows: [...base.em.rows.filter((r) => ym(r[0]) <= '2026-10'), ...NOV.em, ...em] },
    csindex: { ok: true, rows: [...base.csindex.rows.filter((r) => ym(r[0]) <= '2026-10'), ...NOV.cs, ...cs] },
    sina: { ok: true, rows: [...base.sina.rows, ['2026-11', 4.0, 7.0], ['2026-12', 4.3, 6.9], ['2027-01', 4.6, 6.8], ['2027-02', 4.1, 7.0], ...sina] },
  };
  for (const k of fail) inputs[k] = { ok: false, error: 'HTTP 403', rows: [] };
  return inputs;
}
const DEC = { lg: { '2026-12': ['2026-12-31', 12.5] }, em: [['2026-12-31', 1.62]], cs: [['2026-12-31', 13.0]] };
const at = (iso) => new Date(iso);
const appendAll = (text, res) => text + res.lines.map((l) => `${l}\n`).join('');

test('交易日历：2026-12 月末交易日为 12-31，下一交易日跳过 2027-01-01 元旦', () => {
  assert.equal(lastCalTradingDay('2026-12'), '2026-12-31');
  assert.equal(lastCalTradingDay('2026-11'), '2026-11-30');
  assert.equal(lastCalTradingDay('2026-10'), '2026-10-30');
});

test('上线前自检：2026-10 回放（冻结快照）z 与历史实现一致、档位 0.75，且不写任何行', () => {
  const res = decide({ inputs: inputsFromFrozen(fr), fr, now: at('2026-10-30T12:00:00Z'), decisionMonth: '2026-10' });
  assert.equal(res.status, 'replay');
  assert.equal(res.lines.length, 0);
  assert.ok(Math.abs(res.row.z - 0.5775027727484648) <= 1e-9); // replication/run.mjs 与 run.py 信号段（0.5775027727484676）
  assert.equal(res.row.tier, 0.75);
  assert.equal(res.row.pe_source, 'legulegu:2026-10-30');
});

test('2026-12 之前不写：月末前无事可做；CLI 拒绝非 dry-run 的历史月份；记录文件里早于 2026-12 的行判为校验失败', () => {
  const r = decide({ inputs: inputsWith(DEC), fr, now: at('2026-12-30T12:00:00Z') });
  assert.equal(r.status, 'not-due'); assert.equal(r.lines.length, 0);
  const cli = spawnSync(process.execPath, [SCRIPT, '--decision-month', '2026-10', '--inputs-from-frozen', '--ledger', '/dev/null'], { encoding: 'utf8' });
  assert.equal(cli.status, 2); assert.match(cli.stderr, /只允许 --dry-run/);
  const early = `${JSON.stringify({ decision_date: '2026-11-30', tier: 0.75, prev_tier: 0.75, prev_sha256: ZERO_SHA })}\n`;
  assert.equal(decide({ ledgerText: early, inputs: inputsWith(DEC), fr, now: at('2026-12-31T12:00:00Z') }).status, 'chain-failed');
});

test('首行 prev_tier：2026-11 只用冻结快照（11-27 值）计算，与历史实现的 2026-11 z 一致（CLARIFY-2）', () => {
  const p = prevTier({ fr, inputs: inputsWith(), rowsByMonth: new Map() });
  assert.ok(Math.abs(p.z - -0.09285451927130077) <= 1e-9); // replication/run.mjs 的 2026-11（同一快照）
  assert.equal(p.tier, 0.75);
});

test('按时写入首行：哈希链从 64 个 0 开始，含 prev_tier、不含字段表以外的 prev_* 字段；同一决策月重复运行不重复写（幂等）', () => {
  const now = at('2026-12-31T12:00:00Z');
  const r1 = decide({ inputs: inputsWith(DEC), fr, now });
  assert.equal(r1.status, 'written'); assert.equal(r1.lines.length, 1);
  const row = JSON.parse(r1.lines[0]);
  assert.equal(row.prev_sha256, ZERO_SHA);
  assert.equal(row.decision_date, '2026-12-31');
  assert.equal(row.late, undefined);
  assert.equal(row.pe_source, 'legulegu:2026-12-31');
  assert.equal(row.y10_source, 'eastmoney:2026-12-31');
  assert.ok([0.5, 0.75, 1].includes(row.tier) && [0.5, 0.75, 1].includes(row.prev_tier));
  assert.equal(row.prev_tier, 0.75);
  assert.deepEqual(Object.keys(row).filter((k) => k.startsWith('prev_')).sort(), ['prev_sha256', 'prev_tier']);
  assert.deepEqual(Object.keys(row), ['decision_date', 'written_at', 'pe_lg', 'pe_csindex', 'pe_source', 'y10', 'y10_source', 'erp', 'z', 'tier', 'ey_z', 'm1_yoy', 'm2_yoy', 'sc_stat_month', 'tier_e2p', 'prev_tier', 'prev_sha256']);
  assert.equal(row.sc_stat_month, '2026-11');
  for (const k of ['decision_date', 'written_at', 'pe_lg', 'pe_csindex', 'pe_source', 'y10', 'y10_source', 'erp', 'z', 'tier', 'ey_z', 'm1_yoy', 'm2_yoy', 'sc_stat_month', 'tier_e2p', 'prev_sha256', 'prev_tier']) assert.ok(k in row, k);
  const text = appendAll('', r1);
  assert.equal(parseLedger(text).rows.length, 1);
  const r2 = decide({ ledgerText: text, inputs: inputsWith(DEC), fr, now: at('2026-12-31T15:00:00Z') });
  assert.equal(r2.lines.length, 0); assert.equal(r2.status, 'not-due');
  const r3 = decide({ ledgerText: text, inputs: inputsWith(DEC), fr, now: at('2027-01-04T12:00:00Z') });
  assert.equal(r3.lines.length, 0);
});

test('z 窗口：2026-11 用冻结快照的 11-27 值，下载到的 11-30 值不进入窗口（CLARIFY-2）', () => {
  const dec = decide({ inputs: inputsWith(DEC), fr, now: at('2026-12-31T12:00:00Z') });
  const text = appendAll('', dec); const first = JSON.parse(dec.lines[0]);
  // 独立重算 2026-12 的 z：2022-01..2026-10 冻结 + 2026-11 月末 + 当月
  const prior = [];
  for (let m = '2022-01'; m <= '2026-10'; m = ym(new Date(Date.UTC(+m.slice(0, 4), +m.slice(5), 1)).toISOString())) prior.push(100 / fr.lg.get(m).v - fr.y10.get(m).v);
  prior.push(100 / fr.lg.get('2026-11').v - fr.y10.get('2026-11').v);
  assert.equal(fr.lg.get('2026-11').date, '2026-11-27');
  const cur = 100 / 12.5 - 1.62; const w = [...prior, cur];
  const mu = w.reduce((s, x) => s + x, 0) / w.length; const sdv = Math.sqrt(w.reduce((s, x) => s + (x - mu) ** 2, 0) / (w.length - 1));
  assert.equal(prior.length, 59);
  assert.ok(Math.abs(first.z - (cur - mu) / sdv) < 1e-12);
  const jan = decide({ ledgerText: text, inputs: inputsWith({ lg: { ...DEC.lg, '2027-01': ['2027-01-29', 12.0] }, em: [...DEC.em, ['2027-01-29', 1.65]], cs: [...DEC.cs, ['2027-01-29', 12.6]] }), fr, now: at('2027-01-29T12:00:00Z') });
  assert.equal(jan.status, 'written');
  const j = JSON.parse(jan.lines[0]);
  assert.equal(j.prev_sha256, sha256(dec.lines[0]));
  assert.equal(j.prev_tier, undefined);
  // 上游 11 月月末值变了，12 月与 1 月的 z、首行 prev_tier 都不变
  const dec2 = decide({ inputs: inputsWith({ ...DEC, novLg: 20 }), fr, now: at('2026-12-31T12:00:00Z') });
  const first2 = JSON.parse(dec2.lines[0]);
  assert.equal(first2.z, first.z); assert.equal(first2.prev_tier, first.prev_tier);
});

test('等待与源切换：乐咕当晚未更新时等待；开盘前最后一次尝试改用中证官网并注明', () => {
  const stale = { lg: { '2026-12': ['2026-12-30', 12.6] }, em: DEC.em, cs: DEC.cs };
  const w = decide({ inputs: inputsWith(stale), fr, now: at('2026-12-31T12:00:00Z') });
  assert.equal(w.status, 'waiting'); assert.equal(w.alarm, false); assert.equal(w.lines.length, 0);
  const s = decide({ inputs: inputsWith(stale), fr, now: at('2026-12-31T22:30:00Z') });
  assert.equal(s.status, 'written');
  const row = JSON.parse(s.lines[0]);
  assert.equal(row.pe_lg, null); assert.equal(row.pe_csindex, 13.0);
  assert.match(row.pe_source, /^csindex:2026-12-31/);
  assert.equal(row.ey_z, null);
  assert.equal(row.late, undefined);
});

test('乐咕恢复后：切换月的乐咕值用重新下载的该月值补进后续窗口，不改已写入行', () => {
  const stale = { lg: { '2026-12': ['2026-12-30', 12.6] }, em: DEC.em, cs: DEC.cs };
  const dec = decide({ inputs: inputsWith(stale), fr, now: at('2026-12-31T22:30:00Z') });
  const text = appendAll('', dec);
  const janIn = (decLg) => inputsWith({ lg: { '2026-12': decLg, '2027-01': ['2027-01-29', 12.0] }, em: [...DEC.em, ['2027-01-29', 1.65]], cs: [...DEC.cs, ['2027-01-29', 12.6]] });
  const a = JSON.parse(decide({ ledgerText: text, inputs: janIn(['2026-12-31', 12.5]), fr, now: at('2027-01-29T12:00:00Z') }).lines[0]);
  const b = JSON.parse(decide({ ledgerText: text, inputs: janIn(['2026-12-31', 14.0]), fr, now: at('2027-01-29T12:00:00Z') }).lines[0]);
  assert.equal(a.pe_source, 'legulegu:2027-01-29');
  assert.notEqual(a.z, b.z); // 2026-12 的乐咕值来自恢复当月的下载
  assert.equal(parseLedger(text).rows[0].pe_lg, null); // 已写入行不变
});

test('补写：过了下一交易日开盘才取得数据 → late: true；期间未取得数据 → overdue 告警但不写', () => {
  const noDec = inputsWith({ em: [['2027-01-04', 1.61]], cs: [['2027-01-04', 13.1]] }); // 12 月数据缺，1 月已开始
  const o = decide({ inputs: noDec, fr, now: at('2027-01-04T12:00:00Z') });
  assert.equal(o.status, 'overdue'); assert.equal(o.alarm, true); assert.equal(o.lines.length, 0);
  const late = decide({ inputs: inputsWith({ ...DEC, em: [...DEC.em, ['2027-01-04', 1.61]] }), fr, now: at('2027-01-05T12:00:00Z') });
  assert.equal(late.status, 'written-late');
  assert.equal(JSON.parse(late.lines[0]).late, true);
});

test('漏写：月末后 5 个交易日仍无数据 → missing 行沿用上月档位、告警；之后各月按顺序接上', () => {
  const noDec = inputsWith({ em: [['2027-01-04', 1.61]], cs: [['2027-01-04', 13.1]] });
  assert.equal(decide({ inputs: noDec, fr, now: at('2027-01-08T12:00:00Z') }).status, 'overdue'); // 第 5 个交易日仍可补写
  const m = decide({ inputs: noDec, fr, now: at('2027-01-11T12:00:00Z') });
  assert.equal(m.status, 'missing-written'); assert.equal(m.alarm, true); assert.equal(m.lines.length, 1);
  const row = JSON.parse(m.lines[0]);
  assert.equal(row.missing, true); assert.equal(row.decision_date, '2026-12-31');
  assert.equal(row.tier, row.prev_tier); assert.equal(row.prev_sha256, ZERO_SHA);
  // 跨两个月补：1 月数据过期、2 月正常
  const text = appendAll('', m);
  const feb = inputsWith({ lg: { '2027-02': ['2027-02-26', 12.2] }, em: [['2027-01-04', 1.61], ['2027-02-26', 1.7], ['2027-03-01', 1.7]], cs: [['2027-01-04', 13.1], ['2027-02-26', 12.8], ['2027-03-01', 12.8]] });
  const r = decide({ ledgerText: text, inputs: feb, fr, now: at('2027-03-01T12:00:00Z') });
  assert.equal(r.lines.length, 2);
  const [jan, fe] = r.lines.map((l) => JSON.parse(l));
  assert.equal(jan.missing, true); assert.equal(jan.tier, row.tier);
  assert.equal(fe.decision_date, '2027-02-26'); assert.equal(fe.late, true);
  assert.equal(parseLedger(appendAll(text, r)).rows.length, 3);
});

test('已覆盖年份等待实际月末；未覆盖年份保留按数据确认意外休市的规则', () => {
  const inp = inputsWith({ lg: { '2026-12': ['2026-12-30', 12.5] }, em: [['2026-12-30', 1.62], ['2027-01-04', 1.6]], cs: [['2026-12-30', 13.0], ['2027-01-04', 13.1]] });
  const r = decide({ inputs: inp, fr, now: at('2027-01-04T12:00:00Z') });
  assert.equal(r.status, 'overdue');
  assert.equal(r.lines.length, 0);
  const unknown = inputsWith({ lg: { '2028-01': ['2028-01-28', 12.5] }, em: [['2028-01-28', 1.62], ['2028-02-01', 1.6]] });
  const result = monthData('2028-01', { inputs: unknown, cnBond: [], now: at('2028-02-01T12:00:00Z') });
  assert.equal(result.ready, true);
  assert.equal(result.D, '2028-01-28');
  // 只有月初零星数据（间隔远超 5 个开市日）不能当作月末
  const sparse = inputsWith({ lg: { '2026-12': ['2026-12-04', 12.5] }, em: [['2026-12-04', 1.62], ['2027-01-04', 1.6]], cs: [['2027-01-04', 13.1]] });
  assert.equal(decide({ inputs: sparse, fr, now: at('2027-01-04T12:00:00Z') }).status, 'overdue');
});

test('哈希链：改一个字节、删一行、缺末尾换行都判为失败并停止写入', () => {
  const r1 = decide({ inputs: inputsWith(DEC), fr, now: at('2026-12-31T12:00:00Z') });
  const good = appendAll('', r1);
  const jan = decide({ ledgerText: good, inputs: inputsWith({ lg: { ...DEC.lg, '2027-01': ['2027-01-29', 12.0] }, em: [...DEC.em, ['2027-01-29', 1.65]], cs: [...DEC.cs, ['2027-01-29', 12.6]] }), fr, now: at('2027-01-29T12:00:00Z') });
  const two = appendAll(good, jan);
  assert.equal(parseLedger(two).rows.length, 2);
  const tampered = two.replace('"tier":', '"tier" :');
  const lines = two.trimEnd().split('\n');
  for (const bad of [tampered, `${lines[1]}\n`, two.slice(0, -1)]) {
    const r = decide({ ledgerText: bad, inputs: inputsWith(DEC), fr, now: at('2027-02-26T12:00:00Z') });
    assert.equal(r.status, 'chain-failed'); assert.equal(r.alarm, true); assert.equal(r.lines.length, 0);
  }
  assert.equal(checkDue({ ledgerText: tampered, now: at('2027-02-01T12:00:00Z') }).due, true);
});

test('CLI：写入后再跑一次不重复；校验失败时退出码 1 且文件不变', () => {
  const dir = mkdtempSync(join(tmpdir(), 'l057-'));
  try {
    const ledger = join(dir, 'l057.jsonl'); const inp = join(dir, 'in.json');
    writeFileSync(inp, JSON.stringify(inputsWith(DEC)));
    const run = () => spawnSync(process.execPath, [SCRIPT, '--inputs', inp, '--ledger', ledger, '--now', '2026-12-31T12:00:00Z'], { encoding: 'utf8' });
    assert.equal(run().status, 0);
    const once = readFileSync(ledger, 'utf8');
    assert.equal(run().status, 0);
    assert.equal(readFileSync(ledger, 'utf8'), once);
    // 写第二行（1 月），再改第一行：哈希链只能保护「后面已有行」的行，所以改动放在第一行
    writeFileSync(inp, JSON.stringify(inputsWith({ lg: { ...DEC.lg, '2027-01': ['2027-01-29', 12.0] }, em: [...DEC.em, ['2027-01-29', 1.65]], cs: [...DEC.cs, ['2027-01-29', 12.6]] })));
    assert.equal(spawnSync(process.execPath, [SCRIPT, '--inputs', inp, '--ledger', ledger, '--now', '2027-01-29T12:00:00Z'], { encoding: 'utf8' }).status, 0);
    const two = readFileSync(ledger, 'utf8'); assert.equal(two.trimEnd().split('\n').length, 2);
    writeFileSync(ledger, two.replace('"tier":', '"tier" :'));
    const bad = readFileSync(ledger, 'utf8');
    const r = spawnSync(process.execPath, [SCRIPT, '--inputs', inp, '--ledger', ledger, '--now', '2027-02-26T12:00:00Z'], { encoding: 'utf8' });
    assert.equal(r.status, 1); assert.match(r.stdout, /chain-failed/);
    assert.equal(readFileSync(ledger, 'utf8'), bad);
    const dry = spawnSync(process.execPath, [SCRIPT, '--inputs', inp, '--ledger', join(dir, 'none.jsonl'), '--now', '2026-12-31T12:00:00Z', '--dry-run'], { encoding: 'utf8' });
    assert.equal(dry.status, 0); assert.equal(existsSync(join(dir, 'none.jsonl')), false);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('E2′：2 月决策沿用 1 月决策的 d；3 月用 1、2 月平均', () => {
  const ctx = { fr, inputs: inputsWith(), rowsByMonth: new Map() };
  assert.equal(e2pD('2027-02', ctx), e2pD('2027-01', ctx));
  const sc = (a) => a[0] - a[1];
  const expectedMar = (sc([4.6, 6.8]) + sc([4.1, 7.0])) / 2 - (sc([fr.money.get('2026-01').m1, fr.money.get('2026-01').m2]) + sc([fr.money.get('2026-02').m1, fr.money.get('2026-02').m2])) / 2;
  assert.ok(Math.abs(e2pD('2027-03', ctx) - expectedMar) < 1e-12);
});

test('checkDue：月末交易日 15:30（北京）之后才到点', () => {
  assert.equal(checkDue({ now: at('2026-12-31T07:00:00Z') }).due, false);
  assert.equal(checkDue({ now: at('2026-12-31T07:31:00Z') }).due, true);
  assert.equal(checkDue({ now: at('2026-12-15T07:31:00Z') }).due, false);
});

test('summarizeLedger：行数、贵档新进入、missing 计数', () => {
  const rows = [{ tier: 0.75, prev_tier: 1 }, { tier: 0.5 }, { tier: 0.5 }, { tier: 0.75 }, { tier: 0.5, missing: true }, { tier: 0.5 }].map((r) => JSON.stringify(r)).join('\n');
  const s = summarizeLedger(rows);
  assert.equal(s.rows, 6); assert.equal(s.expensive_new_entries, 1); assert.equal(s.missing, 1);
});

test('frozen-window.json 与本机冻结快照逐字节一致（本机没有快照时跳过）', { skip: !existsSync(fileURLToPath(new URL('../data-raw/erp-timing-cn/raw/lg_pe_csi300.json', import.meta.url))) }, () => {
  const committed = readFileSync(fileURLToPath(new URL('./research/erp-forward/frozen-window.json', import.meta.url)), 'utf8');
  assert.equal(serialize(buildFrozenWindow()), committed);
  assert.equal(START_MONTH, '2026-12');
});
