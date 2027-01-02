import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { gunzipSync } from 'node:zlib'

const FROM = '2019-12-31'
const THROUGH = '2026-11-27'
const ARCHIVE = 'etf-adjust-audit-2026-11-30/inputs-raw.json.gz'
const ARCHIVE_SHA = '4861241a8798840efdd5914c4ad7a3e2cf07c6ed1428e1dd550b056c3e8fa3da'
export const LOWVOL_SPLIT_DAY = '2021-10-22'
const SPLIT = { date: LOWVOL_SPLIT_DAY, ratio: '1:2.0000', type: '份额分拆' }
const ETF_NOTICES = [
  {
    code: '512890',
    purpose: 'schedule',
    publishedOn: '2021-10-13',
    file: '512890-split-plan.pdf',
    url: 'https://static.cninfo.com.cn/finalpage/2021-10-13/1211245550.PDF',
    sha256: '3a2321b4bd1c52e69287304229be01eb4d04a7c51e8064c518f5f4597ed9b47e',
  },
  {
    code: '512890',
    purpose: 'confirmation',
    publishedOn: '2021-10-25',
    file: '512890-split-confirmation.pdf',
    url: 'https://www.sse.com.cn/disclosure/fund/announcement/c/new/2021-10-25/512890_20211025_1_lJ5GeyLb.pdf',
    sha256: '4e224e9585dcb6bb0151fd5b043f9df201724a819a2bc722181c54db4e1821b9',
  },
  {
    code: '512100',
    purpose: 'schedule',
    publishedOn: '2022-08-26',
    file: '512100-consolidation-plan.pdf',
    url: 'https://www.sse.com.cn/disclosure/fund/announcement/c/new/2022-08-26/512100_20220826_1_DvbMgABI.pdf',
    sha256: '35f4721338d5138b45d4c799cfa85ea280bd4ee4b95adbedb8760b44ad41275e',
  },
  {
    code: '512100',
    purpose: 'confirmation',
    publishedOn: '2022-09-05',
    file: '512100-consolidation-confirmation.pdf',
    url: 'https://www.sse.com.cn/disclosure/fund/announcement/c/new/2022-09-05/512100_20220905_1_UJdHwEYe.pdf',
    sha256: '372ef67c3976934266b5c390bb3e068895541f9d3c825318213fbdcd787c9316',
  },
  {
    code: '159915',
    purpose: 'schedule',
    publishedOn: '2021-02-08',
    file: '159915-vote-suspension.pdf',
    url: 'https://pdf.dfcfw.com/pdf/H2_AN202102081459963456_1.pdf?1612777675000.pdf=',
    sha256: '0f1d58f291f3076842a89a252cb3a7c9d632d469fbf3b5953548e923796f5e1c',
  },
]
const BROAD_GAPS = {
  '510300': [],
  '510500': [],
  '512100': ['2022-09-02'],
  '159915': ['2021-02-08'],
}

function assertOrderedWindow(days, label) {
  if (days[0] !== FROM || days.at(-1) !== THROUGH) throw new Error(label + ' 日期范围不足')
  if (days.some((day, i) => i > 0 && day <= days[i - 1])) throw new Error(label + ' 日期重复或逆序')
}

function matchQuoteDays(snapshot, key, cnDays, cnCalendar, expectedGaps) {
  const rows = snapshot.kline[key]
  if (!Array.isArray(rows)) throw new Error(key + ' 缺少行情记录')
  const days = rows.map(([day]) => day).filter(day => day >= FROM && day <= THROUGH)
  assertOrderedWindow(days, key)
  const quotes = new Set(days)
  if (days.some(day => !cnCalendar.has(day))) throw new Error(key + ' 存在非交易日报价')
  const gaps = cnDays.filter(day => !quotes.has(day))
  if (gaps.length !== expectedGaps.length || gaps.some((day, i) => day !== expectedGaps[i])) {
    throw new Error(key + ' 报价缺口与已核对记录不符')
  }
  return { days, gaps }
}

function verifyNotice(bytes, notice) {
  if (!bytes.subarray(0, 5).equals(Buffer.from('%PDF-')) ||
      createHash('sha256').update(bytes).digest('hex') !== notice.sha256) {
    throw new Error(notice.file + ' 与已核对的公告版本不符')
  }
}

export async function prepareChinaEtfNotices(local, download = fetch) {
  mkdirSync(local, { recursive: true })
  for (const notice of ETF_NOTICES) {
    const path = join(local, notice.file)
    if (!existsSync(path)) {
      const response = await download(notice.url, { signal: AbortSignal.timeout(30000) })
      if (!response.ok) throw new Error(notice.file + ' 下载失败，HTTP ' + response.status)
      const bytes = Buffer.from(await response.arrayBuffer())
      verifyNotice(bytes, notice)
      try {
        writeFileSync(path, bytes, { flag: 'wx', mode: 0o600 })
      } catch (error) {
        if (error.code !== 'EEXIST') throw error
      }
    }
    verifyNotice(readFileSync(path), notice)
  }
}

export function checkChinaEtfNotices(local, quotes) {
  for (const notice of ETF_NOTICES) verifyNotice(readFileSync(join(local, notice.file)), notice)
  return {
    zone: 'Asia/Shanghai',
    notices: ETF_NOTICES.map(notice => ({ ...notice, publishedAt: null })),
    events: matchChinaEtfEvents(quotes),
  }
}

// 将人工核读的公告条款与报价对照。此函数只比较日期、比例，原件核验由上面的入口负责。
export function matchChinaEtfEvents(quotes) {
  const unitsPer100000 = 36555
  const events = {
    '512890': {
      reason: 'unit-split',
      recordOn: '2021-10-21',
      tradingSuspendedOn: LOWVOL_SPLIT_DAY,
      unitsRegisteredOn: LOWVOL_SPLIT_DAY,
      unitsPerOldUnit: 2,
      tradingResumedOn: '2021-10-25',
      brokerUnitsQueryableFrom: '2021-10-25',
      brokerUnitsAvailableAt: null,
    },
    '512100': {
      reason: 'unit-consolidation',
      recordOn: '2022-09-01',
      tradingSuspendedOn: '2022-09-02',
      unitsRegisteredOn: '2022-09-02',
      unitsPerOldUnit: unitsPer100000 / 100000,
      roundFractionalUnitsUp: true,
      tradingResumedOn: '2022-09-05',
      brokerUnitsQueryableFrom: '2022-09-05',
      brokerUnitsAvailableAt: null,
    },
    '159915': {
      reason: 'unitholder-vote-count',
      tradingSuspendedOn: '2021-02-08',
      resumptionScheduledTime: '10:30:00',
      // 公告给的是决议披露日上午 10:30。日线只核对下一报价日。
      nextQuoteOn: '2021-02-09',
    },
  }
  const { split, broadQuoteNeighbors } = quotes
  const lowVol = events['512890']
  if (split.date !== lowVol.tradingSuspendedOn || split.ratio !== '1:2.0000' ||
      split.previousQuote !== lowVol.recordOn || split.nextQuote !== lowVol.tradingResumedOn) {
    throw new Error('512890 公告中的拆分与停复牌日期和原始报价不符')
  }
  // 原档案仅保留四位小数。按十进制进位，直接对浮点数 0.36555 做 toFixed 会得到 0.3655。
  const merger = events['512100']
  const roundedRatio = (Math.round(unitsPer100000 / 10) / 10000).toFixed(4)
  if (quotes.consolidation.date !== merger.unitsRegisteredOn ||
      quotes.consolidation.ratio !== '1:' + roundedRatio) {
    throw new Error('512100 公告中的合并日期或比例与原始报价不符')
  }
  for (const code of ['512100', '159915']) {
    const event = events[code]
    const [day] = quotes.broadMissing[code]
    const { previousQuote, nextQuote } = broadQuoteNeighbors[code]
    if (day !== event.tradingSuspendedOn || nextQuote !== (event.tradingResumedOn ?? event.nextQuoteOn) ||
        (event.recordOn && previousQuote !== event.recordOn)) {
      throw new Error(code + ' 公告中的停复牌日期和原始报价不符')
    }
  }
  return events
}

// 原始报价日与交易所开市日分别核对。拆分及缺价仅用于标记日期，不能据此认定成交。
export function checkChinaQuotes(research, cnDays) {
  assertOrderedWindow(cnDays, 'XSHG')
  const raw = readFileSync(join(research, ARCHIVE))
  if (createHash('sha256').update(raw).digest('hex') !== ARCHIVE_SHA) throw new Error('A 股原始报价档案版本与记录不符')
  const snapshot = JSON.parse(gunzipSync(raw))
  const splits = snapshot.fhsp['512890']?.splits
  if (splits?.length !== 1 || Object.entries(SPLIT).some(([key, value]) => splits[0][key] !== value)) {
    throw new Error('512890 拆分记录与已核对记录不符')
  }
  const consolidations = snapshot.fhsp['512100']?.splits
  if (consolidations?.length !== 1 || consolidations[0].type !== '份额折算') {
    throw new Error('512100 合并记录与已核对记录不符')
  }
  const cnCalendar = new Set(cnDays)
  const expectedGaps = [SPLIT.date]
  const lowVol = matchQuoteDays(snapshot, '512890_fqt0', cnDays, cnCalendar, expectedGaps)
  matchQuoteDays(snapshot, '512890_fqt1', cnDays, cnCalendar, expectedGaps)
  matchQuoteDays(snapshot, '512890_fqt2', cnDays, cnCalendar, expectedGaps)
  const broadMissing = {}, broadQuoteNeighbors = {}
  for (const [code, gaps] of Object.entries(BROAD_GAPS)) {
    const { days } = matchQuoteDays(snapshot, code + '_fqt0', cnDays, cnCalendar, gaps)
    broadMissing[code] = gaps
    if (gaps.length) {
      const next = days.findIndex(day => day > gaps[0])
      broadQuoteNeighbors[code] = { previousQuote: days[next - 1], nextQuote: days[next] }
    }
  }
  const nextQuoteIndex = lowVol.days.findIndex(day => day > SPLIT.date)
  return {
    start: FROM,
    end: THROUGH,
    missing: lowVol.gaps,
    broadMissing,
    broadQuoteNeighbors,
    consolidation: consolidations[0],
    split: {
      ...SPLIT,
      previousQuote: lowVol.days[nextQuoteIndex - 1],
      nextQuote: lowVol.days[nextQuoteIndex],
    },
  }
}
