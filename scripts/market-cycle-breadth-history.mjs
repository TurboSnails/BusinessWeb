// 成分股 MA200 宽度的逐期留档：market-cycle-breadth.json 只有当期快照 + 4 周前对照，这里把每次采到的新读数只追加地记下来。
// - 只追加：某指数的新统一观测日晚于已记最后一条时才追加；同一观测日、更早观测日都不改动已有记录（不回写、不重算）。
// - 每条带当时的统一观测日、对照日、名单（universeId + 名单日）、覆盖与是否达到计票门槛（同 automation.ts 的 95% 门禁，
//   不含「距今 14 天」这一条——那是读取时的时效判断，不是采集时的属性）。
// - 宽度为 null（覆盖未达门槛、尚在分批补齐）的快照不记。
// - 只描述，不参与投票；页面画「自 YYYY-MM-DD 起积累」的走势，不叠加之后的价格或收益。
// 由 market-cycle-report.mjs 的 writeReport 在每次周期更新末尾调用（工作流 git add public/data/market-cycle*.json 会带上）。
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { writeDatasetFile } from './lib/dataset-specs.mjs'

export const HISTORY_FILE = fileURLToPath(new URL('../public/data/market-cycle-breadth-history.json', import.meta.url))
export const BREADTH_FILE = fileURLToPath(new URL('../public/data/market-cycle-breadth.json', import.meta.url))
export const MAX_ENTRIES = 1040 // 每指数上限：每周两条也够十年
const MARKETS = ['csi300', 'hsi', 'hstech', 'spx', 'ndx']
const isDate = s => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s
const finite = x => typeof x === 'number' && Number.isFinite(x)

/** 与 automation.ts 的宽度门禁一致：次新股（≤10%）移出分母后，有效样本与覆盖都需 ≥95%。 */
export function qualifiedReading(b) {
  const measurable = b.total - (b.newListings && b.newListings <= b.total * 0.1 ? b.newListings : 0)
  return b.kind === 'observed' && b.coverage >= 0.95 && measurable > 0 && b.eligible / measurable >= 0.95 && finite(b.breadth) && finite(b.priorBreadth)
}

/** 采集端 detail 里写着「对照日 YYYY-MM-DD」；没有就记 null。 */
export const priorDateOf = detail => /对照日\s*(\d{4}-\d{2}-\d{2})/.exec(String(detail ?? ''))?.[1] ?? null

function entryOf(b, recordedAt) {
  return {
    observationDate: b.observationDate, priorDate: priorDateOf(b.detail), breadth: b.breadth, priorBreadth: finite(b.priorBreadth) ? b.priorBreadth : null,
    universeId: b.universeId, universeDate: b.universeDate, kind: b.kind, coverage: b.coverage, eligible: b.eligible, total: b.total,
    newListings: b.newListings ?? 0, qualified: qualifiedReading(b), recordedAt,
  }
}

/**
 * 纯函数：previous 为已发布的留档（可带外壳，可为 null），snapshot 为当前宽度快照载荷。返回新留档与本次追加条数。
 * 旧记录原样保留（只按观测日排序去重），新读数只在晚于该指数最后一条时追加。
 */
export function appendBreadthHistory(previous, snapshot, now = new Date().toISOString()) {
  const old = previous && previous.schemaVersion === 1 && previous.markets && typeof previous.markets === 'object' ? previous.markets : {}
  const markets = {}
  let appended = 0
  for (const market of MARKETS) {
    const kept = (Array.isArray(old[market]) ? old[market] : []).filter(e => e && isDate(e.observationDate) && finite(e.breadth))
      .sort((a, b) => a.observationDate.localeCompare(b.observationDate))
      .filter((e, i, a) => i === 0 || e.observationDate !== a[i - 1].observationDate)
    const b = snapshot?.markets?.[market]
    const last = kept.at(-1)?.observationDate ?? ''
    const fresh = b && isDate(b.observationDate) && finite(b.breadth) && b.observationDate > last && b.observationDate <= now.slice(0, 10)
    const list = fresh ? [...kept, entryOf(b, now)] : kept
    if (fresh) appended++
    if (list.length) markets[market] = list.slice(-MAX_ENTRIES)
  }
  const firsts = Object.values(markets).map(list => list[0].recordedAt?.slice(0, 10)).filter(isDate).sort()
  const startedAt = isDate(previous?.startedAt) ? previous.startedAt : firsts[0] ?? now.slice(0, 10)
  return { history: { schemaVersion: 1, generatedAt: now, startedAt, markets }, appended }
}

/**
 * 一次性回填：从已留档的周报（market-cycle-report.json，每周当时记录、未重算）取各指数宽度维度的当期读数。
 * 只取当时实际计票（available）的宽度行；名单日、对照日、覆盖从当时的说明文字解析；recordedAt 用当周周报的决策时间。
 * 仅在留档文件尚不存在时由 --seed-from-report 调用；常规更新只走 appendBreadthHistory。
 */
export function seedFromReport(report) {
  const markets = {}
  for (const record of Array.isArray(report?.records) ? report.records : []) {
    for (const market of MARKETS) {
      const row = record?.markets?.[market]?.rows?.find(r => r?.id === 'breadth')
      const v = row?.values
      if (!row?.available || !isDate(row.date) || !finite(v?.breadth)) continue
      const cover = /有效覆盖(\d+)\/(\d+)只（([\d.]+)%）/.exec(row.detail ?? '')
      const entry = {
        observationDate: row.date, priorDate: priorDateOf(row.methodDetail), breadth: v.breadth, priorBreadth: finite(v.priorBreadth) ? v.priorBreadth : null,
        universeId: `${market}-constituents`, universeDate: /成分名单快照\s*(\d{4}-\d{2}-\d{2})/.exec(row.methodDetail ?? '')?.[1] ?? null, kind: 'observed',
        coverage: cover ? Number((Number(cover[3]) / 100).toFixed(4)) : null, eligible: cover ? Number(cover[1]) : null, total: cover ? Number(cover[2]) : null,
        newListings: null, qualified: true, recordedAt: record.decisionAt, seed: 'market-cycle-report',
      }
      ;(markets[market] ??= []).push(entry)
    }
  }
  for (const list of Object.values(markets)) list.sort((a, b) => a.observationDate.localeCompare(b.observationDate))
  for (const [m, list] of Object.entries(markets)) markets[m] = list.filter((e, i) => i === 0 || e.observationDate !== list[i - 1].observationDate)
  return { schemaVersion: 1, startedAt: Object.values(markets).map(l => l[0]?.recordedAt?.slice(0, 10)).filter(isDate).sort()[0] ?? null, markets }
}

const readJson = file => { try { return JSON.parse(readFileSync(file, 'utf8')) } catch { return null } }

/** 读当前宽度快照与已发布留档，追加后按统一外壳写回（内容除生成时间外没变就不动文件）。 */
export function writeBreadthHistory({ breadthFile = BREADTH_FILE, historyFile = HISTORY_FILE, now = new Date().toISOString() } = {}) {
  const snapshot = readJson(breadthFile)
  if (!snapshot || snapshot.schemaVersion !== 1) throw new Error('宽度快照不可读，未追加')
  const previous = readJson(historyFile)
  const { history, appended } = appendBreadthHistory(previous, snapshot, now)
  if (!appended && previous) return { history: previous, appended }
  writeDatasetFile(historyFile, history, {}, { key: 'market-cycle-breadth-history.json' })
  return { history, appended }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv.includes('--seed-from-report')) {
    if (readJson(HISTORY_FILE)) throw new Error('留档已存在，不再回填')
    const seed = seedFromReport(readJson(fileURLToPath(new URL('../public/data/market-cycle-report.json', import.meta.url))))
    writeDatasetFile(HISTORY_FILE, { ...seed, generatedAt: new Date().toISOString() }, {}, { key: 'market-cycle-breadth-history.json' })
  }
  const { history, appended } = writeBreadthHistory()
  console.log(`宽度留档：本次追加 ${appended} 条；${Object.entries(history.markets ?? {}).map(([m, l]) => `${m} ${l.length}条`).join('，')}`)
}
