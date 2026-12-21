// 策略 K 线公共库 · 目录 index.json 的生成（纯函数 + 扫描目录）。
import fs from 'node:fs'
import path from 'node:path'
import { readDatasetPayload } from '../../lib/dataset-envelope.mjs'
import { KLINE_DIR, ROOT, writeKlineFile } from './envelope.mjs'

/** 排名卡 id（strategy-ranking.ts 里 A/B/C 档的 16 张）与没有条目时的待办原因 */
export const RANK_CARDS = {
  l098: '第二批：港股高股息要从同一次 C2 计算投影含息月度净值，行情另取',
  l093: '第二批：转债双低月度名单在研究内存里，需拆出只读导出',
  l078: '受限数据只给汇总：含 AQR 管理期货收益，原研究限制逐月发布',
  v22: '第二批：宏观五档要从 heldPath(M) 导出月信号与净值',
  l004: '第二批',
  sellmay: '第二批：五月半仓用原 W_single / months_frac / run 导出',
  l117: '第二批',
  l110: '第二批：红利低波动态底仓需固定 git 对象或校验过的冻结副本',
  l152: '第二批：四腿暴露要从同一次 series/simulate 输出',
  l087: '第二批：跌停潮半仓要分历史锚点与前推两段',
  l141: '受限数据只给汇总：含 AQR 管理期货收益，且前推尚无正式收益月',
  l039: '第二批',
  l042: '第二批：风格轮动要从 weights/simulate 导出五对月度持仓',
  factors: '受限数据只给汇总：港股取不到扣费日路径，A 股验证集无净值轨迹',
  cny: '第二批：春节换仓要从 W_switch/run 导出逐年窗口',
  l069: '第二批',
}

/** 同一张卡内条目的展示顺序：原研究/整体结果 → 单标的/分腿 → 复现/代理回放 → 前推；第一个是默认打开的 */
export const ENTRY_ORDER = {
  l004: ['l004-all', 'l004-510300', 'l004-510500', 'l004-512100', 'l004-159915'],
  l039: ['l039-legacy', 'l039-replay', 'l039-forward'],
  l069: ['l069-silver', 'l069-forward'],
  l117: ['l117-c1-a', 'l117-c1-h', 'l117-forward'],
  v22: ['v22-monthly', 'v22-forward'],
  sellmay: ['sellmay-csi300'],
  cny: ['cny-switch'],
  l093: ['l093-c1', 'l093-forward'],
  l042: ['l042-r2', 'l042-r2-lockbox'],
  l098: ['l098-c2'],
  l110: ['l110-corrected', 'l110-forward'],
  l152: ['l152-base'],
  l087: ['l087-s1', 'l087-forward'],
}

/** 读者看得懂的条目标签（不出现内部 id）；未登记的条目退到「标的名 · 窗口说明」 */
export const ENTRY_LABELS = {
  'l004-all': '四只宽基合计（2018-01 起，研究主窗口）',
  'l004-510300': '沪深 300 ETF（510300）单只',
  'l004-510500': '中证 500 ETF（510500）单只',
  'l004-512100': '中证 1000 ETF（512100）单只',
  'l004-159915': '创业板 ETF（159915）单只',
  'l039-legacy': '比特币旧史（2012-03 至 2018-01，原研究判定段）',
  'l039-replay': '比特币复现期（2018-01 至 2026-11，只作复现）',
  'l039-forward': '比特币前推（2026-12 起，只记录）',
  'l069-silver': '金银比＋VIX 换白银（原研究 12 次切换）',
  'l069-forward': '金银比＋VIX 前推（2026-12-01 起，只记录读数）',
  'l117-c1-a': 'A 股月度仓位（沪深 300，原研究）',
  'l117-c1-h': '港股月度仓位（恒生指数，原研究）',
  'l117-forward': '三地四票前推（2027-01 起冻结，当前只有估计）',
  'v22-monthly': '宏观五档月度基线（1973-02 至 2026-10，研究窗口）',
  'v22-forward': '宏观五档前推（2026-11-23 起，只记录月档）',
  'sellmay-csi300': '沪深 300 五月半仓（2005 至 2026-11，原研究）',
  'cny-switch': '春节前后 3 日换中证 1000（22 个窗口，原研究）',
  'l093-c1': '转债双低：每月最低 20 只（2018-01 至 2026-11，原研究）',
  'l093-forward': '转债双低前推（2026-12 起，只记录读数）',
  'l042-r2': '风格轮动 R2：除美发达市场（1991-11 至 2023-10，主样本）',
  'l042-r2-lockbox': '风格轮动 R2：锁箱（2023-11 至 2026-09，只作确认）',
  'l098-c2': '港股高股息 ETF 3110 对盈富 2800（含息，2014-05 起）',
  'l110-corrected': '红利低波＋沪深 300 影子择时（LV-F2 修正版，原研究）',
  'l110-forward': '红利低波择时前推（2026-12-01 起）',
  'l152-base': '红利低波 512890 与四宽基择时各半（2020-01 起，原研究）',
  'l087-s1': '跌停潮半仓 S1（510300，2012-07 至 2023-10，原研究）',
  'l087-forward': '跌停潮半仓前推（2026-12-01 起，沪深 300 全收益）',
}

const clean = t => String(t).replace(/\bl\d{3}[-\w]*\s*·?\s*/g, '').trim()
const labelOf = t => {
  if (ENTRY_LABELS[t.entryId]) return ENTRY_LABELS[t.entryId]
  const name = t.series?.[0]?.name ?? ''
  const seg = t.segments?.find(s => s.kind !== 'warmup')
  return clean([name, seg?.label].filter(Boolean).join(' · ')) || '策略条目'
}

/** 没有研究窗口段（只有前推 / 空档）的条目是前推条目 */
const isForward = t => !(t.segments ?? []).some(s => s.kind !== 'forward' && s.kind !== 'gap')

const PREFIX = '研究窗口末'
/** 研究/回放条目的「现在」一律以「研究窗口末（日期）：」开头，避免被读成当前状态 */
function researchCurrent(t) {
  const cur = t.summary?.current
  if (!cur || isForward(t) || cur.startsWith(PREFIX)) return cur ?? null
  const day = t.reconcile?.recomputed?.lastDay ?? '?'
  // 研究条目里夹带的前推 / 当前估计说法（别的导出写的）不当作研究窗口末状态
  if (/前推|当前估计|影子/.test(cur)) return `${PREFIX}（${day}）：历史回放，现在的状态见前推条目`
  return `${PREFIX}（${day}）：${cur}`
}

/** l004 没有前推条目时，用站内影子运行（public/data/etf-timing-broad.json，只读）生成「现在」 */
export function shadowCurrentL004(file) {
  try {
    const raw = JSON.parse(fs.readFileSync(file, 'utf8'))
    const d = raw.data && !raw.items ? raw.data : raw
    const items = d.items ?? []
    if (!d.asOf || !items.length) return null
    const nameOf = i => i.index ?? i.name
    const held = items.filter(i => i.holding).map(nameOf)
    const flat = items.filter(i => !i.holding).map(nameOf)
    const pend = items.filter(i => i.pending).map(i => `${nameOf(i)}${i.pending.side === 'sell' ? '待卖出' : '待买入'}`)
    const env = typeof d.hs300Bull === 'boolean' ? `牛熊判定：${d.hs300Bull ? '牛市' : '熊市'}环境；` : ''
    return { asOf: d.asOf, text: `影子运行 ${d.asOf}：${env}持有 ${held.length ? held.join('、') : '无'}${flat.length ? `；空仓 ${flat.join('、')}` : ''}${pend.length ? `；${pend.join('、')}` : ''}` }
  } catch { return null }
}

/**
 * 排名卡折叠态的「现在」。契约里 rank 级没有 summary 字段，由 entries[0].summary.current 承载：
 * 优先取前推条目的 current；没有前推时 l004 取影子运行，其余写研究窗口末并注明目前没有前推记录。
 */
function rankCurrent(id, entries, tracks, opts) {
  const fwd = tracks.find(t => isForward(t) && t.summary?.current)
  if (fwd) return { current: fwd.summary.current, asOf: fwd.summary.currentAsOf ?? null }
  if (id === 'l004') { const s = shadowCurrentL004(opts.shadowL004); if (s) return { current: s.text, asOf: s.asOf } }
  const first = tracks[0]
  return { current: `${researchCurrent(first)}（目前没有前推记录）`, asOf: first.summary?.currentAsOf ?? first.reconcile?.recomputed?.lastDay ?? null }
}

/**
 * 从一组 StrategyTrack 生成目录载荷。
 * @param {object[]} tracks
 * @param {{shadowL004?: string}} [opts]
 * @returns {{index: {ranks: object}, asOf: string|null, problems: string[]}}
 */
export function buildIndex(tracks, opts = {}) {
  const problems = []
  const ranks = Object.fromEntries(Object.keys(RANK_CARDS).map(id => [id, { entries: [] }]))
  const byRank = Object.fromEntries(Object.keys(RANK_CARDS).map(id => [id, []]))
  let asOf = null
  for (const t of tracks) {
    const bad = []
    for (const k of ['entryId', 'rankId', 'view', 'summary', 'reconcile', 'series', 'identity']) if (!t[k]) bad.push(k)
    if (bad.length) { problems.push(`${t.entryId ?? '?'}：缺字段 ${bad.join('、')}`); continue }
    if (!(t.rankId in ranks)) { problems.push(`${t.entryId}：未知排名卡 ${t.rankId}`); continue }
    byRank[t.rankId].push(t)
    const last = t.reconcile?.recomputed?.lastDay
    if (last && (!asOf || last > asOf)) asOf = last
  }
  for (const [id, rank] of Object.entries(ranks)) {
    const order = ENTRY_ORDER[id] ?? []
    const key = t => (order.includes(t.entryId) ? order.indexOf(t.entryId) : isForward(t) ? 1000 : /replay|proxy/.test(t.entryId) ? 500 : order.length)
    const list = byRank[id].sort((a, b) => key(a) - key(b) || a.entryId.localeCompare(b.entryId))
    rank.entries = list.map(t => {
      const summary = { ...t.summary, current: researchCurrent(t), currentAsOf: t.summary.currentAsOf ?? t.reconcile?.recomputed?.lastDay ?? null }
      // 只有读数、还没有收益的条目：绩效一律 null，不写 0
      if (t.reconcile?.mode === 'readings-only') {
        summary.strategy = { cagr: null, mdd: null }
        summary.benchmark = { ...summary.benchmark, cagr: null, mdd: null }
      }
      return { entryId: t.entryId, label: labelOf(t), view: t.view, summary }
    })
    if (list.length) {
      const r = rankCurrent(id, rank.entries, list, opts)
      rank.entries[0].summary.current = r.current
      rank.entries[0].summary.currentAsOf = r.asOf
    }
    else rank.pending = RANK_CARDS[id]
  }
  return { index: { ranks }, asOf, problems }
}

/** 扫描目录下的条目文件（不含 index.json 与 bars/） */
export function readTracks(dir = KLINE_DIR) {
  return fs.readdirSync(dir)
    .filter(f => f.endsWith('.json') && f !== 'index.json')
    .sort()
    .map(f => ({ file: f, track: readDatasetPayload(path.join(dir, f), null) }))
}

/**
 * 扫描、校验并写 index.json。校验：文件名 = entryId；引用的 bars 文件存在；对账存在。
 * 有问题就抛错、不写文件。
 */
export function writeIndex(dir = KLINE_DIR) {
  const found = readTracks(dir)
  const problems = []
  for (const { file, track } of found) {
    if (!track || `${track.entryId}.json` !== file) problems.push(`${file}：entryId 与文件名不一致`)
    for (const s of track?.series ?? []) {
      if (!fs.existsSync(path.join(dir, 'bars', `${s.seriesId}.json`))) problems.push(`${file}：缺行情分片 bars/${s.seriesId}.json`)
    }
  }
  const { index, asOf, problems: p2 } = buildIndex(found.map(f => f.track).filter(Boolean), { shadowL004: path.join(ROOT, 'public/data/etf-timing-broad.json') })
  problems.push(...p2)
  if (problems.length) throw new Error(`index 生成失败：\n${problems.join('\n')}`)
  const res = writeKlineFile('index.json', index, { dir, asOf })
  return { ...res, index }
}
