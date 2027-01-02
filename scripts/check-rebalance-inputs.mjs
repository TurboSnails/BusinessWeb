// E2 立项前只查文件身份、时点和覆盖。没有信号、订单或收益计算，不修改旧审计。
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import { gunzipSync } from 'node:zlib'
import { checkChinaEtfNotices, checkChinaQuotes, LOWVOL_SPLIT_DAY, prepareChinaEtfNotices } from './lib/rebalance-cn.mjs'
import { SIGNAL_FROM, spyPaymentConflicts, verifyPayments, verifyQuotes } from './lib/rebalance-us.mjs'
import { h10ReleaseUrl, parseH10ReleaseDate, parseH10Row } from './lib/fed-h10.mjs'

const ROOT = fileURLToPath(new URL('../', import.meta.url))
const LOCAL = 'research-py/data/raw/.staging/rebalance-e2'
const FX = 'h10-cn-20261130.csv'
const R2 = 'L-078_R2-live2021.csv'
const R2_TIERS = 'series/v22-tiers.csv'
const R2_SIGNAL_FROM = '1986-12'
const R2_SIGNAL_THROUGH = '2026-10'
const R2_EXPOSURE = [0.30, 0.50, 0.70, 0.85, 1.00]
const FROZEN = {
  us: '9072916140420ca5fb4358cd0de3ff1cf020f5a1cfa893351b4bf10565422285',
  cn: '48e96b81ec64d4ada48960bec6facda5d3da2583d457140c63270cdf0c22f2e2',
  alt: '753d20c01a80b889ede6a5931545e55622cb1520e5bae041453996369625ba96',
}
const RELEASE = '2026-11-30'
const FROM = '2019-12-31'
const THROUGH = '2026-11-27'
const FX_SHA = '88c8aaaa39774f50c9761e8b12caecbe2d856e1f81e615e7a893d98157b7be43'
const sha = data => createHash('sha256').update(data).digest('hex')

function checked(path, expected) {
  const bytes = readFileSync(path)
  if (sha(bytes) !== expected) throw new Error('版本与记录不符，拒绝替换')
  return bytes
}

// 按周报发布时刻记录，同纽约时间的 labkit 面板可直接用 available_at。
// 该周数据只供补历史估值，不能拿周五的观测在周五执行。
export function fxCsv(html) {
  if (parseH10ReleaseDate(html) !== RELEASE) throw new Error('H.10 周报期次不符')
  if (!/CHINA,\s+P\.R\.\s*<\/th>\s*<td[^>]*>\s*YUAN\s*<\/td>/i.test(html)) throw new Error('未找到人民币报价')
  const rows = parseH10Row(html, 'CHINA, P.R.')
  const days = ['2026-11-23','2026-11-24','2026-11-25',THROUGH]
  if (rows.length !== days.length || rows.some(([d, v], i) => d !== days[i] || !(v > 0))) throw new Error('H.10 观测日或汇率异常')
  return 'observation_date,available_at,DEXCHUS\n' + rows.map(([d, v]) => `${d},${RELEASE} 16:15:00,${v.toFixed(4)}\n`).join('')
}

export function storeSupplement(path, csv, expected = FX_SHA) {
  if (sha(csv) !== expected) throw new Error('H.10 版本有变化，先复核来源')
  mkdirSync(dirname(path), { recursive: true })
  try {
    writeFileSync(path, csv, { flag: 'wx', mode: 0o600 })
  } catch (error) {
    if (error.code !== 'EEXIST') throw error
    checked(path, expected)
  }
}

function frozenHash(dir, name, manifestSha) {
  const manifest = join(dir, 'FREEZE.md')
  const lines = (manifestSha ? checked(manifest, manifestSha) : readFileSync(manifest)).toString('utf8').split(/\r?\n/)
  const hashes = lines.map(l => /^([a-f0-9]{64})\s+(?:\.\/)?(.+)$/.exec(l)).filter(m => m?.[2] === name)
  if (hashes.length !== 1) throw new Error('冻结清单没有唯一对应项')
  return hashes[0][1]
}

export function verifySeries(dir, name, path = join(dir, name), manifestSha) {
  const [header, ...rows] = checked(path, frozenHash(dir, name, manifestSha)).toString('utf8').trimEnd().split(/\r?\n/)
  if (!header.startsWith('date,') || !rows.length) throw new Error('缺少日期列或记录')
  return rows.map((row, i) => {
    const d = row.slice(0, 10)
    if (!/^\d{4}-\d{2}-\d{2},/.test(row) || !Number.isFinite(Date.parse(d)) ||
      new Date(d).toISOString().slice(0, 10) !== d || (i && rows[i - 1].slice(0, 10) >= d)) throw new Error('日期无效、重复或逆序')
    return d
  })
}

function snapshotPath(root, digest) {
  return join(root, 'research-py/.snapshots', digest.slice(0, 2), digest)
}

export function verifyR2Series(root, us, explicitPath, manifestSha = FROZEN.us) {
  const preferred = explicitPath ?? join(root, LOCAL, R2)
  try {
    return { dates: verifySeries(us, R2, preferred, manifestSha), source: explicitPath ? 'explicit' : 'staging' }
  } catch (error) {
    if (error.code !== 'ENOENT' || error.path !== preferred) throw error
    const snapshot = snapshotPath(root, frozenHash(us, R2, manifestSha))
    try {
      return { dates: verifySeries(us, R2, snapshot, manifestSha), source: 'snapshot' }
    } catch (snapshotError) {
      if (snapshotError.code === 'ENOENT' && snapshotError.path === snapshot) throw error
      throw snapshotError
    }
  }
}

function input(dir, file, expected) {
  const raw = checked(join(dir, file), expected)
  return JSON.parse(file.endsWith('.gz') ? gunzipSync(raw) : raw.toString('utf8'))
}

const US_DATA = 'short-term-bond-end-2026-12-25/data'

function exchangeDays(research) {
  const { days } = input(join(research, US_DATA), 'calendar.json.gz', '8ba2930b735dab623e37ed39d52f014202cee64c6aa92c51faf3d174a719a593')
  for (const name of ['XNYS', 'XSHG']) {
    const market = days[name]
    if (market.some((d, i) => i && market[i - 1] >= d) || !market.includes(FROM) || !market.includes(THROUGH))
      throw new Error(name + ' 交易日历异常')
  }
  return days
}

// 复用 L-249 的日线，按交易所日历逐日核对。除息和派付分别使用 L-279 与 L-396 的日期表。
export function checkSignals(research, calendar = exchangeDays(research)) {
  const days = calendar.XNYS.filter(d => d >= SIGNAL_FROM && d <= THROUGH)
  if (days[0] !== SIGNAL_FROM || days.at(-1) !== THROUGH) throw new Error('美股交易日历覆盖不足')
  const dir = join(research, US_DATA)
  const spy = input(research, 'short-term-mix-rebalance-2026-12-26/spy.json', '78922b386ae9135cb2371c165c906ab8c0ec3a14f3fdba62922d9cb5570140be')
  const ief = input(dir, 'cash.json.gz', 'faf65b77afe631f21da8e2e0cc2785ffca6c01952a642372365d6e2af170ff74').IEF
  const spyPay = input(research, 'short-term-cash-demand-2026-12-27/spy-pay.json', '92ed38dd434e5994287f287e5a9247aa7ac864509f731d731a81876131eb3c34')
  const iefPay = input(research, 'short-term-etf-pay-2026-12-29/payments.json', '7c48b22b33694e5c9e444854a5e50ac13453593905f67637d83524592d144c73').IEF
  if (iefPay.url !== ief.url) throw new Error('IEF 两版派息表来源不同')
  for (const [ticker, hash] of [
    ['SPY', '6df5610055220a822b70f056aab6ed0a063d77bcffb7171b0922b28aa40ce758'],
    ['IEF', '9f327e395a6d593e3a4930920b9b1a45ce94ef76c12c7c1ab070ccb0eb4f8ec7'],
  ]) verifyQuotes(ticker, input(dir, ticker + '.json.gz', hash), days)
  const distributions = {
    SPY: {
      ...verifyPayments('SPY', spy.cash, Object.entries(spyPay).map(([d, pay]) => [d, null, pay]), days),
      conflicts: spyPaymentConflicts(spyPay, days),
    },
    IEF: verifyPayments('IEF', ief.div, iefPay.events, days),
  }
  return { start: days[0], end: days.at(-1), days: days.length, distributions }
}

function requireDays(series, expected, label) {
  const size = Math.max(series.length, expected.length)
  for (let i = 0; i < size; i++) {
    if (series[i] !== expected[i])
      throw new Error(label + ' 日期不符，应为 ' + (expected[i] ?? '结束') + '，实际 ' + (series[i] ?? '结束'))
  }
}

// 仅比较原表各自的记录日。时间线不同步时，不作插值，也不构造可成交价格。
export function compareCalendars(series, calendars) {
  const dates = {}
  for (const [name, all] of Object.entries(series)) {
    const days = all.filter(d => d >= FROM && d <= THROUGH)
    if (days[0] !== FROM || days.at(-1) !== THROUGH) throw new Error(name + ' 日期范围不足')
    if (calendars) {
      const market = name === 'HOLD_SPX' || name === R2 ? 'XNYS' : 'XSHG'
      const expected = calendars[market].filter(d => d >= FROM && d <= THROUGH &&
        !(name === 'L-149_etf512890' && d === LOWVOL_SPLIT_DAY))
      requireDays(days, expected, name + ' ' + market)
    }
    dates[name] = new Set(days)
  }
  const cn = dates['L-152_yearly'], us = dates.HOLD_SPX
  const difference = (a, b) => [...a].filter(d => !b.has(d))
  for (const [name, days] of Object.entries(dates)) {
    if (days === us || name === R2 || name === 'L-149_etf512890') continue
    if (days.size !== cn.size || difference(days, cn).length) throw new Error(name + ' 与 A 股合成组合日期不符')
  }
  const lowVol = dates['L-149_etf512890']
  const missing = difference(cn, lowVol)
  if (missing.length !== 1 || missing[0] !== LOWVOL_SPLIT_DAY || difference(lowVol, cn).length)
    throw new Error('512890 拆分日缺口与旧审计不符')
  return { usOnly: difference(us, cn).length, cnOnly: difference(cn, us).length, missing }
}

// 冻结表的 scores 列是带引号的内嵌逗号，按 CSV 列而非裸逗号定位 tier。
export function checkR2Tiers(csv) {
  const [header, ...rows] = csv.trimEnd().split(/\r?\n/)
  const columns = header.split(',')
  const tierColumn = columns.indexOf('tier')
  if (columns[0] !== '' || tierColumn < 1 || tierColumn !== columns.lastIndexOf('tier') || !rows.length) {
    throw new Error('R2 档位表须有月份索引和唯一的 tier 列')
  }
  const months = rows.map(row => {
    const fields = row.split(/,(?=(?:[^"]*"[^"]*")*[^"]*$)/)
    const month = fields[0]
    if (fields.length !== columns.length || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month) || !/^[0-4]$/.test(fields[tierColumn])) {
      throw new Error('R2 档位月份或编号无效 ' + month)
    }
    return month
  })
  const monthIndex = month => Number(month.slice(0, 4)) * 12 + Number(month.slice(5))
  if (months.some((month, i) => i > 0 && monthIndex(month) !== monthIndex(months[i - 1]) + 1)) {
    throw new Error('R2 档位月份缺漏、重复或逆序')
  }
  if (months[0] > R2_SIGNAL_FROM || months.at(-1) < R2_SIGNAL_THROUGH) {
    throw new Error('R2 档位表未覆盖原脚本所需月份')
  }
  return {
    from: months[0],
    through: months.at(-1),
    requiredFrom: R2_SIGNAL_FROM,
    requiredThrough: R2_SIGNAL_THROUGH,
    tierColumn: 'tier',
    legacyFirstDataColumn: columns[1],
    equityWeightsByTier: [...R2_EXPOSURE],
    releaseTimesVerified: false,
  }
}

// 只清点旧版 run_b.py 中 R2 路径用到的材料。没有执行历史脚本或从行情重新合成净值。
function recoveryInputs(root, us, raw) {
  const matched = [], missing = [], mismatch = []
  let tiers
  const materials = [
    R2_TIERS, 'fred_DTB3.csv', 'fred_TB3MS.csv', 'kf_F-F_Research_Data_Factors_daily.zip',
    'y_DBMF.json', 'y_GSPC.json', 'y_KMLM.json', 'y_SP500TR.json',
  ]
  for (const name of materials) {
    const digest = frozenHash(us, name, FROZEN.us)
    const paths = [
      [name.startsWith('series/') ? 'audit' : 'raw', join(name.startsWith('series/') ? us : raw, name)],
      ['snapshot', snapshotPath(root, digest)],
    ]
    const found = paths.filter(([, path]) => existsSync(path))
    const verified = found.find(([, path]) => sha(readFileSync(path)) === digest)
    if (verified) {
      matched.push({ name, source: verified[0] })
      if (name === R2_TIERS) tiers = checkR2Tiers(checked(verified[1], digest).toString('utf8'))
    }
    else if (found.length) mismatch.push(name)
    else missing.push(name)
  }
  const unverified = [
    'data-raw/managed-futures/raw/aqr-Time-Series-Momentum-Factors-Monthly.xlsx',
    'data-raw/sp500-backtest/shiller.csv',
  ].map(name => ({ name, present: existsSync(join(root, name)) }))
  return { matched, missing, mismatch, unverified, tiers }
}

export function checkInputs(root = ROOT, r2File, rawDir) {
  const research = join(root, 'docs/research')
  const audit = join(research, 'full-rebacktest-2026-12-22')
  const local = join(root, LOCAL)
  const problems = [], checks = []
  const limits = [
    '交易所开市、组合有估值均不能证明各腿可成交。还需逐笔核对实际收市、停牌、结算和跨市场到账时间。',
    '除息日、基金派付日均不能当作券商可用余额。未取得确切到账时间前不得据此下单。',
    '旧汇率缺少逐期发布时间，H.10 补段在窗口后公布。仅作事后估值，不能用于决策或换汇。',
  ]
  const fx = { usage: 'valuation-only', releasedAt: RELEASE + ' 16:15:00', zone: 'America/New_York', availableByEnd: RELEASE <= THROUGH }
  const auditTrail = { checks, problems, limits, fx }
  let calendar
  function inspect(label, run) {
    try {
      checks.push(label + '  ' + run())
    } catch (error) {
      problems.push(label + '  ' + (error.code === 'ENOENT' ? '缺少文件 ' + basename(error.path) : error.message))
    }
  }
  inspect('交易所日历', () => {
    calendar = exchangeDays(research)
    return 'XNYS、XSHG 版本及交易日顺序已核对'
  })
  if (!calendar) problems.push('SPY、IEF、A 股原始报价及组合记录日缺少交易所日历，暂停核对')
  if (calendar) inspect('SPY、IEF、分红和交易日历', () => {
    const { start, end, days, distributions } = checkSignals(research, calendar)
    auditTrail.distributions = distributions
    const { SPY, IEF } = distributions
    limits.push(`SPY 派付日期仍有冲突（${SPY.conflicts.map(event => event.exOn).join('、')}）。IEF 派付遇休市（${IEF.nonSession.join('、')}）。`)
    return `${start} 至 ${end}，${days} 个美股交易日，派付日 SPY ${SPY.count} 项、IEF ${IEF.count} 项`
  })
  if (calendar) inspect('A 股原始报价', () => {
    const quoteDays = checkChinaQuotes(research, calendar.XSHG.filter(d => d >= FROM && d <= THROUGH))
    auditTrail.china = quoteDays
    const gaps = Object.entries(quoteDays.broadMissing).flatMap(([code, days]) => days.map(d => code + ' ' + d))
    limits.push('无报价日不得用沿用估值成交。512890 ' + quoteDays.split.date + '，' + gaps.join('，') + '。')
    limits.push('159915 报价覆盖以 XSHG 日历对照，停牌另有发行人公告。深圳交易所逐日交易时刻仍需单独核对。')
    return '512890 一拆二前后报价日 ' + quoteDays.split.previousQuote + '、' + quoteDays.split.nextQuote + '，已核对四宽基原始报价日'
  })
  if (auditTrail.china) inspect('A 股 ETF 停牌公告', () => {
    const evidence = checkChinaEtfNotices(local, auditTrail.china)
    auditTrail.china.noticeEvidence = evidence
    limits.push('ETF 公告仅有披露日期。复牌、可查询份额与券商实际可用份额分别核对，不能从日线推断盘中成交时点。')
    return Object.entries(evidence.events).map(([code, event]) => code + ' ' + event.tradingSuspendedOn).join('、')
  })
  else problems.push('A 股 ETF 停牌公告需要先核对原始报价与交易日历')
  inspect('DEXCHUS 历史估值', () => {
    const rows = input(research, 'cn-us-allocation-2026-11-30/inputs.json.gz', '76c54bb34dfcba4b3fd9897c284099a41c604aaa06df7551faad72ad4cac3fed').fred_dexchus
    if (rows.at(-1)?.[0] !== '2026-11-20' || rows.some(([d, v], i) =>
      (i && rows[i - 1][0] >= d) || !Number.isFinite(v) || v <= 0)) throw new Error('历史汇率日期或价格异常')
    return '截至 ' + rows.at(-1)[0] + '，未附逐期发布时间'
  })
  inspect('H.10 人民币补段', () => {
    checked(join(local, FX), FX_SHA)
    return '截至 ' + THROUGH + '，纽约时间 ' + RELEASE + ' 16:15 才发布'
  })
  const series = {}
  const markets = {
    us: ['HOLD_SPX'],
    alt: ['L-093_C1'],
    cn: ['L-004_etf4-2020','L-149_etf512890','L-152_yearly','L-152_proxy-yearly','L-004_etf4-2020-510880','L-152_yearly-510880'],
  }
  for (const [market, files] of Object.entries(markets)) {
    for (const file of files) inspect(file, () => {
      const dates = verifySeries(join(audit, market), 'series/' + file + '.csv', undefined, FROZEN[market])
      series[file] = dates
      return dates[0] + ' 至 ' + dates.at(-1)
    })
  }
  if (calendar && Object.keys(series).length !== Object.values(markets).flat().length)
    problems.push('短窗口记录日缺少部分序列，无法完成全部核对')
  if (calendar && Object.keys(series).length === Object.values(markets).flat().length) inspect('短窗口记录日', () => {
    const { usOnly, cnOnly, missing } = compareCalendars(series, calendar)
    const count = key => calendar[key].filter(d => d >= FROM && d <= THROUGH).length
    auditTrail.calendars = { XSHG: count('XSHG'), XNYS: count('XNYS'), usOnly, cnOnly }
    return `仅美股 ${usOnly} 日，仅 A 股 ${cnOnly} 日，512890 在 ${missing[0]} 无报价`
  })
  const priorIssues = problems.length
  inspect(R2, () => {
    const { dates, source } = verifyR2Series(root, join(audit, 'us'), r2File)
    if (calendar) {
      const window = d => d >= '2005-12-30' && d <= THROUGH
      requireDays(dates.filter(window), calendar.XNYS.filter(window), 'R2 XNYS')
    }
    if (dates[0] > '2005-12-30' || dates.at(-1) < THROUGH) throw new Error('无法覆盖早期压力检查和短窗')
    auditTrail.r2Source = source
    return dates[0] + ' 至 ' + dates.at(-1)
  })
  if (problems.length !== priorIssues) {
    try {
      auditTrail.r2Recovery = recoveryInputs(root, join(audit, 'us'), rawDir ?? join(local, 'raw'))
      const { tiers } = auditTrail.r2Recovery
      if (tiers) limits.push(
        'R2 恢复应从具名 tier 列按冻结映射转换股票权重。' +
        `旧 run_b.py --tiers 读取第一列数据（${tiers.legacyFirstDataColumn}），原档位表不能直接传入。` +
        '表中只有月份，未核对逐项发布时间。',
      )
      if (rawDir) limits.push('本检查器的 --r2-raw 只用于清点。旧 us/data.py 从 /private/tmp/bwrb/us/raw 读取原始输入。')
    } catch {
      limits.push('缺少可信的原版清单或无法读取输入，未能清点 R2 恢复材料。')
    }
  }
  const coverageVerified = Boolean(auditTrail.calendars && auditTrail.china && auditTrail.distributions && auditTrail.r2Source)
  return { ...auditTrail, coverageVerified, filesVerified: problems.length === 0, executionReady: false }
}

async function main() {
  const { values: { 'prepare-fx': fetchFx, 'prepare-cn': fetchCn, r2, json, 'r2-raw': raw } } = parseArgs({ options: {
    json: { type: 'boolean' }, 'prepare-fx': { type: 'boolean' }, 'prepare-cn': { type: 'boolean' },
    r2: { type: 'string' }, 'r2-raw': { type: 'string' },
  } })
  if (r2 === '') throw new Error('请指定 --r2=文件路径')
  if (raw === '') throw new Error('请指定 --r2-raw=目录')
  const path = join(ROOT, LOCAL, FX)
  if (fetchFx && !existsSync(path)) {
    const response = await fetch(h10ReleaseUrl(RELEASE), { signal: AbortSignal.timeout(30000) })
    if (!response.ok) throw new Error('H.10 下载失败，HTTP ' + response.status)
    storeSupplement(path, fxCsv(await response.text()))
  }
  if (fetchCn) await prepareChinaEtfNotices(join(ROOT, LOCAL))
  const report = checkInputs(ROOT, r2, raw)
  if (json) {
    console.log(JSON.stringify(report, null, 2))
    if (!report.filesVerified) process.exitCode = 3
    return
  }
  const { checks, problems, limits } = report
  for (const s of checks) console.log('已核对  ' + s)
  for (const s of limits) console.log('用途限制  ' + s)
  if (report.r2Recovery) {
    const { matched, missing, mismatch, unverified } = report.r2Recovery
    console.log('R2 恢复材料  与原版一致 ' + matched.length + ' 项。清点输入不能代替原版净值。')
    if (missing.length) console.log('  缺件  ' + missing.join('、'))
    if (mismatch.length) console.log('  版本不符  ' + mismatch.join('、'))
    for (const item of unverified) console.log('  无原版摘要  ' + item.name + (item.present ? ' 本机有文件' : ' 本机未找到'))
  }
  for (const s of problems) console.error('待处理  ' + s)
  if (problems.length) {
    console.error('停在数据准备。未生成信号或收益。')
    process.exitCode = 3
  } else {
    console.log('旧版输入及日期覆盖已核对。实际成交和资金可用时点待核对，通过 labkit 登记、冻结后才能计算。')
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(error => { console.error(error.message); process.exitCode = 1 })
}
