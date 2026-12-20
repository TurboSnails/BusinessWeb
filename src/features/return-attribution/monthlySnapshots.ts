import { z } from 'zod'
import { fingerprintOf } from '../invest-start/legacyPlan'
import { validateBook } from './book'
import { STORAGE_KEY } from './storage'
import { currencies, type ExternalFlow, type Ledger } from './types'

export const SNAPSHOT_KEY = 'businessweb:return-attribution:snapshots:v1'
export const MAX_SNAPSHOT_MONTHS = 240
const cents = z.string().regex(/^(?:0|[1-9]\d{0,39})$/)
const quantity = z.string().regex(/^(?:0|[1-9]\d{0,15})(?:\.\d{1,4})?$/).refine(v => /[1-9]/.test(v))
const rate = z.string().regex(/^(?:0|[1-9]\d{0,15})(?:\.\d{1,8})?$/).refine(v => /[1-9]/.test(v))
const position = z.strictObject({
  symbol: z.string().regex(/^[A-Z0-9][A-Z0-9.-]{0,23}$/), currency: z.enum(currencies), shares: quantity,
  price: z.string().regex(/^(?:0|[1-9]\d{0,16})(?:\.\d{1,8})?$/), valueFen: cents, valueCnyFen: cents,
})
const record = z.strictObject({
  month: z.string().regex(/^\d{4}-(?:0[1-9]|1[0-2])$/), asOf: z.iso.date(), savedAt: z.iso.datetime(),
  totals: z.strictObject({ securities: cents, cash: cents, ending: cents }),
  fx: z.strictObject({ CNY: z.literal('1'), USD: rate.optional(), HKD: rate.optional() }),
  positions: z.array(position).max(10000), ledgerFingerprint: z.string().regex(/^[0-9a-f]{8}$/),
})
export type MonthSnapshot = z.infer<typeof record>

function scaled(value: string, digits: number) {
  const [whole, frac = ''] = value.split('.')
  return BigInt(whole + frac.padEnd(digits, '0'))
}

// 账本填写的是原币总市值。保留原币分作核对，展示单价由总市值除以份额取八位小数。
function unitPrice(valueFen: bigint, shares: string) {
  const units = scaled(shares, 4)
  const price = (valueFen * 10000000000n + units / 2n) / units
  return (price / 100000000n) + '.' + (price % 100000000n).toString().padStart(8, '0')
}

function consistent(s: MonthSnapshot) {
  if (s.month !== s.asOf.slice(0, 7) || BigInt(s.totals.ending) !== BigInt(s.totals.cash) + BigInt(s.totals.securities)) return false
  let securities = 0n
  const seen = new Set<string>()
  for (const p of s.positions) {
    const id = p.currency + ':' + p.symbol
    const fx = s.fx[p.currency]
    if (seen.has(id) || !fx || unitPrice(BigInt(p.valueFen), p.shares) !== p.price) return false
    if ((BigInt(p.valueFen) * scaled(fx, 8) + 50000000n) / 100000000n !== BigInt(p.valueCnyFen)) return false
    securities += BigInt(p.valueCnyFen)
    seen.add(id)
  }
  return securities === BigInt(s.totals.securities)
}

const archive = z.strictObject({ version: z.literal(1), snapshots: z.array(record).max(MAX_SNAPSHOT_MONTHS) })
export function readSnapshots(storage: Storage) {
  const raw = storage.getItem(SNAPSHOT_KEY)
  if (raw === null) return { raw, snapshots: [] as MonthSnapshot[] }
  try {
    const { snapshots } = archive.parse(JSON.parse(raw))
    if (new Set(snapshots.map(s => s.month)).size !== snapshots.length || !snapshots.every(consistent)) throw new Error()
    return { raw, snapshots }
  } catch {
    throw new Error('本机月末快照损坏或版本不支持，已暂停保存。')
  }
}

// 固定字段次序，保留同日流水先后；之后的流水、当前报价和当前汇率不改历史指纹。
export function ledgerFingerprint(ledger: Ledger, asOf: string) {
  return fingerprintOf(ledger.entries.filter(e => e.date <= asOf).map(e => [
    e.id, e.date, e.kind, e.currency, e.amount, e.rate, e.fee, e.tax, e.symbol, e.shares,
    e.toCurrency, e.toAmount, e.toRate, e.note, e.decision?.market, e.decision?.code, e.decision?.at,
  ]))
}

export function saveSnapshot(storage: Storage, ledger: Ledger, options: {
  ledgerRaw: string | null; archiveRaw: string | null; overwrite: boolean; today: string
}) {
  const { raw, snapshots } = readSnapshots(storage)
  if (raw !== options.archiveRaw) {
    throw new Error('本机账本或快照已更改，请重新读取后核对。')
  }
  const month = ledger.asOf.slice(0, 7)
  const exists = snapshots.some(s => s.month === month)
  if (exists && !options.overwrite) throw new Error('该月已有快照，请确认覆盖。')
  if (!exists && snapshots.length >= MAX_SNAPSHOT_MONTHS) throw new Error('已达 240 个月上限，原有快照均已保留。')
  const report = validateBook(ledger, options.today)
  if (!ledger.entries.length || !report.totals) throw new Error('请补齐流水、期末市值和汇率后再保存快照。')
  const { securities, cash, ending } = report.totals
  const snapshot: MonthSnapshot = {
    month, asOf: ledger.asOf, savedAt: new Date().toISOString(), ledgerFingerprint: ledgerFingerprint(ledger, ledger.asOf),
    totals: { securities: String(securities), cash: String(cash), ending: String(ending) },
    fx: { ...ledger.rates, CNY: '1' },
    positions: report.positions.filter(p => p.shares !== '0').map(p => ({
      currency: p.currency, symbol: p.symbol, shares: p.shares, price: unitPrice(p.value!, p.shares),
      valueFen: String(p.value), valueCnyFen: String(p.valueCny),
    })),
  }
  if (!record.safeParse(snapshot).success || !consistent(snapshot)) throw new Error('期末估值无法核对，请复查账本。')
  const next = [...snapshots.filter(s => s.month !== month), snapshot].sort((a, b) => a.month.localeCompare(b.month))
  const nextRaw = JSON.stringify({ version: 1, snapshots: next })
  // 核算可能耗时；实际写入前再次核对两个本机键，避免静默覆盖其他标签页的修改。
  if (storage.getItem(SNAPSHOT_KEY) !== raw || storage.getItem(STORAGE_KEY) !== options.ledgerRaw) {
    throw new Error('本机账本或快照已更改，请重新读取后核对。')
  }
  storage.setItem(SNAPSHOT_KEY, nextRaw)
  return { raw: nextRaw, snapshots: next }
}

export function historicalLedger(ledger: Ledger, snapshot: MonthSnapshot): Ledger {
  const entries = ledger.entries.filter(e => e.date <= snapshot.asOf)
  return {
    version: 1, asOf: snapshot.asOf, entries, rates: snapshot.fx,
    marks: snapshot.positions.map(p => ({
      symbol: p.symbol, currency: p.currency, shares: p.shares,
      amount: (BigInt(p.valueFen) / 100n) + '.' + (BigInt(p.valueFen) % 100n).toString().padStart(2, '0'),
    })),
  }
}

function priorMonth(month: string) {
  const date = new Date(month + '-01T00:00:00Z')
  date.setUTCDate(0)
  return date.toISOString().slice(0, 7)
}
const dayNumber = (iso: string) => Date.parse(iso + 'T00:00:00Z') / 86400000

export function monthlyReturns(ledger: Ledger, snapshots: MonthSnapshot[], flows: ExternalFlow[] | undefined) {
  const byMonth = new Map(snapshots.map(s => [s.month, s]))
  const checked = new Map<string, boolean>()
  const isStale = (s: MonthSnapshot) => {
    if (!checked.has(s.month)) checked.set(s.month, s.ledgerFingerprint !== ledgerFingerprint(ledger, s.asOf))
    return checked.get(s.month)!
  }
  let month = ledger.asOf.slice(0, 7)
  return Array.from({ length: 12 }, () => {
    const current = month
    month = priorMonth(month)
    const start = byMonth.get(month)
    const end = byMonth.get(current)
    const beginning = start ? BigInt(start.totals.ending) : null
    const ending = end ? BigInt(end.totals.ending) : null
    const staleStart = !!start && isStale(start)
    const staleEnd = !!end && isStale(end)
    let net: bigint | null = null
    let result: number | null = null
    let status = '缺'
    if (staleStart || staleEnd) status = '待重核'
    else if (start && end && beginning !== null && ending !== null && flows) {
      // Modified Dietz：实际估值日之间按自然日计权，现金流在当天末发生。
      const last = dayNumber(end.asOf)
      const days = BigInt(last - dayNumber(start.asOf))
      let weighted = beginning * days
      net = 0n
      for (const f of flows) {
        if (f.date <= start.asOf || f.date > end.asOf) continue
        net += f.amount
        weighted += f.amount * BigInt(last - dayNumber(f.date))
      }
      if (weighted > 0n) {
        result = Number((ending - beginning - net) * days) / Number(weighted)
        status = '已核对'
      } else status = '加权本金不足'
    }
    return { month: current, start, end, staleStart, staleEnd, beginning, net, ending, rate: result, status }
  })
}
