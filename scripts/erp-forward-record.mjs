#!/usr/bin/env node
// L-057 前推影子记录（PREREG 第九节，冻结 3906a52a；口径澄清 CLARIFY-1、CLARIFY-2）：每月最后一个交易日 D 收盘后计算 C1 档位，
// 在 D 之后第一个交易日开盘前追加一行到 public/data/erp-forward/l057.jsonl。只追加、哈希链、不回改。
//
// 数据：本脚本不联网。当日输入由 scripts/erp-forward-fetch.py（akshare：乐咕、东财、新浪；中证官网 index-perf）
// 抓成 JSON 后用 --inputs 传入；中债回退读仓库内 public/data/cn-market-data.json（cn-market 工作流维护）。
// z 窗口里此前的值只取冻结快照摘录（scripts/research/erp-forward/frozen-window.json）与本文件已写入行，不重新下载历史。
// CLARIFY-2：2026-11 直接用冻结快照的值（取自 2026-11-27，非月末），首行 prev_tier 也按此计算；首行不增加 PREREG 字段表以外的字段。
//
// 用法：
//   node scripts/erp-forward-record.mjs --check-due [--now ISO]            是否到了需要抓数的时点（不读输入）
//   node scripts/erp-forward-record.mjs --inputs in.json [--now ISO] [--dry-run] [--ledger PATH] [--status-out PATH]
//   node scripts/erp-forward-record.mjs --decision-month 2026-10 --inputs-from-frozen --dry-run   回放（上线前自检）
// 退出码：0 正常（已写 / 未到时点 / 等待数据）；1 告警（哈希链校验失败、过了开盘仍未写、写了 missing 行）；2 用法或输入错误。
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { addDays, isTradingDay as libIsTradingDay, localParts } from './lib/trading-calendar.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
export const LEDGER = join(ROOT, 'public/data/erp-forward/l057.jsonl');
export const FROZEN = join(ROOT, 'scripts/research/erp-forward/frozen-window.json');
export const CN_BOND = join(ROOT, 'public/data/cn-market-data.json');

export const START_MONTH = '2026-12'; // PREREG (a)：2026-12-31 起；不得写入更早的记录行
export const FROZEN_LAST = '2026-11'; // z 窗口用冻结快照的最后一个月（2026-11 的值取自 11-27，CLARIFY-2）
export const FROZEN_MONEY_LAST = '2026-10'; // 新浪 M1/M2 冻结快照最后一个统计月
export const PREV_MONTH = '2026-11'; // 首行 prev_tier 对应的月份
export const ZERO_SHA = '0'.repeat(64);
export const WIN = 60;
export const LATE_LIMIT = 5; // 月末后 5 个交易日内补写，超过记 missing
export const MAX_HOLIDAY_GAP = 5; // 见 monthData
const TZ = 'Asia/Shanghai';

// 交易日历：scripts/lib/trading-calendar.mjs 只含 2026 年休市日；之后的年份在此补充（上交所每年 12 月公布次年安排）。
// 未列出的年份只排除周末——月末若恰逢未列出的休市日，会按数据实际日期晚一天补写（标 late）。
export const EXTRA_CN_CLOSED = [
  ['2027-01-01', '2027-01-01'], // 元旦（法定，确定）；2027 年其余休市日待上交所公布后补
];
export const isTradingDay = (d) => libIsTradingDay('cn', d) && !EXTRA_CN_CLOSED.some(([a, b]) => d >= a && d <= b);

// ---------------------------------------------------------------- 小工具
export const sha256 = (s) => createHash('sha256').update(s, 'utf8').digest('hex');
export const ym = (d) => d.slice(0, 7);
export function ymAdd(m, k) {
  let y = +m.slice(0, 4); let mo = +m.slice(5, 7) - 1 + k;
  y += Math.floor(mo / 12); mo = ((mo % 12) + 12) % 12;
  return `${y}-${String(mo + 1).padStart(2, '0')}`;
}
const monthLastDay = (m) => addDays(`${ymAdd(m, 1)}-01`, -1);
export function lastCalTradingDay(m) { let d = monthLastDay(m); while (!isTradingDay(d)) d = addDays(d, -1); return d; }
export function nextTradingDay(d) { let x = addDays(d, 1); while (!isTradingDay(x)) x = addDays(x, 1); return x; }
export function nthTradingDayAfter(d, n) { let x = d; for (let i = 0; i < n; i++) x = nextTradingDay(x); return x; }
const openUtcMs = (d) => Date.parse(`${d}T01:30:00Z`); // 北京 09:30 开盘
const mean = (a) => a.reduce((s, x) => s + x, 0) / a.length;
const sd = (a) => { const m = mean(a); return Math.sqrt(a.reduce((s, x) => s + (x - m) ** 2, 0) / (a.length - 1)); };
export const tierOf = (z) => (z >= 1 ? 1.0 : z <= -1 ? 0.5 : 0.75);
const TIERS = [0.5, 0.75, 1.0];

export class ChainError extends Error {}

// ---------------------------------------------------------------- 记录文件
/** 校验全文件哈希链与月份连续性；失败抛 ChainError（PREREG (b)：校验失败就停止写入，不自行修复） */
export function parseLedger(text) {
  if (!text) return { rows: [], lastSha: ZERO_SHA };
  if (!text.endsWith('\n')) throw new ChainError('最后一行没有换行（不完整的写入）');
  const rows = []; let prev = ZERO_SHA;
  text.slice(0, -1).split('\n').forEach((line, i) => {
    let row;
    try { row = JSON.parse(line); } catch { throw new ChainError(`第 ${i + 1} 行不是合法 JSON`); }
    if (row.prev_sha256 !== prev) throw new ChainError(`第 ${i + 1} 行 prev_sha256 与上一行原文的 SHA-256 不符`);
    if (typeof row.decision_date !== 'string' || ym(row.decision_date) < START_MONTH) throw new ChainError(`第 ${i + 1} 行决策日 ${row.decision_date} 早于 ${START_MONTH}`);
    if (rows.length && ym(row.decision_date) !== ymAdd(ym(rows.at(-1).decision_date), 1)) throw new ChainError(`第 ${i + 1} 行决策月不连续`);
    if (!rows.length && !('prev_tier' in row)) throw new ChainError('首行缺 prev_tier');
    rows.push(row); prev = sha256(line);
  });
  return { rows, lastSha: prev };
}

// ---------------------------------------------------------------- 输入
export function loadFrozen(path = FROZEN) {
  const f = JSON.parse(readFileSync(path, 'utf8'));
  const byMonth = (arr) => new Map(arr.map((r) => [r[0], { date: r[1], v: r[2] }]));
  return { lg: byMonth(f.lg), y10: byMonth(f.y10), cs: byMonth(f.csindex300), money: new Map(f.money.map((r) => [r[0], { m1: r[1], m2: r[2] }])), raw: f };
}
/** 用冻结摘录本身构造「输入」（回放 2026-10 等历史月份用） */
export function inputsFromFrozen(fr) {
  return {
    fetched_at: 'frozen-window.json',
    lg: { ok: true, rows: fr.raw.lg.map((r) => [r[1], r[2]]) },
    em: { ok: true, rows: fr.raw.y10.map((r) => [r[1], r[2]]) },
    csindex: { ok: true, rows: fr.raw.csindex300.map((r) => [r[1], r[2]]) },
    sina: { ok: true, rows: fr.raw.money.map((r) => [r[0], r[1], r[2]]) },
  };
}
export function loadCnBond(path = CN_BOND) {
  try { return JSON.parse(readFileSync(path, 'utf8')).series.cnTenYear.history.map((r) => [r[0], +r[1]]).filter((r) => Number.isFinite(r[1])); } catch { return []; }
}
const okRows = (src) => (src?.ok && Array.isArray(src.rows) ? [...src.rows].sort((a, b) => (a[0] < b[0] ? -1 : 1)) : []);

// ---------------------------------------------------------------- 当月数据就绪判断
/**
 * 决策月 m 的数据：决策日 D、乐咕 PE、中证官网 PE、10 年国债。
 * D = 各源在 m 月内的最大日期；只有它等于日历上的月末交易日，或者月份已过且东财/中证官网已有 m 月之后的数据（证明月份已结束）时才算就绪。
 */
export function monthData(m, ctx) {
  const { inputs, cnBond, now } = ctx;
  const today = localParts(now, TZ).date;
  const Dcal = lastCalTradingDay(m);
  const lg = okRows(inputs.lg), em = okRows(inputs.em), cs = okRows(inputs.csindex);
  const inM = (rows) => rows.filter((r) => ym(r[0]) === m);
  const lgRow = inM(lg).at(-1) ?? null, emM = inM(em), csM = inM(cs);
  const dates = [lgRow?.[0], emM.at(-1)?.[0], csM.at(-1)?.[0]].filter(Boolean).sort();
  const Dmax = dates.at(-1) ?? null;
  let D = null;
  if (Dmax === Dcal) D = Dcal;
  else if (today > Dcal && Dmax) {
    // 月末交易日不是日历上的那天（休市日表未覆盖）：须由东财或中证官网确认——该源在 Dmax 有值、且已有下月数据；
    // Dmax 到月底之间日历上的开市日不超过 MAX_HOLIDAY_GAP 个（春节最长约 4 个，例如 2025-01-28 至 01-31）。否则视为数据缺失。
    const confirms = (rows, mRows) => mRows.at(-1)?.[0] === Dmax && rows.some((r) => r[0] > monthLastDay(m));
    let gap = 0; for (let d = addDays(Dmax, 1); d <= monthLastDay(m); d = addDays(d, 1)) if (isTradingDay(d)) gap++;
    if ((confirms(em, emM) || confirms(cs, csM)) && gap <= MAX_HOLIDAY_GAP) D = Dmax;
  }
  const ref = D ?? Dcal;
  const deadlineMs = openUtcMs(nextTradingDay(ref));
  const finalAttempt = now.getTime() >= Date.parse(`${ref}T21:00:00Z`); // 北京 D+1 05:00 之后（开盘前最后一次尝试）
  const out = { m, Dcal, D, ref, deadlineMs, finalAttempt, late: now.getTime() > deadlineMs, missingAfter: nthTradingDayAfter(ref, LATE_LIMIT), today };
  if (!D) return { ...out, ready: false, reason: Dmax ? `数据最新到 ${Dmax}，月末交易日 ${Dcal} 的数据尚未就绪` : '本月没有任何数据' };
  out.pe_lg = lgRow && lgRow[0] === D ? lgRow[1] : null;
  out.pe_csindex = csM.find((r) => r[0] === D)?.[1] ?? null;
  // 10 年国债：东财 D 日值 → 中债 D 日值 → （最后一次尝试或补写时）东财当月最后一个有值日 → 中债当月最后一个值
  const bondM = cnBond.filter((r) => ym(r[0]) === m);
  const emD = emM.find((r) => r[0] === D), cbD = bondM.find((r) => r[0] === D);
  if (emD) [out.y10, out.y10_source] = [emD[1], `eastmoney:${D}`];
  else if (cbD) [out.y10, out.y10_source] = [cbD[1], `chinabond:${D}`];
  else if ((finalAttempt || out.late) && emM.length) [out.y10, out.y10_source] = [emM.at(-1)[1], `eastmoney:${emM.at(-1)[0]}`];
  else if ((finalAttempt || out.late) && bondM.length) [out.y10, out.y10_source] = [bondM.at(-1)[1], `chinabond:${bondM.at(-1)[0]}`];
  else [out.y10, out.y10_source] = [null, null];
  if (out.y10 == null) return { ...out, ready: false, reason: `10 年国债 ${D} 尚无值` };
  if (out.pe_lg != null) return { ...out, ready: true, pe_source: `legulegu:${D}` };
  if (!finalAttempt && !out.late) return { ...out, ready: false, reason: `乐咕 ${D} 尚未更新，等待（开盘前最后一次尝试才切换中证官网）` };
  if (out.pe_csindex != null) return { ...out, ready: true, pe_source: `csindex:${D}（乐咕当月取不到，按 PREREG (b) 切换）` };
  return { ...out, ready: false, reason: `乐咕与中证官网 ${D} 都取不到 PE` };
}

// ---------------------------------------------------------------- z 窗口
/**
 * 此前 59 个有值月末 + 当月，样本标准差（PREREG 第四节；CLARIFY-1 #2、#3）。
 * 月份 k 的取值：k ≤ 2026-11 → 冻结摘录（2026-11 为 11-27 的值，CLARIFY-2）；k ≥ 2026-12 → 已写入行，
 * 行里没有该源的值（missing 行或当月切换了源）→ 本次下载的该月值（PREREG (b)：恢复当月重新下载的该月值补进窗口，只用于后续窗口）。
 */
export function windowValues(m, source, ctx) {
  const { fr, rowsByMonth, inputs } = ctx;
  const lg = okRows(inputs.lg), em = okRows(inputs.em), cs = okRows(inputs.csindex);
  const fetchedMonthEnd = (rows, k) => rows.filter((r) => ym(r[0]) === k).at(-1)?.[1] ?? null;
  const vals = [];
  for (let k = ymAdd(m, -1); vals.length < WIN - 1; k = ymAdd(k, -1)) {
    if (k < '2005-01') break;
    let pe = null, y = null;
    if (k <= FROZEN_LAST) {
      pe = (source === 'cs' ? fr.cs : fr.lg).get(k)?.v ?? null; y = fr.y10.get(k)?.v ?? null;
    } else {
      const r = rowsByMonth.get(k);
      pe = r ? (source === 'cs' ? r.pe_csindex : r.pe_lg) : null;
      if (pe == null) pe = fetchedMonthEnd(source === 'cs' ? cs : lg, k);
      y = r?.y10 ?? fetchedMonthEnd(em, k);
    }
    if (source === 'ey') { if (pe != null) vals.push(100 / pe); continue; }
    if (pe != null && y != null) vals.push(100 / pe - y);
  }
  return vals.reverse();
}
function zOf(prior, cur) {
  if (prior.length < WIN - 1) return null;
  const w = [...prior, cur];
  return (cur - mean(w)) / sd(w);
}

// ---------------------------------------------------------------- E2′（探索字段）
function moneyOf(s, ctx) {
  const r = [...ctx.rowsByMonth.values()].find((x) => x.sc_stat_month === s && x.m1_yoy != null && x.m2_yoy != null);
  if (r) return { m1: r.m1_yoy, m2: r.m2_yoy };
  if (s <= FROZEN_MONEY_LAST && ctx.fr.money.has(s)) return ctx.fr.money.get(s);
  const f = okRows(ctx.inputs.sina).find((x) => x[0] === s);
  return f && f[1] != null && f[2] != null ? { m1: +f[1], m2: +f[2] } : null;
}
function scAvg(s, ctx) { // 1、2 月取两月平均（PREREG 第八节第 2 条）
  const mo = s.slice(5);
  if (mo === '01' || mo === '02') {
    const a = moneyOf(`${s.slice(0, 4)}-01`, ctx), b = moneyOf(`${s.slice(0, 4)}-02`, ctx);
    return a && b ? ((a.m1 - a.m2) + (b.m1 - b.m2)) / 2 : null;
  }
  const x = moneyOf(s, ctx); return x ? x.m1 - x.m2 : null;
}
export function e2pD(t, ctx) { // 决策月 t：d_t = SC'_{t−1} − SC'_{t−13}；2 月沿用 1 月决策的 d（CLARIFY-1 #13）
  if (t.endsWith('-02')) return e2pD(ymAdd(t, -1), ctx);
  const a = scAvg(ymAdd(t, -1), ctx), b = scAvg(ymAdd(t, -13), ctx);
  return a == null || b == null ? null : a - b;
}

// ---------------------------------------------------------------- 一行
function signal(m, md, ctx) {
  const source = md.pe_lg != null ? 'lg' : 'cs';
  const pe = source === 'lg' ? md.pe_lg : md.pe_csindex;
  const erp = 100 / pe - md.y10;
  const z = zOf(windowValues(m, source, ctx), erp);
  const ey_z = md.pe_lg != null ? zOf(windowValues(m, 'ey', ctx), 100 / md.pe_lg) : null;
  return { erp, z, tier: z == null ? null : tierOf(z), ey_z };
}

export function buildRow(m, md, ctx) {
  const sig = signal(m, md, ctx);
  if (sig.tier == null) throw new Error(`${m}：窗口不足 ${WIN} 个月`);
  const s = ymAdd(m, -1); const money = (() => { const f = okRows(ctx.inputs.sina).find((x) => x[0] === s); if (f && f[1] != null && f[2] != null) return { m1: +f[1], m2: +f[2] }; return moneyOf(s, ctx); })();
  const d = e2pD(m, ctx);
  const tier_e2p = d == null ? null : TIERS[Math.min(2, Math.max(0, TIERS.indexOf(sig.tier) + Math.sign(d)))];
  const row = { decision_date: md.D, written_at: ctx.now.toISOString() };
  if (md.late) row.late = true;
  Object.assign(row, {
    pe_lg: md.pe_lg, pe_csindex: md.pe_csindex, pe_source: md.pe_source,
    y10: md.y10, y10_source: md.y10_source, erp: sig.erp, z: sig.z, tier: sig.tier,
    ey_z: sig.ey_z, m1_yoy: money?.m1 ?? null, m2_yoy: money?.m2 ?? null, sc_stat_month: s, tier_e2p,
  });
  return row;
}

/** 首行的 prev_tier：2026-11 按同一规则、只用冻结快照计算（CLARIFY-2：2026-11 用快照的 11-27 值，不另行抓取） */
export function prevTier(ctx) {
  const { fr } = ctx;
  const md = { pe_lg: fr.lg.get(PREV_MONTH)?.v ?? null, pe_csindex: fr.cs.get(PREV_MONTH)?.v ?? null, y10: fr.y10.get(PREV_MONTH)?.v ?? null };
  if (md.y10 == null || (md.pe_lg == null && md.pe_csindex == null)) return { tier: null, z: null };
  const sig = signal(PREV_MONTH, md, ctx);
  return { tier: sig.tier, z: sig.z };
}

// ---------------------------------------------------------------- 主流程
/**
 * 纯函数：给定记录文件全文、输入与时刻，返回要追加的行与状态。CLI 负责读写文件。
 * opts.decisionMonth：回放某个决策月（只计算，不看记录文件是否轮到它）；早于 2026-12 的月份只允许 dry-run。
 */
export function decide({ ledgerText = '', inputs, fr, cnBond = [], now, decisionMonth = null }) {
  let parsed;
  try { parsed = parseLedger(ledgerText); } catch (e) {
    if (e instanceof ChainError) return { status: 'chain-failed', alarm: true, message: e.message, lines: [] };
    throw e;
  }
  const rowsByMonth = new Map(parsed.rows.map((r) => [ym(r.decision_date), r]));
  const ctx = { inputs, fr, cnBond, now, rowsByMonth };

  if (decisionMonth) {
    const md = monthData(decisionMonth, ctx);
    if (!md.ready) return { status: 'replay-not-ready', alarm: false, message: md.reason, md, lines: [] };
    let extra = {};
    if (decisionMonth === START_MONTH && !rowsByMonth.has(START_MONTH)) extra = { prev_tier: prevTier(ctx).tier };
    const row = buildRow(decisionMonth, md, ctx);
    return { status: 'replay', alarm: false, row: { ...row, ...extra }, md, lines: [] };
  }

  const lines = []; let prevSha = parsed.lastSha; let alarm = false; const messages = [];
  let m = parsed.rows.length ? ymAdd(ym(parsed.rows.at(-1).decision_date), 1) : START_MONTH;
  let lastTier = parsed.rows.at(-1)?.tier ?? null;
  const today = localParts(now, TZ).date;
  let status = 'not-due';
  for (;;) {
    const Dcal = lastCalTradingDay(m);
    if (today < Dcal) break; // 本月还没到月末
    const md = monthData(m, ctx);
    let extra = {};
    if (m === START_MONTH) { extra = { prev_tier: prevTier(ctx).tier }; if (lastTier == null) lastTier = extra.prev_tier; }
    let row;
    if (md.ready) {
      row = { ...buildRow(m, md, ctx) };
      if (m === START_MONTH) Object.assign(row, extra);
      status = md.late ? 'written-late' : 'written';
      messages.push(`${m}：写入 ${row.decision_date} 档位 ${row.tier}${md.late ? '（补写）' : ''}`);
    } else if (today > md.missingAfter) {
      row = { decision_date: md.ref, written_at: now.toISOString(), missing: true, tier: lastTier };
      if (m === START_MONTH) Object.assign(row, extra);
      status = 'missing-written'; alarm = true;
      messages.push(`${m}：月末后 ${LATE_LIMIT} 个交易日仍未取得数据，写 missing 行（档位沿用 ${lastTier}）。原因：${md.reason}`);
    } else {
      if (md.late) { status = 'overdue'; alarm = true; messages.push(`${m}：已过 ${nextTradingDay(md.ref)} 开盘仍未写入，${LATE_LIMIT} 个交易日内会继续补写。原因：${md.reason}`); }
      else { status = 'waiting'; messages.push(`${m}：等待。${md.reason}`); }
      break;
    }
    row.prev_sha256 = prevSha;
    const line = JSON.stringify(row);
    lines.push(line); prevSha = sha256(line); lastTier = row.tier;
    rowsByMonth.set(m, row);
    m = ymAdd(m, 1);
  }
  return { status, alarm, message: messages.join('\n'), lines };
}

/** 到了需要抓数的时点吗（不读输入，供工作流决定是否安装 akshare 抓数） */
export function checkDue({ ledgerText = '', now }) {
  let parsed;
  try { parsed = parseLedger(ledgerText); } catch (e) { if (e instanceof ChainError) return { due: true, reason: `哈希链校验失败：${e.message}` }; throw e; }
  const m = parsed.rows.length ? ymAdd(ym(parsed.rows.at(-1).decision_date), 1) : START_MONTH;
  const { date, time } = localParts(now, TZ); const Dcal = lastCalTradingDay(m);
  const due = date > Dcal || (date === Dcal && time >= '15:30');
  return { due, month: m, Dcal, reason: due ? `${m} 月末交易日 ${Dcal} 已收盘` : `下一个决策月 ${m}，月末交易日 ${Dcal}` };
}

// ---------------------------------------------------------------- 读者侧
/** 读记录文件的摘要（研究中条目显示「前推记录 N 行」用；不校验也不抛错） */
export function summarizeLedger(text) {
  const rows = (text || '').split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
  const entries = rows.filter((r, i) => r.tier === 0.5 && !r.missing && (i ? rows[i - 1].tier : rows[0].prev_tier) !== 0.5).length;
  return { rows: rows.length, last: rows.at(-1) ?? null, expensive_new_entries: entries, missing: rows.filter((r) => r.missing).length };
}

// ---------------------------------------------------------------- CLI
function parseArgs(argv) {
  const a = { flags: new Set() };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    if (['--dry-run', '--check-due', '--inputs-from-frozen'].includes(k)) a.flags.add(k);
    else if (k.startsWith('--')) a[k.slice(2)] = argv[++i];
  }
  return a;
}
function main() {
  const a = parseArgs(process.argv.slice(2));
  const ledger = a.ledger ?? LEDGER;
  const now = a.now ? new Date(a.now) : new Date();
  if (Number.isNaN(now.getTime())) { console.error('--now 无效'); return 2; }
  const ledgerText = existsSync(ledger) ? readFileSync(ledger, 'utf8') : '';
  if (a.flags.has('--check-due')) {
    const r = checkDue({ ledgerText, now });
    console.log(JSON.stringify(r));
    if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `due=${r.due}\n`);
    return 0;
  }
  const fr = loadFrozen(a.frozen ?? FROZEN);
  let inputs;
  if (a.flags.has('--inputs-from-frozen')) inputs = inputsFromFrozen(fr);
  else if (a.inputs) inputs = JSON.parse(readFileSync(a.inputs, 'utf8'));
  else { console.error('需要 --inputs 或 --inputs-from-frozen'); return 2; }
  const decisionMonth = a['decision-month'] ?? null;
  if (decisionMonth && decisionMonth < START_MONTH && !a.flags.has('--dry-run')) { console.error(`${decisionMonth} 早于 ${START_MONTH}，只允许 --dry-run`); return 2; }
  const res = decide({ ledgerText, inputs, fr, cnBond: loadCnBond(), now, decisionMonth });
  const status = { generated_at: new Date().toISOString(), now: now.toISOString(), status: res.status, alarm: res.alarm, message: res.message, lines: res.lines.length, row: res.row ?? null };
  console.log(JSON.stringify(res.row ? { ...status, md: res.md } : status, null, 1));
  if (a['status-out']) writeFileSync(a['status-out'], JSON.stringify(status, null, 1));
  if (!a.flags.has('--dry-run') && !decisionMonth && res.lines.length) {
    // 写入前再校验一次磁盘上的全文（防止期间被改动），然后只追加
    const again = existsSync(ledger) ? readFileSync(ledger, 'utf8') : '';
    if (again !== ledgerText) { console.error('记录文件在计算期间被改动，停止写入'); return 1; }
    mkdirSync(dirname(ledger), { recursive: true });
    appendFileSync(ledger, res.lines.map((l) => `${l}\n`).join(''));
  }
  return res.alarm ? 1 : 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) process.exitCode = main();
