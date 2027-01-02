import { addDays } from '../../../scripts/lib/trading-calendar.mjs'
import { isCalendarDate } from '../../utils/datasetEnvelope'
import { reviewNatures, type NatureReview } from '../research-registry/nature'
import { evidenceIssues, matchesReviewedRow, requiredKeys } from '../strategy-guide/evidence'
import { isSourceHash, newestFirst, type RegistryRow } from '../research-registry/model'

export const registryLink = (key: string) => '/invest/strategy-lab?tab=search&q=' + encodeURIComponent('=' + key)
export const reviewGroups = ['待核对', '待预注册', '待复核', '分项复核', '按计划前推', '先观察', '冷却中',
  '已否决', '已暂停', '已停止', '仅作探索', '仅作资料'] as const
export type ReviewGroup = typeof reviewGroups[number]
type Review = { group: ReviewGroup; action: string; related?: string[] }
const inspect: Review = { group: '待核对', action: '核对登记原文、候选数和判定书后再归组。' }

/** 只安排研究动作。交易权限不能从检索标签、历史过线或冷却期结束推出。 */
export function nextReview(row: RegistryRow, today: string): Review {
  const { confirm, explore, date, verdict } = row
  if (!row.structured || !isSourceHash(row.sourceSha256) || row.warnings?.length || !row.method?.trim() || !isCalendarDate(date) || !isCalendarDate(today) || date > today
    || !Number.isSafeInteger(confirm) || !Number.isSafeInteger(explore) || confirm == null || explore == null
    || confirm < 0 || confirm > 2 || explore < 0 || confirm + explore === 0) return inspect
  if (verdict === '不通过') {
    // 对齐 labkit.registry.screen 的登记日期和 90 天边界。登记时仍以命令复核为准。
    const until = addDays(date, 90)
    if (today >= until) return { group: '已否决', action: '冷却已结束，原判不变。取得新证据后再讨论立项。' }
    const reason = row.id === 'L-415' && matchesReviewedRow(row)
      ? '6 个月均线是看过结果后才注意到的，不能用它替换原规则。' : '保留失败记录。'
    return { group: '冷却中', action: `${until} 前暂停同市场、同数据的方法变体。${reason}` }
  }
  if (verdict === '进行中') return { group: '先观察', action: '按登记计划继续，判定前不采用。' }
  if (verdict === '样本不足') return { group: '先观察', action: '等待独立样本，保留既定门槛。' }
  if (verdict === '部分成立') return { group: '待复核', action: '拆开候选，逐项复核未过的条件，整组不升级。' }
  if (verdict === '线索' && row.id === 'L-412' && matchesReviewedRow(row))
    return { group: '待复核', action: '等待新规后的独立回撤区间，按原持仓配对复核，并计入卖出和买回两次滑点。' }
  if (verdict === '线索' && row.id === 'L-413' && matchesReviewedRow(row))
    return { group: '待复核', action: '已与平均持股比例相同的组合比较，年化差的重抽样区间跨零。保留防守线索，等独立样本，再用事先写定的同仓位对照复核。' }
  if (verdict === '线索' || (verdict === '通过类' && !confirm))
    return { group: '待复核', action: '仅作线索。先找独立样本，再考虑单独预注册确认。' }
  if (verdict === '通过类') return { group: '待复核', action: '复核独立复算、季度校正和可成交性，再决定是否前推。' }
  return inspect
}

// 后续复核只补充研究动作，不修改历史判定。同一判断涉及的几条登记需同时匹配复核时的版本。
const reviewedActions: Record<string, Review> = {
  'L-026': { group: '待复核', related: ['L-157'], action: '防守行业倾斜在 2010 年起的重测中未过线，先核对 ETF 实现与样本差异。' },
  'L-037': { group: '待复核', related: ['L-157'], action: '板块轮动在 2010 年起的重测中未过线。仅保留影子记录。' },
  'L-044': { group: '待预注册', action: '原登记只预留选题。强自相关情景下短样本误报风险仍超标，先核对方法适用范围、锁箱独立性与确认名额，冻结前不解封。' },
  'L-045': { group: '待复核', related: ['L-157'], action: '港股数据缺退市股。分开复核等权、市值加权、成本翻倍与锁箱段对恒指的表现。' },
  'L-046': { group: '已暂停', action: '预留位置尚无确定候选。等候选和验证计划明确后再核对登记。' },
  'L-055': { group: '待复核', action: '管理期货只在原回撤容差下历史过线。复核容差敏感性与实盘工具的跟踪差异。' },
  'L-066': { group: '待复核', related: ['L-069'], action: '同批历史窗口已用于选规则。查看已有前推，不重复用作独立确认。' },
  'L-068': { group: '待复核', related: ['L-069'], action: '与原金银比研究共用窗口。查看已有前推，不重复用作独立确认。' },
  'L-078': { group: '待复核', related: ['L-086', 'L-157'], action: '分开看 R1 和 R2 的原判，再核对 R2 日度回撤和已有前推。' },
  'L-093': { group: '待复核', related: ['L-093#2'], action: '两项均只在历史样本部分成立。前推只跟踪 C1。' },
  'L-098': { group: '待复核', related: ['L-111', 'L-157'], action: '高股息指数重测过线。另查收益集中的年份和境内基金跟踪差距。' },
}

function historicalReview(row: RegistryRow, nature: NatureReview | undefined, byKey: Map<string, RegistryRow>): Review {
  if (row.verdict === '未能归类') {
    if (!nature || nature.nature === '待复核') return { ...inspect, action: nature?.reason ?? inspect.action }
    const group = { 分项判定: '分项复核', 复核或描述: '仅作资料', 探索: '仅作探索', 撤回或停止: '已停止', 审计含探索: '仅作探索' } as const
    return { group: group[nature.nature], action: nature.reason }
  }
  const reviewed = reviewedActions[row.key]
  if (reviewed) {
    const valid = [row.key, ...(reviewed.related ?? [])].every(key => {
      const source = byKey.get(key)
      return source && matchesReviewedRow(source)
    })
    return valid ? reviewed : { ...inspect, action: '原登记或后续复核有变化，先查原文。' }
  }
  if (!row.date) return inspect
  switch (row.verdict) {
    case '进行中': return matchesReviewedRow(row)
      ? { group: '按计划前推', action: '核对最新记录和缺报情况。按原方案到期判定，期间不改参数。' } : inspect
    case '不通过': return { group: '已否决', action: '保留原判。再立项前查同一方法和数据的冷却限制。' }
    case '样本不足': return { group: '先观察', action: '等待独立样本，保留原判定门槛。' }
    case '线索': return { group: '待复核', action: '核对实际成本和成交条件，先查有无同题前推或独立样本。' }
    case '部分成立': return { group: '待复核', action: '拆开候选和未过条件，核对后续复算或前推。' }
    case '通过类': return { group: '待复核', action: '只保留原判。核对样本独立性、后续复算和交易条件。' }
  }
}

export function triage(rows: RegistryRow[], today: string, checks = priorityChecks(rows, today)) {
  const counts = new Map<string, number>()
  for (const row of rows) counts.set(row.id, (counts.get(row.id) ?? 0) + 1)
  const verifiedPair = !evidenceIssues(rows, [93]).length
  const validToday = isCalendarDate(today)
  const byKey = new Map(rows.filter(row => validToday && isSourceHash(row.sourceSha256) && !row.warnings?.length
    && (!row.date || (isCalendarDate(row.date) && row.date <= today))
    && (row.id === 'L-093' ? verifiedPair : row.key === row.id && counts.get(row.id) === 1))
    .map(row => [row.key, row]))
  const natures = reviewNatures(rows, null)
  return newestFirst(rows).map(row => {
    const nature = natures.get(row.key)
    let review = !byKey.has(row.key) ? inspect
      : row.structured ? nextReview(row, today) : historicalReview(row, nature, byKey)
    if (review.group === '待预注册' && !checks.draft) {
      const followup = checks.factorFollowup
      review = followup && byKey.has(followup.key)
        ? { group: '待核对', action: '发现相关登记，核对已有进展后再决定是否保留原排期。', related: [followup.key] }
        : { ...inspect, action: '原预留选题的依据不完整或有变动，暂停沿用旧草案。' }
    }
    return { row, ...review, basis: review.group === '待核对' ? '需核对原文' :
      row.structured ? '机读登记' : nature?.nature ?? '历史登记' }
  })
}

/** 旧登记保留原文入口。重号以精确条目和方案出处辨认。 */
export function historicalLinks(rows: readonly RegistryRow[]) {
  const links = [
    { id: 'L-044', key: 'L-044', label: 'L-044 美股因子锁箱' },
    { id: 'L-093', key: 'L-093#2', label: 'L-093#2 可转债双低前推', plan: 'docs/research/cbond-forward-2026-11-30/SPEC.md' },
  ]
  return links.filter(({ id, key, plan }) => {
    const matches = rows.filter(r => r.key === key)
    return matches.length === 1 && matches[0].id === id && !matches[0].warnings?.length
      && (!plan || matches[0].links.some(link => link.path === plan))
  })
}

const delay = /延后|延迟|推迟|延期|暂缓/
const rebalance = /再平衡|补仓|(?:年度|标普|SPY).{0,8}(?:回补|补买)/i
const delayedRebalancing = /\b(?:strategic[ -]rebalancing|delay(?:ed|ing)?[ -]rebalanc(?:ing|e))\b/i
const factorLockbox = /\bL-?044\b|\bL044_(?:COMBO4|RESVAR|EP|NI)\b|R9.{0,30}锁箱|(?:低特质波动|高盈利收益率|净回购).*(?:低特质波动|高盈利收益率|净回购)/i

// 2027-01-01 排期查重时的实际登记键。L-116 空缺，L-093 有两条，新登记无法补齐旧索引的缺页。
const priorityReviewKeys = Array.from({ length: 415 }, (_, i) => i + 1)
  .flatMap(n => n === 116 ? [] : requiredKeys(n))

function factorCandidate(text: string) {
  return factorLockbox.test(text) || (/\bR9\b/i.test(text) && /确认|预注册|冻结|解封|confirm/i.test(text)
    && /低特质波动|高盈利收益率|净回购|四因子|\b(?:combo4|resvar|ep|ni)\b/i.test(text))
}

function topic(text: string) {
  return text.normalize('NFKC').replace(/[\s_-]+/g, '-')
}

function priorityDateProblem(rows: RegistryRow[], today: string) {
  if (!isCalendarDate(today) || today < '2027-01-01') return '当前日期无法核对或早于选题复核日，已暂停显示选题建议。'
  if (rows.some(row => row.date ? !isCalendarDate(row.date) || row.date > today : row.structured)) {
    return '登记日期缺失、无效或晚于今天，请先核对登记，再安排研究。'
  }
}

/** 已有同题登记时先回看原文。匹配用于提醒查重，冷却与名额由 labkit 判定。 */
export function priorityChecks(rows: RegistryRow[], today: string) {
  const dateProblem = priorityDateProblem(rows, today)
  if (dateProblem) {
    return { dateProblem, rebalancing: undefined, factorFollowup: undefined, prepare: false, draft: false }
  }
  const reviewedKeys = new Set(rows.filter(row => row.id === row.key.split('#')[0]).map(row => row.key))
  const covered = priorityReviewKeys.every(key => reviewedKeys.has(key))
  const ordered = newestFirst(rows)
  const rebalancing = ordered.find(r => (delay.test(r.title) && rebalance.test(r.title))
    || delayedRebalancing.test(topic(r.title)) || delayedRebalancing.test(topic(r.method ?? '')))
  const factorFollowup = ordered.find(r => r.id !== 'L-044' && factorCandidate(topic(r.title + ' ' + (r.method ?? ''))))
  const prepare = covered && !rebalancing && !evidenceIssues(rows, [4, 78, 93, 95, 105, 149, 152, 155, 156, 157, 180, 249, 279, 396]).length
  const draft = covered && !factorFollowup && !evidenceIssues(rows, [42, 44, 81, 132, 157]).length
  return { rebalancing, factorFollowup, prepare, draft }
}
