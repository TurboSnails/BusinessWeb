// 研究登记簿 docs/research/LEDGER.md 的唯一解析器（网站和研究命令都读它的产物）。纯函数。
// 归类只是给列表筛选用的标签，原文并列展示；拿不准就「未能归类」，不猜，也不往好的方向归。
import { createHash } from 'node:crypto'

export const VERDICTS = ['通过类', '部分成立', '不通过', '样本不足', '线索', '进行中', '未能归类']
export const MARKETS = ['A股', '美股', '港股', '其他市场', '跨市场', '未注明']
const EXCERPT = 160
const COLUMNS = 7
const DATE_CELL = /^\d{4}-\d{2}-\d{2}$/

const plain = text => text
  .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
  .replace(/\*\*|`/g, '')
  .replace(/\\\|/g, '|')
  .trim()

const splitRow = line => line.trim().replace(/^\|/, '').replace(/(?<!\\)\|$/, '').split(/(?<!\\)\|/).map(cell => cell.trim())

// ---------------------------------------------------------------- 结论归类

// 「归不通过」这类原文自己给出的最终处理，压过前面的各项读数
const FINAL_FAIL = /(?:归(?:研究中\s*\/\s*)?|均为|页面归[^；。]{0,8}\/\s*)「?不通过/
const IN_PROGRESS = /^[\s*「]*(?:待算|待预注册|待定|待提交|前推中|记录中|进行中)/
const NOT_GRADED = /不判定|不判等级|^(?:描述|审计)|只描述|撤回|取消|跳过|判定规则冻结/
const CLUE_CAP = /只按探索/
const FAIL = /不通过|未通过|没有通过|没通过|未能通过|没能通过|没有[^，。；]{0,4}通过|未过线|未过|未达|没有预测力|无预测力|不采用|不晋级|未证实|不起作用|证伪：|都不支持|无效|不成立|不能推广|都不优于|(?<![\d./])0\s*\/\s*\d+/g
const PARTIAL = /部分成立|部分通过|部分确认/g
const PASS = /历史通过|历史未证伪|「通过[」（]|通过（(?:历史|等级)|(?:^|都)「?通过(?!检验|页|率)|(?<![不部分能])成立(?=[；;。]|$)/g
const SAMPLE = /样本不足|证据不足|数据不足|检验力不足|无法判定|无法判断/g
const CLUE = /只(?:留|当|作)线索|待确认|^「?(?:防守|历史)?线索」?$/g
const UNSTABLE = /不稳定/g

/** 原文里写结论的那一段：有加粗取加粗，否则到第一个句号 / 冒号 / 日期括号为止（后面多是单项读数） */
function headline(text) {
  if (text.startsWith('**')) {
    const end = text.indexOf('**', 2)
    if (end > 0) return text.slice(2, end)
  }
  return text.split(/[：:。]|（20\d\d-/)[0]
}

function gradesOf(head) {
  const found = new Set()
  let rest = head
  // 先取走否定和「部分」写法，剩下的「通过 / 成立」才算数
  for (const [grade, pattern] of [['部分成立', PARTIAL], ['不通过', FAIL], ['样本不足', SAMPLE], ['线索', CLUE], ['unstable', UNSTABLE], ['通过类', PASS]]) {
    rest = rest.replace(pattern, () => { found.add(grade); return '∅' })
  }
  return found
}

function fromLedger(text) {
  const head = headline(text)
  if (NOT_GRADED.test(head)) return '未能归类'
  if (CLUE_CAP.test(head)) return '线索'
  const found = gradesOf(head)
  // 只在开头写了通过、后文另一个候选写了不通过的，不能算通过
  if (found.has('通过类') && /不通过|未通过|没有通过/.test(text)) found.add('不通过')
  // 历史段通过、留出数据确认时幅度不够的，也不能算通过
  if (found.has('通过类') && /幅度不足/.test(text)) found.add('部分成立')
  if (!found.size) return '未能归类'
  if (found.size === 1) {
    const [only] = found
    return only === 'unstable' ? '未能归类' : only
  }
  return found.has('部分成立') || found.has('通过类') ? '部分成立' : '未能归类'
}

// 零确认、零新探索 / 候选 / 规则的短线明细只复核旧规则。
const NO_NEW_TEST = /^0 ?(?:个)?确认(?:候选)?，0 ?(?:项|个)?(?:新增|新)?(?:交易)?(?:探索|候选|规则)/
// 描述审计可另设事后对照。仅在两份登记都明确这一口径时，不继承策略组判定。
const DESCRIPTIVE_AUDIT = /^描述(?:性)?审计[，,]\s*0\s*(?:个\s*)?确认(?:候选)?(?:[，,]\s*另\s*\d+\s*格\s*事后(?:(?!探索|候选|规则)[^，,；;。])*对照)?$/
const COMPARISON_GROUP = /(?:未过线|未通过|不通过)组/g
// 「观察中」是组别口径；这一条自己在任何地方写了没过 / 没复现 / 没采用 / 扣成本后亏，就不能再记成线索
const FELL_SHORT = /未过|未复现|未采用|不采用|后均亏|后模拟净亏/
// 同一条里另有几项进了观察的，是好坏混合
const SOME_OBSERVED = /(?<![\d./])[1-9]\d*\s*\/\s*\d+|进入(?:模拟)?观察|历史观察(?!门槛|线)|达[^，。]{0,8}观察线/

/**
 * group：短线明细表的组别结论（整组口径，不代替单条结果，所以只会维持或压低单条读数）。
 * noNewTest：这一条没有检验新规则，组别结论不落到它头上。
 */
export function classifyVerdict(conclusion, { group, noNewTest } = {}) {
  const text = conclusion.trim()
  if (FINAL_FAIL.test(text)) return '不通过'
  if (IN_PROGRESS.test(text)) return '进行中'
  // 「未过线组」等是归因审计里的分组名。审计自身的明确失败仍按原文归类。
  const own = fromLedger(noNewTest ? text.replace(COMPARISON_GROUP, '对照组') : text)
  if (group && noNewTest) return own === '不通过' ? own : '未能归类'
  if (group === '观察中') {
    if (own === '不通过') return own
    if (!FELL_SHORT.test(text)) return '线索'
    return SOME_OBSERVED.test(text) ? '未能归类' : '不通过'
  }
  if (group === '亏损或落后' || group === '有收益但未过线') return own === '通过类' || own === '部分成立' ? '未能归类' : '不通过'
  return own
}

// ---------------------------------------------------------------- 市场

const MARKET_WORDS = {
  // 「中证官网」是来源，「中证港股通」的投资标的是港股。FRED 也可提供非美股研究的参考数据。
  A股: /A ?股|沪深(?!港)|中证(?!\s*(?:官网|港股通))|上证|深证|创业板|科创板|沪市|深市|两所|转债|内地|境内|factorlab cn|申万|中金所|上期所|金交所|逆回购|GC001|LOF|QDII|跨境 ?ETF|000300|000922|H00\d{3}|H30269|\b512890\b/,
  美股: /美股|美国|标普|纳指|纳斯达克|道指|SPY|QQQ|Ken French|CRSP|\bTLT\b|\bIEF\b|VIX|\bKF /,
  港股: /港股|恒生|恒指|\^HSI|香港|盈富|factorlab hk|(?<!沪)港交所/,
  其他市场: /印度|台湾|台股|韩国|日经|日本|巴西|欧洲|欧元区|新兴市场|BTC|ETH|比特币|永续|Binance|OKX|Bybit|加密|\d+ ?[国地](?!债)|海外/,
}
const CN_CATEGORIES = new Set(['A 股选股', '可转债', '现金管理'])
const MULTIPLE_REGIONS = /(?:\b(?:[2-9]|[1-9]\d+)|[二两三四五六七八九十])\s*(?:个\s*)?区域/

export function inferMarket(text, category) {
  const hit = Object.keys(MARKET_WORDS).filter(market => MARKET_WORDS[market].test(text))
  if (hit.length > 1 || (hit.includes('其他市场') && MULTIPLE_REGIONS.test(text))) return '跨市场'
  if (CN_CATEGORIES.has(category)) return 'A股'
  if (hit.length === 1) return hit[0]
  return category === '海外市场' ? '其他市场' : '未注明'
}

const MARKER_MARKETS = { CN: 'A股', US: '美股', HK: '港股', CROSS: '跨市场' }

/** 本流程写出的行带〔市场=…；方法=…；确认=…；探索=…〕 */
export function parseMarker(cell) {
  const body = /〔(市场=[^〕]*)〕/.exec(cell)?.[1]
  if (!body) return null
  const f = Object.fromEntries(body.split(/[；;]/).map(pair => pair.split('=').map(s => s.trim())))
  const count = value => (/^\d+$/.test(value ?? '') ? Number(value) : null)
  const market = MARKER_MARKETS[f.市场?.toUpperCase()] ?? (MARKETS.includes(f.市场) ? f.市场 : '其他市场')
  return { market, method: f.方法 || null, confirm: count(f.确认), explore: count(f.探索),
    ...(f.已用数据 === '否' ? { seenData: false } : {}) }
}

function countsOf(cell) {
  const of = word => {
    const m = new RegExp(`(\\d+)\\s*(?:个|项|条)?\\s*(?:新)?${word}`).exec(cell)
    return m ? Number(m[1]) : null
  }
  return { confirm: of('确认'), explore: of('探索') }
}

// ---------------------------------------------------------------- 链接与短线明细表

function linkPaths(cells) {
  const out = []
  for (const cell of cells) {
    for (const m of cell.matchAll(/\]\(([^)#\s]+\.md)[^)]*\)|`([\w./-]+\/[\w.-]+\.md)`/g)) out.push(m[1] ?? m[2])
  }
  return out
}

const linkLabel = path => {
  const file = path.split('/').pop()
  if (/^(?:LONG-)?RESULTS/.test(file)) return '报告'
  if (/^(?:PLAN|SPEC|PREREG)/.test(file)) return '方案'
  return '说明'
}

function localResearchPaths(paths) {
  return paths.filter(Boolean)
    .map(p => p.replace(/^\.\//, '').replace(/^docs\/research\//, ''))
    .filter(p => !/^[a-z]+:/i.test(p) && !p.startsWith('..') && !p.startsWith('/'))
}

function linksOf(paths, fileExists) {
  const clean = localResearchPaths(paths)
  const links = [...new Set(clean)].filter(p => fileExists(`docs/research/${p}`))
    .map(p => ({ label: linkLabel(p), path: `docs/research/${p}` }))
  // 报告排在方案前面
  return links.sort((a, b) => Number(b.label === '报告') - Number(a.label === '报告')).slice(0, 4)
}

function parseCsv(text) {
  const records = [[]]
  for (const m of text.replace(/^\uFEFF/, '').matchAll(/(?:"((?:[^"]|"")*)"|([^",\n]*))(,|\r?\n|$)/g)) {
    records.at(-1).push(m[1] != null ? m[1].replaceAll('""', '"') : m[2])
    if (m[3] !== ',') records.push([])
  }
  const [head, ...rest] = records
  return rest.filter(r => r.length === head.length).map(r => Object.fromEntries(head.map((k, i) => [k, r[i]])))
}

// ---------------------------------------------------------------- 组装

function validDate(value) {
  if (!DATE_CELL.test(value)) return false
  const date = new Date(`${value}T00:00:00Z`)
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value
}

// 旧前推记录分两格写判定规则和状态。L-093 的前推另在编号后写了「前推」。
function forwardCriteria(cells, id) {
  if (cells.length !== COLUMNS + 1 || (cells[0] !== id && cells[0] !== 'L-093 前推')) return ''
  const [, date, title, , data, candidates, criteria, status] = cells
  const start = /^前推 (\d{4}-\d{2}-\d{2}) 起/.exec(data)?.[1] ?? ''
  if (!validDate(date) || !validDate(start) || !/前推记录/.test(title)) return ''
  if (!/^满\s*[1-9]\d*\s*个月(?:（[^。]{1,80}）)?判定(?:一次|：|$)/.test(criteria) || !/^[1-9]\d*$/.test(candidates) || status !== '前推中') return ''
  return criteria
}

// cbond-forward 的预注册明确沿用 L-093。仅允许这对方案各登记一次，保留原来的两个检索键。
function isDoubleLowPair(history, followup) {
  const specs = row => localResearchPaths(linkPaths([row[3]]))
  return history.length === COLUMNS && followup.length === COLUMNS
    && history[0] === 'L-093' && followup[0] === 'L-093 前推'
    && history[1] === '2026-11-30' && followup[1] === history[1]
    && specs(history).includes('cbond-double-low-2026-11-30/SPEC.md')
    && specs(followup).includes('cbond-forward-2026-11-30/SPEC.md')
}

export function buildRegistry(ledgerText, studiesCsv, { fileExists }) {
  const studies = new Map(parseCsv(studiesCsv).map(s => [s.研究编号, s]))
  const rows = []
  const texts = {}
  const warnings = []
  const seen = new Map()
  const dataById = new Map()
  let previousData = ''

  ledgerText.split('\n').forEach((line, index) => {
    if (!line.startsWith('| L-')) return
    const raw = splitRow(line)
    const lineNo = index + 1
    const id = /^L-\d+/.exec(raw[0])?.[0] ?? raw[0]
    // 先归一化历史格式，再统一核对前推与历史预注册，旧格式不豁免重号检查。
    const criteria = forwardCriteria(raw, id)
    const cells = criteria ? [...raw.slice(0, -2), `${raw.at(-1)}。${criteria}`] : raw
    const previous = seen.get(id)
    const nth = (previous?.count ?? 0) + 1
    seen.set(id, { count: nth, cells })
    const key = nth > 1 ? `${id}#${nth}` : id

    const [, date = '', rawTitle = '', prereg = '', data = '', candidates = ''] = cells
    const rawConclusion = cells.at(-1) ?? ''
    const paired = nth === 2 && isDoubleLowPair(previous.cells, cells)
    const problems = []
    if (cells.length !== COLUMNS) problems.push(`第 ${lineNo} 行（${id}）有 ${cells.length} 列，应为 ${COLUMNS} 列`)
    if (cells[0] === 'L-093 前推' && nth === 1) problems.push(`第 ${lineNo} 行（${id} 前推）缺少前置历史登记`)
    if (nth > 1 && !paired) problems.push(`第 ${lineNo} 行编号 ${id} 重复（第 ${nth} 次出现）`)
    warnings.push(...problems)

    // 「同上」「同 L-023」沿用被指向那一行的数据说明
    const referred = data.startsWith('同上') ? previousData : dataById.get(/(?:^|[；。，])\s*(?:同|与) (L-\d+)/.exec(data)?.[1]) ?? ''
    const fullData = `${data} ${referred}`
    previousData = fullData
    dataById.set(id, fullData)

    const study = studies.get(id)
    const shortGroup = study?.策略组?.trim()
    const marker = parseMarker(data)
    const title = plain(rawTitle)
    const conclusion = plain(rawConclusion)
    // 列表只展示摘要。单独核对完整登记（含沿用的数据）和对应短线明细，避免追加无关登记使旧审核失效。
    // 方案的相对路径有三种等价写法，与 localResearchPaths 对齐。
    const plan = prereg.replace(/(^|[\x60(])(?:\.\/|docs\/research\/)(?=[\w./-]+\.md)/g, '$1')
    const sourceSha256 = createHash('sha256').update(JSON.stringify([
      cells[0], date, rawTitle, plan, fullData, candidates, rawConclusion, study ?? null,
    ])).digest('hex')
    const scope = study?.登记口径 ?? candidates
    const noNewTest = NO_NEW_TEST.test(scope) || (DESCRIPTIVE_AUDIT.test(scope) && DESCRIPTIVE_AUDIT.test(candidates))
    let verdict = problems.length ? '未能归类' : classifyVerdict(rawConclusion, { group: study?.组别结论, noNewTest })
    if (marker?.confirm === 0 && marker.explore > 0 && (verdict === '通过类' || verdict === '部分成立')) verdict = '线索'
    texts[key] = conclusion
    rows.push({
      key,
      id,
      sourceSha256,
      line: lineNo,
      date: DATE_CELL.test(date) ? date : '',
      title,
      market: marker?.market ?? inferMarket(`${title} ${fullData}`, study?.市场),
      ...(shortGroup ? { shortGroup } : {}),
      method: marker?.method ?? null,
      ...(marker ? { confirm: marker.confirm, explore: marker.explore } : countsOf(candidates)),
      ...(marker?.seenData === false ? { seenData: false } : {}),
      verdict,
      conclusion: conclusion.length > EXCERPT ? `${conclusion.slice(0, EXCERPT - 1)}…` : conclusion,
      links: linksOf([study?.报告路径, study?.方案路径, ...linkPaths([rawConclusion, criteria, rawTitle, prereg])], fileExists),
      structured: Boolean(marker),
      warnings: problems,
    })
  })
  return { rows, texts, warnings }
}
