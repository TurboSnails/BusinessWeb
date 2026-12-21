#!/usr/bin/env node
// L-110 红利低波动态底仓 K 线导出：行情分片 4 个（H00300、H20269 各一片历史 + 一片前推）、条目 2 个
//   l110-corrected：LV-F2 修正版（L-154 three-strategies run.py lowvol() simulate normal/base），对账 9.175195%／−22.563672%；
//   l110-forward：原 L-110 冻结规则的前推（金叉次日收盘买、死叉当日收盘卖），读 public/data/lv-timing-forward/l110.json，只有读数，不拼接。
// 对账不过就抛错、不写任何文件。用法（仓库根目录）：node scripts/strategy-kline/export-l110.mjs
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { KLINE_DIR, sizeLine, source } from './lib/envelope.mjs'
import { buildBarSeries, seriesIdOf } from './lib/ohlc.mjs'
import { navStats, reconcileNav, reconcileReadings, reconcileLine, roundtripCheck, sigNav, sig8 } from './lib/reconcile.mjs'
import {
  FILES, ERP_OBJECT, sourcesManifest, verifyManifest, START_DAY, END, loadInputs, runHistory, historyTrades, ratioAvgOf, loadForward, round6, derive, spansOf,
} from './lib/l110.mjs'
import { ROOT } from './lib/envelope.mjs'
import { stageAndWrite } from './export-d-io.mjs'

const pctTxt = (v, d = 2) => `${(v * 100).toFixed(d)}%`
const signed = v => `${v < 0 ? '−' : ''}${Math.abs(v * 100).toFixed(2)}%`
const r6 = round6
const closeRows = (pairs) => pairs.map(([d, c]) => [d, null, null, null, c])

/** 变更点序列：只在值变化时记一点（起点必记） */
function changePoints(days, values, dp = 6) {
  const out = []
  let prev = null
  days.forEach((d, i) => { const v = Math.round(values[i] * 10 ** dp) / 10 ** dp; if (v !== prev) { out.push([d, v]); prev = v } })
  return out
}

export function buildL110(root = ROOT) {
  const inp = loadInputs(root)
  const h = runHistory(inp)
  const published = JSON.parse(fs.readFileSync(path.join(root, FILES.results))).lv.normal
  const exp = published['2013-12-31']
  const days = h.days
  const navBase = days.map((d, i) => [d, h.base.nav[i]])
  const navHold = days.map((d, i) => [d, h.hold.nav[i]])
  const sBase = navStats(navBase), sHold = navStats(navHold)
  const yearsTurn = (Date.parse(`${END}T00:00:00Z`) - Date.parse(`${days[0]}T00:00:00Z`)) / 864e5 / 365.25
  const turnYear = h.base.turns / yearsTurn
  const sha = inp.shas

  // ---- 行情分片（全收益指数，只有收盘，折线；窗口 = 起算日前一天至末日）----
  const hsId = seriesIdOf({ code: 'h00300', venue: 'csindex', adjust: 'tr', sha: sha.l018 })
  const lvId = seriesIdOf({ code: 'h20269', venue: 'csindex', adjust: 'tr', sha: sha.extra })
  const rowsOf = (arr) => closeRows(days.map((d, i) => [d, arr[h.start - 1 + i]]))
  const hsBars = buildBarSeries({
    seriesId: hsId, code: 'H00300', name: '沪深 300 全收益（H00300）', currency: 'CNY', adjust: 'tr', freq: 'D',
    rows: rowsOf(inp.tr), dp: 2,
    source: '中证指数官网 index-perf 的 H00300 日收盘（全收益指数，无开高低）。重建自仓库冻结输入：L-056 inputs-clean（≤2010-12）、L-018 inputs.json（至 2026-11-25）、L-062 inputs-extra 尾段（至 2026-11-27）；去掉 2018-06-18 这一休市日行。指数点位，不是可成交价。',
    frozen: { file: 'pending', sha: 'pending' },
  }).series
  const lvBars = buildBarSeries({
    seriesId: lvId, code: 'H20269', name: '红利低波全收益（H20269）', currency: 'CNY', adjust: 'tr', freq: 'D',
    rows: rowsOf(inp.lv), dp: 2,
    source: '中证指数官网 index-perf 的 H20269 日收盘（红利低波全收益指数，无开高低）。取自 L-062 inputs-extra.json lowvol（L-053 冻结响应，剔除查询起始日假行），按沪深 300 交易日历向前填充 2018-06-18 等少数缺口。指数点位，不是可成交价。',
    frozen: { file: 'pending', sha: 'pending' },
  }).series
  const manifests = {}
  for (const [ser, code] of [[hsBars, 'H00300'], [lvBars, 'H20269']]) {
    const m = sourcesManifest({ seriesId: ser.seriesId, code, inp, bars: ser.bars })
    const probs = verifyManifest(m, ser.bars, root)
    if (probs.length) throw new Error(`${ser.seriesId} 冻结清单复验失败：${probs.join('；')}`)
    manifests[ser.seriesId] = m
    ser.frozen = { file: `public/data/strategy-kline/bars/${ser.seriesId}.sources.json`, sha: m.finalSeries.sha256.slice(0, 12) }
  }

  // ---- 交易事件、仓位、副图 ----
  const ratioAvg = ratioAvgOf(inp.px, inp.div)
  const ev = historyTrades(h, ratioAvg)
  const trades = [...(ev.opening ? [ev.opening] : []), ...ev.research]
  const sells = ev.research.filter(e => e.side === 'sell')
  const wins = sells.filter(e => (e.ret ?? 0) > 0).length
  const positions = changePoints(days, h.base.hsW)
  const lvPts = changePoints(days, h.base.lvW)
  const zPts = days.map((d, i) => [d, Math.round(h.z[h.start - 1 + i] * 1e3) / 1e3])
  const overlays = [
    { id: 'lv-weight', label: '红利低波腿仓位（收盘后）', type: 'step', pane: 'sub', points: lvPts },
    { id: 'erp-z', label: '股债息差 z（750 行；≥ +1 → 底仓 70%，≤ −1 → 30%）', type: 'line', pane: 'sub', points: zPts },
  ]
  const lastI = days.length - 1
  const lvNow = h.base.lvW[lastI], hsNow = h.base.hsW[lastI], cashNow = 1 - lvNow - hsNow
  const current = `研究窗口末（${END}）：红利低波 ${pctTxt(lvNow, 0)}、沪深 300 ${pctTxt(hsNow, 0)}（影子择时${h.timing.at(-1) ? '持有中' : '空仓'}）、现金 ${pctTxt(cashNow, 0)}`

  // ---- 对账 ----
  const expected = { cagr: exp.base.ann / 100, mdd: exp.base.dd / 100, firstDay: days[0], lastDay: END }
  const tol = 1e-7
  const checks = [
    { name: '一直持有沪深 300 全收益（年费 0.2%）对照：年化、回撤与研究 hold 行相同（1e-7）', ok: Math.abs(sHold.cagr - exp.hold.ann / 100) <= tol && Math.abs(sHold.mdd - exp.hold.dd / 100) <= tol, detail: `${pctTxt(sHold.cagr, 6)} / ${signed(sHold.mdd)}；研究 ${exp.hold.ann}% / ${exp.hold.dd}%` },
    { name: '年换手与研究 turnYear.base 相同（保留 3 位）', ok: Math.abs(turnYear - published.turnYear.base) < 5e-4, detail: `重算 ${turnYear.toFixed(3)}，研究 ${published.turnYear.base}` },
    { name: '首个收益日 2014-01-02，起算点 2013-12-31；末日 2026-11-27', ok: days[1] === START_DAY && days[0] === '2013-12-31' && days.at(-1) === END },
    { name: '日历与五条序列无缺（H00300、000300、000922、H20269 逐日可用）', ok: inp.cal.every((d, i) => inp.tr[i] > 0 && inp.px[i] > 0 && inp.div[i] > 0 && inp.lv[i] > 0 || inp.lv[i] === null && d < '2005-12-30') },
    { name: `股债息差来自固定 git 对象 ${ERP_OBJECT.commit}:${ERP_OBJECT.path}（blob ${ERP_OBJECT.blob.slice(0, 10)}，内容摘要核对）`, ok: inp.erp.blob === ERP_OBJECT.blob },
    roundtripCheck('策略', sigNav(navBase), sBase),
    roundtripCheck('沪深 300 持有', sigNav(navHold), sHold),
  ]
  const reconcile = reconcileNav({
    ref: `${FILES.results} → lv.normal["2013-12-31"].base 与 .hold {ann, dd}（three-strategies-2026-12-16/run.py lowvol() simulate；百分数保留 6 位）`,
    expected, nav: navBase, tol, checks,
    basis: 'daily（H00300 与 H20269 全收益收盘），两腿每日收盘恢复目标权重；单边 0.1% × 与漂移后权重的差；红利低波与沪深 300 腿年费各 0.2%（/252）、现金 1.5%/252；年化按日历日 365.25',
  })

  const track = {
    entryId: 'l110-corrected', rankId: 'l110', view: 'timing',
    identity: {
      study: 'L-110 / L-154 LV-F2 修正版', researchDir: 'docs/research/three-strategies-2026-12-16',
      engine: 'docs/research/three-strategies-2026-12-16/run.py lowvol() simulate（normal / base；JS 同构于 scripts/strategy-kline/lib/l110.mjs）',
      candidate: 'LV-F2 修正版：死叉后下一交易日收盘卖出，按漂移后实际权重收费',
      benchmark: '一直持有沪深 300 全收益（H00300，年费 0.2%）',
    },
    summary: {
      ruleText: '底仓放红利低波全收益（H20269）：前一日股债息差 z ≥ +1 放 70%、≤ −1 放 30%、其余 50%。其余仓位跟沪深 300 全收益（H00300）的影子择时：沪深 300 ÷ 中证红利比值高于 20 日均值（牛市）且 MACD 金叉，下一交易日收盘买入；MACD 死叉，下一交易日收盘卖出；不在场就是现金（年化 1.5%）。两腿每天收盘恢复目标权重，单边 0.1%、年费各 0.2%。',
      windowLabel: `${days[0]} 起算（首个收益日 ${START_DAY}）至 ${END}（研究主窗口）`,
      tradeCount: sells.length, winCount: wins,
      current, currentAsOf: END,
      strategy: { cagr: r6(sBase.cagr), mdd: r6(sBase.mdd) },
      benchmark: { label: '一直持有沪深 300 全收益（年费 0.2%）', cagr: r6(sHold.cagr), mdd: r6(sHold.mdd) },
      caveat: '规则来自对已看过的数据反复挑选（L-109 的 S0–S5、LV 等写法），历史数字不是证据，只描述；收益优势全部来自 2020-07 之后红利低波的单边行情，2014 至 2020-06 的前半段 LV-F2 年化低于持有沪深 300。本条是修正版（死叉晚一天、按漂移收费），年化 9.18%／回撤 −22.56%；原版 9.09%／−20.23% 与原 L-110 前推是另一套规则，见 l110-forward，二者不拼接。笔数是窗口内沪深 300 腿完成的买卖往返，单笔收益为该腿买到卖的全收益价差扣 0.1%×2，不含年费，不是组合收益。',
    },
    segments: [
      { kind: 'warmup', from: inp.cal[0], to: inp.cal[h.start - 2], label: '暖机（MACD、比值均线、股债息差 z 的预热；引擎自首个交易日起算，不进净值）' },
      { kind: 'research', from: days[0], to: END, label: '研究主窗口（净值自 2013-12-31 起 = 1，期初仓位按当日规则）' },
      { kind: 'forward', from: '2026-12-01', to: null, label: '原 L-110 前推（规则不同，见 l110-forward）' },
    ],
    series: [
      { seriesId: hsId, code: 'H00300', name: '沪深 300 全收益（H00300）', role: 'traded' },
      { seriesId: lvId, code: 'H20269', name: '红利低波全收益（H20269）', role: 'traded' },
    ],
    trades,
    positions,
    nav: { freq: 'D', strategy: sigNav(navBase), benchmark: sigNav(navHold) },
    overlays,
    reconcile,
    notes: [
      '行情是两条全收益指数的收盘折线（中证官网无完整四价，指数不可直接成交）；买卖点标在指数点位上，成交价字段为空。',
      '输入：研究的 data-raw/erp-timing-cn/raw 不入库、本机也没有，这里用仓库内冻结的同源序列（L-056、L-018、L-062；依赖与最终序列的摘要清单见分片旁的 .sources.json）重建，在本段逐日重算，并符合冻结结果的公布精度（原 results.json 为百分数六位，差 ≤ 1e-7）；无法证明与研究当时读的 asset_*.json 逐字节相同。',
      '股债息差读固定 git 对象 2577f4645:public/data/equity-bond-spread.json（页面此后又更新过），z 用最近 750 行（至少 375），前一日写下的 z 决定当日收盘的底仓。',
      'positions 是沪深 300 腿收盘后的实际仓位。引擎每日收盘把两腿恢复到目标权重（调整的差额按 0.1% 收费），所以收盘后实际权重等于目标权重；盘中漂移不另存。红利低波腿的仓位见副图「红利低波腿仓位」。',
      '交易事件只列两类：影子择时的买卖（沪深 300 腿进出）与红利低波底仓档位变化（adjust）；每日的小额恢复权重不单列，但费用已计入净值。同一天两者都变时合并为一笔，原因里写明。',
      `窗口开始时若已持有沪深 300 腿，其买入记录以 warmup 段保留（${ev.opening ? ev.opening.exec : '起点时空仓，无'}）。`,
      '展示用的 nav 取 8 位有效数字；对账分两道闸：原引擎用未舍入值，另有一项把落盘净值按 JSON 往返重读后重算年化、回撤（差 ≤ 1e-6）。',
    ],
  }

  // ---- 前推 ----
  const { rec, sha: fwdSha } = loadForward(root)
  const fw = buildForward(rec, fwdSha)
  return { track, forward: fw.track, bars: [hsBars, lvBars, ...fw.bars], manifests, stats: { sBase, sHold, turnYear, exp, events: { warm: ev.warm.length, research: ev.research.length, sells: sells.length, wins } } }
}

/** 前推条目：读冻结记录；遇到新读数、新信号都不抛错（只在记录自身不自洽时抛）。 */
export function buildForward(rec, fwdSha) {
  const col = Object.fromEntries(rec.columns.map((c, i) => [c, i]))
  const rows = rec.days
  const cost = rec.params.cost, fee = rec.params.feeAnnual / 252, cash = rec.params.cashAnnual / 252
  const baseDay = rec.basePoint
  const dates = rows.map(r => r[col.date])
  const spans = spansOf(rows, rec.missing)
  // 与记录同口径但独立写出的净值循环：基点建仓成本记入第一个收益日；冻结规则不计漂移
  const nav = [1]
  let v = 1 - cost * (rows[0][col.wLvF2] + rows[0][col.wHsF2])
  for (let j = 1; j < rows.length; j++) {
    const k = spans[j]
    const a = rows[j - 1][col.wLvF2], hh = rows[j - 1][col.wHsF2]
    const rl = rows[j][col.h20269] / rows[j - 1][col.h20269] - 1, rh = rows[j][col.h00300] / rows[j - 1][col.h00300] - 1
    const gross = 1 + a * (rl - k * fee) + hh * (rh - k * fee) + (1 - a - hh) * k * cash
    v *= gross
    v *= 1 - (Math.abs(rows[j][col.wLvF2] - a) + Math.abs(rows[j][col.wHsF2] - hh)) * cost
    nav.push(v)
  }
  const hold = [1]
  let hv = 1 - cost // 基点收盘一次买入沪深 300 的建仓成本，与记录同口径记入第一个收益日
  for (let j = 1; j < rows.length; j++) { hv *= 1 + (rows[j][col.h00300] / rows[j - 1][col.h00300] - 1) - spans[j] * fee; hold.push(hv) }
  const maxDiff = Math.max(...nav.map((x, j) => Math.abs(x - rec.nav.LVF2[j])))
  const holdDiff = Math.max(...hold.map((x, j) => Math.abs(x - rec.nav.HOLD300[j])))

  // 事件：基点建仓；之后每次影子仓位或底仓变化
  const trades = []
  // 上一个交易日：两条记录之间若有漏记日，取最近的漏记日（信号在那天收盘出）
  const prevDay = j => (j > 0 ? [...rec.missing, rows[j - 1][col.date]].filter(d => d > rows[j - 1][col.date] || d === rows[j - 1][col.date]).filter(d => d < rows[j][col.date]).sort().at(-1) : null)
  for (let j = 0; j < rows.length; j++) {
    const r = rows[j]
    const shadow = r[col.shadow], lv = r[col.wLvF2], hs = r[col.wHsF2]
    const p = j > 0 ? rows[j - 1] : null
    const changed = p === null || p[col.shadow] !== shadow || p[col.wLvF2] !== lv
    if (!changed) continue
    const legs = [{ code: 'H20269', weight: lv }, { code: 'H00300', weight: hs }]
    const exec = r[col.date], eff = rows[j + 1]?.[col.date] ?? null
    if (p === null) {
      trades.push({
        signal: exec, exec, execAt: 'close', effective: eff, side: 'buy', targetWeight: lv + hs, legs, price: null, rawPrice: null, status: 'filled', segment: 'forward',
        reason: `基点 ${exec} 收盘按规则建仓：红利低波 ${pctTxt(lv, 0)}、沪深 300 ${pctTxt(hs, 0)}（影子择时${shadow ? '持有' : '空仓'}），扣建仓成本 0.1%；净值从下一交易日起计。`,
      })
    } else if (p[col.shadow] !== shadow) {
      const buy = shadow === 1
      trades.push({
        signal: buy || p[col.dead] === 1 ? prevDay(j) : exec, exec, execAt: 'close', effective: eff, side: buy ? 'buy' : 'sell', targetWeight: lv + hs, legs, price: null, rawPrice: null, status: 'filled', segment: 'forward',
        reason: buy ? `${prevDay(j)} 收盘金叉且牛市，${exec} 收盘买入沪深 300 腿。` : (p[col.dead] === 1 ? `${prevDay(j)} 买入当天就死叉，冻结规则推迟到下一交易日：${exec} 收盘卖出沪深 300 腿。` : `${exec} 收盘死叉，冻结规则当日收盘卖出沪深 300 腿（修正版才推迟一天）。`),
      })
    } else {
      trades.push({
        signal: prevDay(j), exec, execAt: 'close', effective: eff, side: 'adjust', targetWeight: lv + hs, legs, price: null, rawPrice: null, status: 'filled', segment: 'forward',
        reason: `前一日写下的股债息差 z 使红利低波底仓从 ${pctTxt(p[col.wLvF2], 0)} 调到 ${pctTxt(lv, 0)}，${exec} 收盘调仓。`,
      })
    }
  }
  const afterBase = trades.filter(t => t.exec > baseDay).length
  const pendings = rows.at(-1)[col.shadow] === 0 && rows.at(-1)[col.gold] && rows.at(-1)[col.bull] ? 'buy' : rows.at(-1)[col.shadow] === 1 && rows.at(-1)[col.dead] ? 'sell' : null
  const last = rows.at(-1), asOf = rec.asOf
  const hsFw = rows.map(r => [r[col.date], r[col.h00300]]), lvFw = rows.map(r => [r[col.date], r[col.h20269]])
  const hsId = seriesIdOf({ code: 'h00300', venue: 'csindex', adjust: 'tr', part: 'forward-l110', sha: fwdSha })
  const lvId = seriesIdOf({ code: 'h20269', venue: 'csindex', adjust: 'tr', part: 'forward-l110', sha: fwdSha })
  const mkBars = (id, code, name, pairs) => buildBarSeries({
    seriesId: id, code, name, currency: 'CNY', adjust: 'tr', freq: 'D', rows: closeRows(pairs), dp: 2,
    source: `public/data/lv-timing-forward/l110.json 每个交易日记录的收盘（中证官网，全收益指数，无开高低）。截至记录日 ${asOf}，需随前推追加重跑导出。`,
    frozen: { file: FILES.forward, sha: fwdSha },
  }).series
  const bars = [mkBars(hsId, 'H00300', '沪深 300 全收益（H00300，前推记录）', hsFw), mkBars(lvId, 'H20269', '红利低波全收益（H20269，前推记录）', lvFw)]
  const missingTxt = rec.missing.length ? `漏记 ${rec.missing.length} 个交易日（${rec.missing.join('、')}），仓位沿用前一日` : '无漏记交易日'
  const triggerTxt = afterBase === 0 ? '基点之后没有新的买卖信号与底仓变化（已观察到零触发）' : `基点之后有 ${afterBase} 次仓位变化`
  const track = {
    entryId: 'l110-forward', rankId: 'l110', view: 'timing',
    identity: {
      study: 'L-110 前推（冻结规则，2026-12-01 起）', researchDir: 'docs/research/lv-timing-forward-2026-11-30',
      engine: 'scripts/lib/lv-timing-forward.mjs（记录脚本 scripts/lv-timing-forward-record.mjs）',
      candidate: 'C1 LV-F2（金叉次日收盘买、死叉当日收盘卖）',
      benchmark: '一直持有沪深 300 全收益（HOLD300，年费 0.2%）',
    },
    summary: {
      ruleText: '与历史修正版同一套仓位规则，但卖出时点是冻结 L-110 的原写法：死叉当日收盘卖出（买入当天就死叉才推迟一天），成本只按目标仓位的变化收取，不计漂移。红利低波 H20269 做底仓（30/50/70%），其余按沪深 300 影子择时。',
      windowLabel: `${rec.since} 至 ${rows.at(-1)[col.date]}（前推，${rec.summary?.tradingDays ?? rows.length - 1} 个交易日；基点 ${baseDay}）`,
      tradeCount: afterBase, winCount: null,
      current: `前推（${rows.at(-1)[col.date]}）：红利低波 ${pctTxt(last[col.wLvF2], 0)}、沪深 300 ${pctTxt(last[col.wHsF2], 0)}（影子择时${last[col.shadow] ? '持有中' : '空仓'}${pendings ? `；已出${pendings === 'buy' ? '买入' : '卖出'}信号待执行` : ''}）；${triggerTxt}；${missingTxt}`,
      currentAsOf: asOf,
      strategy: { cagr: null, mdd: null },
      benchmark: { label: '一直持有沪深 300 全收益', cagr: null, mdd: null },
      caveat: `前推只有 ${rows.length - 1} 个交易日，不足 20 个交易日不给年化；累计 LV-F2 ${signed(nav.at(-1) - 1)}、持有沪深 300 ${signed(hold.at(-1) - 1)}，只是读数。判定时点是 2029-11-30 之后（36 个月）。前推与历史修正版各自起算，不拼接。`,
    },
    segments: [{ kind: 'forward', from: rec.since, to: null, label: `正式前推（基点 ${baseDay} 收盘建仓，净值自此起 = 1）` }],
    series: [
      { seriesId: hsId, code: 'H00300', name: '沪深 300 全收益（H00300，前推记录）', role: 'traded' },
      { seriesId: lvId, code: 'H20269', name: '红利低波全收益（H20269，前推记录）', role: 'traded' },
    ],
    trades,
    positions: rows.map(r => [r[col.date], r[col.wHsF2]]).filter((p, i, a) => i === 0 || p[1] !== a[i - 1][1]),
    nav: { freq: 'D', strategy: rows.map((r, j) => [r[col.date], sig8(nav[j])]), benchmark: rows.map((r, j) => [r[col.date], sig8(hold[j])]) },
    overlays: [
      { id: 'lv-weight', label: '红利低波腿仓位（收盘后）', type: 'step', pane: 'sub', points: rows.map(r => [r[col.date], r[col.wLvF2]]).filter((p, i, a) => i === 0 || p[1] !== a[i - 1][1]) },
      { id: 'erp-z', label: '股债息差 z', type: 'line', pane: 'sub', points: rows.filter(r => r[col.z] !== null).map(r => [r[col.date], Math.round(r[col.z] * 1e3) / 1e3]) },
    ],
    reconcile: reconcileReadings({
      ref: `${FILES.forward} → days, nav.LVF2, nav.HOLD300, missing`,
      firstDay: rec.since, lastDay: rows.at(-1)[col.date],
      basis: '前推只有短区间读数，不报年化与回撤；核对净值与记录一致、日期与缺测',
      checks: [
        { name: '净值：由 days 独立重算的 LV-F2 与记录 nav.LVF2 相差 ≤ 1e-7', ok: maxDiff <= 1e-7, detail: `最大差 ${maxDiff.toExponential(2)}` },
        { name: '对照：沪深 300 持有重算与记录 nav.HOLD300 相差 ≤ 1e-7', ok: holdDiff <= 1e-7, detail: `最大差 ${holdDiff.toExponential(2)}` },
        { name: '首行是基点 flags=base，日期严格升序，其后都不早于 since', ok: rows[0][col.date] === baseDay && rows[0][col.flags].includes('base') && dates.every((d, i) => i === 0 || d > dates[i - 1]) && dates.slice(1).every(d => d >= rec.since) },
        { name: '末行日期 = 文件 asOf', ok: dates.at(-1) === asOf, detail: `${dates.at(-1)} / ${asOf}` },
        { name: '事件与仓位变化一一对应（基点建仓 + 之后每次影子或底仓变化）', ok: trades.length === 1 + afterBase },
        { name: `缺测与零触发分开记录：missing=${rec.missing.length} 个漏记日；基点后仓位变化 ${afterBase} 次`, ok: Array.isArray(rec.missing) },
      ],
    }),
    notes: [
      '未来的卖出时点（冻结规则）：持仓遇死叉当日收盘卖出；若买入当天就死叉，则推迟到下一交易日收盘卖出。买入始终是金叉且牛市的下一交易日收盘。事件由记录里的 shadow／dead／gold 状态逐行推出，不是按固定日期推。',
      '这是原 L-110 冻结规则的前推记录，与历史修正版（l110-corrected）规则不同（卖出时点、收费口径），净值各自起算，不拼接；修正版在 2013-12 至 2026-11 的收益不能当作前推结果。',
      '行情是两条全收益指数的收盘折线（记录里每日收盘）；成交价为空。净值与对照直接用记录文件的口径：基点收盘建仓，成本记入第一个收益日。',
      '「缺测」指记录文件 missing 里的漏记交易日；「零触发」指记录了、但没有新信号。两者分开显示：漏记日仓位沿用前一日，收益按两端收盘算。',
      '本条是静态快照，随前推追加需重跑导出；读数不足 20 个交易日时不给年化。',
    ],
  }
  void derive
  return { track, bars }
}

export function run({ dir = KLINE_DIR } = {}) {
  const out = buildL110()
  const sources = [
    source('csindex-index-perf', 'https://www.csindex.com.cn/csindex-home/perf/index-perf', null),
    source('l110-research', 'docs/research/three-strategies-2026-12-16', null),
    source('strategy-kline-export', 'scripts/strategy-kline/export-l110.mjs', null),
  ]
  const barsDir = path.join(dir, 'bars')
  const items = [
    ...out.bars.map(b => ({ rel: `bars/${b.seriesId}.json`, payload: b, opts: { asOf: b.bars.at(-1)[0], sources } })),
    ...Object.entries(out.manifests).map(([id, m]) => ({ rel: `bars/${id}.sources.json`, payload: m, opts: { asOf: m.finalSeries.last, sources } })),
    { rel: 'l110-corrected.json', payload: out.track, opts: { sources } },
    { rel: 'l110-forward.json', payload: out.forward, opts: { sources, asOf: out.forward.summary.currentAsOf } },
  ]
  // 前推分片 id 带文件摘要，每次重跑会换名：超限检查通过之后才清旧分片
  const results = stageAndWrite(items, {
    dir,
    beforeWrite: () => { if (fs.existsSync(barsDir)) for (const f of fs.readdirSync(barsDir)) if (/^h00300-csindex-tr-forward-l110-|^h20269-csindex-tr-forward-l110-/.test(f)) fs.rmSync(path.join(barsDir, f)) },
  })
  return { ...out, results }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const r = run()
  console.log(reconcileLine('l110-corrected', r.track.reconcile))
  console.log(`沪深 300 持有: expected ${r.stats.exp.hold.ann}%／${r.stats.exp.hold.dd}%  recomputed ${(r.stats.sHold.cagr * 100).toFixed(6)}%／${(r.stats.sHold.mdd * 100).toFixed(6)}%`)
  console.log(`年换手 expected ${r.stats.exp.turnYear ?? ''} recomputed ${r.stats.turnYear.toFixed(3)}`, JSON.stringify(r.stats.events))
  console.log('l110-forward reconcile:', JSON.stringify(r.forward.reconcile.checks.map(c => `${c.ok ? 'ok' : 'FAIL'} ${c.name}`)))
  for (const x of r.results) console.log(sizeLine(x))
}
