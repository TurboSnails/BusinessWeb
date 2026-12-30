import { BLOGGER_VIEWS } from '../../data/bloggerViews'
import { ETF_SCHOOLS } from '../../data/etfGuide'
import { NOTES } from '../../data/notes'
import { INVEST_GROUPS } from '../../data/siteMap'
import { VERIFIED } from '../../pages/VerifiedStrategies.data'
import { parseBloggerDocument } from '../blogger-views/document'
import { STRATEGIES as drafts } from '../fundamental-quant/content'
import { VERDICT_LABEL } from '../fundamental-quant/verdict'
import { MASTERS } from '../macro-masters/masters'
import playbook from '../playbook/data/strategies.json'
import type { RegistryRow } from '../research-registry/model'
import type { RegistryList } from '../research-registry/useRegistry'
import { SCANS, STRATEGIES } from '../short-term-theme/model'
import { catalog, report } from '../short-term-theme/strategyCatalog'
import { IN_PLAN } from '../strategy-lab/data/plan-use'
import { RANKING } from '../strategy-lab/data/strategy-ranking'
import { IDEAS, STRATEGY_SUMMARY } from '../strategy-lab/data/strategy-summary'
import { MONITOR_RECORDS } from '../strategy-lab/monitor/records'
import { families, sections, type Advice, type Origin, type Section } from './families'

const lab = '/invest/strategy-lab'
const short = '/invest/short-term-theme'
const quant = '/invest/fundamental-quant'
const train = '/invest/train-backtests'
type Reference = { label: string; to: string }
export interface Entry {
  title: string
  section: Section
  source: Origin
  advice: Advice
  note: string
  refs: Reference[]
  rows: RegistryRow[]
  evidence: string
  tracking: boolean
  terms: string
  originalPass?: boolean
  simulated?: boolean
  shortMarket?: string
}

function method(section: Section, source: Origin, title: string, note: string, to: string, evidence: string, advice: Advice = '只观察'): Entry {
  return { section, source, title, note, advice, evidence, refs: [{ label: '查看原文', to }], rows: [], tracking: false, terms: '' }
}

const book = (chapter: string) => '/first-book/read/' + encodeURIComponent(chapter + '.md')
const methods: Entry[] = [
  method('base', '本站', '定投与收息', '按现金流规划定投日期，按总回报评估分红。网格交易另算占用资金。', book('第3章-普通人常见策略'), '书中方法', '有条件参考'),
  method('select', '公开方法', '巴菲特 · 护城河与安全边际', '核对竞争优势如何转化为长期现金流。用保守假设估值，再比较买价。', book('第24章-安全边际与长期持有'), '书中方法', '有条件参考'),
  method('swing', '公开方法', '林奇 · 价值回归', '先排除盈利永久下滑，再找价格低于正常盈利能力的原因和修复条件。', book('第20章-价值回归'), '书中方法'),
  method('swing', '公开方法', '林奇 · 快速增长', '对照增长空间、再投资效率和买价已包含的增速。增长放慢时重算估值。', book('第21章-快速增长型'), '书中方法'),
  method('swing', '公开方法', '林奇 · 困境反转', '先看现金能否覆盖到期债务，再找订单、毛利或经营现金流的转折。', book('第22章-困境反转型'), '书中方法'),
  method('swing', '本站', '看长做中与周期股', '长期需求定研究范围，供需和库存验证景气拐点。周期高点的低市盈率可能是假便宜。', book('第15章-中长线结合'), '书中方法'),
  method('short', '本站', '趋势跟随、龙头与题材切换', '把题材持续性、成交约束与退出条件分开验证，不能靠单次成功案例判断。', book('第5章-交易派三种策略'), '书中方法'),
  method('review', '公开方法', '凯利与半凯利仓位', '胜率和盈亏比估计不稳时，公式可能高估仓位。先做压力测试。', book('附录E-凯利公式推导'), '书中方法', '核查资料'),
  ...NOTES.filter(n => n.tags.includes('投资方案')).map(n => method('archive', '本站', n.title, n.summary + ' 历史价位需重新核对。', '/notes/' + n.slug, n.date + ' 历史笔记', '核查资料')),
  ...ETF_SCHOOLS.map(school => ({
    ...method(['factor', 'dividend', 'divlowvol', 'theme'].includes(school.id) ? 'select' : school.id === 'leverage' ? 'short' : 'base',
      '公开方法', 'ETF · ' + school.title.split('、').slice(1).join('、').split('：')[0],
      '核对跟踪标的、权重、费用与风险。代表产品包括 ' + school.etfs.slice(0, 3).map(f => f.ticker).join('、') + '。', '/invest/etf#' + school.id, '基金方法', '核查资料'),
    terms: school.etfs.map(f => f.ticker + f.name).join(' '),
  })),
  method('base', '公开方法', '博格公式与宽基估值', '拆开股息、盈利增长和估值变化，检查回报预期依赖哪一项。', '/invest/index-valuation?tab=bogle', '估值框架', '有条件参考'),
  method('select', '公开方法', '林奇六分类与个股筛选', '区分周期、成长和困境反转公司，再按同类比较估值和现金流。', '/research-notes', '选股框架', '有条件参考'),
  method('select', '本站', '综合估值与买入门槛', '先核对盈利质量，再用悲观情景和市场隐含预期检查价格。', '/invest/comprehensive-valuation', '研究框架', '有条件参考'),
  ...['分批定投 QQQ', '现金担保卖 Put 与车轮', 'LEAPS 与现金杠铃', '动态 PMCC'].map(title =>
    method('defense', '公开方法', '熊市方案 · ' + title, '四种推演的名次受股票暴露影响。另查到期损失、行权义务和占款。', '/invest/bear-market-options', '模型推演')),
  method('swing', '朋友', 'Train 沪深 300 择时', '风格比值站上 20 日线后跟随 MACD 金叉，死叉退出。对照相同基金持续持有。', train + '#train-plan-title-hs', '模拟回测'),
  method('swing', '朋友', 'Train 纯 MACD', '金叉进入、死叉退出。震荡期频繁换手，先查扣费后逐年表现。', train + '#train-plan-title-macd', '模拟回测'),
  method('swing', '朋友', 'Train ETF 观察池与网格', '分开看波段择时与网格交易，核对持仓和资金占用。', '/train/', '模拟交易'),
  method('swing', '本站', 'A 股与 ETF 网格交易', '震荡中分批反向买卖，持续下跌可能用尽现金，单边上涨可能提前卖完。', '/grid-trading', '模拟回测'),
  method('swing', '公开方法', '同花顺 ETF 主升浪', '历史回溯与当日真实入池分开看，避免只研究事后涨幅大的基金。', '/lab/etf-uptrend', '外部信号'),
  method('short', '公开方法', 'ETF 申购资金流', '申购净流入只描述资金变化，和市场价格同向不代表能提前预测。', '/lab/etf-flow', '外部信号'),
  method('review', '公开方法', '德鲁肯米勒「逃顶」核查', '按公开讲话的实际日期核对市场位置。', lab + '#lab-druckenmiller', '案例核查', '核查资料'),
  ...MASTERS.map(m => method('defense', '公开方法', m.name + ' · ' + m.tags.join('、'), m.oneLiner, '/invest/macro-masters/' + m.slug, '本站归纳，未验证')),
  ...drafts.map(d => method('select', '本站', d.name, d.question + d.failure, quant + '?tab=handbook', '方法草案')),
  ...INVEST_GROUPS.filter(g => g.id === 'archived').flatMap(g => g.links.map(l =>
    method('archive', l.path.startsWith('/lab/etf-') && l.path !== '/lab/etf-watch-pool' ? '朋友' : '本站', l.label, l.desc, l.path, '停止维护', '已归档'))),
  method('archive', '本站', '美股仓位上限 80% · SPEC-CAP80', '旧版上限，v1.3.4 起取消。', '/invest/strategy/spec', '历史版本', '已归档'),
  method('archive', '本站', '目标仓位乘 1.3 · SPEC-RETURN13', '借款放大损失，现行模拟方案不采用。', '/invest/strategy/spec', '杠杆推演', '已归档'),
  ...IDEAS.map(i => method('review', '本站', i.text.replace(/^（未检验）/, '').split(/[：。]/)[0],
    i.text + ' 原始线索见 ' + i.basis.join('、') + '。', lab + '?tab=all#sm-ideas-title', '旧研究提出的设想，需先查重', '核查资料')),
  ...STRATEGY_SUMMARY.filter(s => s.id.startsWith('FL-')).map(s =>
    method('select', '本站', s.id + ' · ' + s.title, s.why, '/invest/factor-lab#fl-rounds-title', '因子初筛', '核查资料')),
]

for (const view of BLOGGER_VIEWS) {
  const path = '/invest/blogger-views/' + view.slug
  for (const chapter of parseBloggerDocument(view.markdown).chapters.filter(c => c.group === 'topics')) {
    const m = method('short', '博主', view.name + ' · ' + chapter.title, '公开视频整理，身份与业绩未经核实。逐条查看适用前提和反证。', path + '#' + chapter.id, '未经验证')
    for (const item of chapter.items) m.refs.push({ label: item.title, to: path + '#' + item.id })
    methods.push(m)
  }
}

const idOf = (n: number) => 'L-' + String(n).padStart(3, '0')
const summaries = new Map(STRATEGY_SUMMARY.map(s => [s.id, s]))
const longIds = [388,389,392,395,399,405,409,413]
const extras: Record<number, Reference> = {
  4: { label: '金叉规则模拟', to: '/lab/etf-timing' },
  6: { label: '再平衡模拟', to: '/lab/portfolio-rebalance' },
  7: { label: '现行综合策略', to: '/invest/strategy' },
  93: { label: '双低操作指南', to: '/invest/cbond-double-low-guide' },
  123: { label: 'Train 创业板 Y1 / KD10 回测', to: train + '#train-plan-title-cyb' },
  122: { label: '三方案逐年对照', to: '/lab/etf-signal-plans' },
  157: { label: '作者模拟方案', to: '/invest/my-rules' },
}

// 登记号可能重复（L-093 历史与前推），按 key 保留每一行。登记结论与本页建议分别存放。
export function buildCatalog({ rows, presets = [] }: RegistryList): Entry[] {
  const byId = new Map<string, RegistryRow[]>()
  for (const row of rows) byId.set(row.id, [...(byId.get(row.id) ?? []), row])
  function records(ids: number[]) {
    return ids.flatMap(n => {
      const key = idOf(n)
      const found = byId.get(key) ?? []
      byId.delete(key)
      return found
    })
  }
  const entries: Entry[] = families.map(f => {
    const studies = records(f.ids)
    const has = (id: string) => studies.some(row => row.id === id)
    const refs: Reference[] = []
    const add = (r: Reference) => {
      if (!refs.some(x => x.to === r.to)) refs.push(r)
    }
    const tracking = MONITOR_RECORDS.filter(m => has(m.ledger.slice(0, 5)))
    for (const m of tracking) add({ label: m.name, to: '/invest/strategy-health?strategy=' + m.id })
    for (const n of f.ids) {
      if (extras[n]) add(extras[n])
      if (longIds.includes(n)) add({ label: idOf(n) + ' 分段回测', to: lab + '?tab=long#' + idOf(n) })
      const item = summaries.get(idOf(n))
      const link = item?.link
      if (link) add({ label: item.title, to: link.path + (link.search ?? '') + (link.hash ? '#' + link.hash : '') })
    }
    const verified = VERIFIED.filter(v => has(v.ledger))
    for (const v of verified) add({ label: v.label + ' · 原检验', to: '/invest/verified?tab=' + v.id })
    let simulated = has('L-154')
    for (const r of RANKING) {
      if (has(r.ledger.slice(0, 5)) || (r.id === 'benchmark' && has('L-154')) || (r.id === 'cap80' && has('L-020'))) {
        if (IN_PLAN.includes(r.id)) simulated = true
        add({ label: '排名 · ' + r.name, to: lab + '?tab=all#lab-rank-' + r.id })
      }
    }
    const terms = playbook.rows.filter(r => has(r.ledgerIds[0])).map(r => r.title).join(' ')
    if (terms) add({ label: '投资分析流程中的用途与局限', to: '/invest/playbook#pb-strategies' })
    const ongoing = studies.some(r => r.verdict === '进行中' || r.conclusion.startsWith('前推中'))
    return { ...f, rows: studies, refs, terms, simulated, originalPass: verified.length > 0, tracking: ongoing || tracking.length > 0,
      evidence: [simulated ? '作者模拟采用' : '', verified.length ? '含原检验通过项' : '', tracking.length ? '监测中' : ongoing ? '进行中' : ''].filter(Boolean).join(' · ') }
  })
  for (const group of catalog) {
    const refs = group.sources.map(id => ({ label: idOf(id) + ' · ' + report(id).title, to: import.meta.env.BASE_URL + 'research/short-term/' + report(id).dir + '/RESULTS.html' }))
    if (group.sources.includes(159)) {
      for (const item of [...STRATEGIES, ...SCANS]) refs.push({ label: item.title, to: short + '#st-' + item.id })
      refs.push({ label: '短线情绪分', to: short + '#st-mood' })
    }
    const watch = group.level === '观察中'
    entries.push({ title: group.title, section: 'short', source: '本站', advice: watch ? '只观察' : '暂不采用',
      shortMarket: group.market, evidence: group.market + ' · ' + group.level, note: group.finding, refs, rows: records(group.sources), tracking: watch, terms: '' })
  }
  // 新登记的研究尚未人工归组时也能按编号检索，不自动赋予适用性。
  for (const rest of byId.values()) for (const r of rest) entries.push({
    section: 'review', title: r.title, source: '本站', note: r.conclusion, advice: '核查资料',
    evidence: '待归组', tracking: r.verdict === '进行中', rows: [r], refs: [], terms: '',
  })
  return [...entries, ...methods, ...presets.map(p => method('select', '本站', 'A 股选股器 · ' + p.label, p.verdictNote,
    quant + '?tab=strategies', VERDICT_LABEL[p.verdict], ['gate1_failed','gate2_failed','not_incremental','lockbox_failed'].includes(p.verdict) ? '暂不采用' : '只观察'))]
}

export const views = ['全部', '长线', '中线', '短线', '研究中', '外部方法', '复核与存档'] as const
export function inView(e: Entry, view: string) {
  switch (view) {
    case '长线': return e.section === 'base' || e.section === 'select'
    case '中线': return e.section === 'defense' || e.section === 'swing'
    case '短线': return e.section === 'short'
    case '研究中': return e.tracking
    case '外部方法': return e.source !== '本站'
    case '复核与存档': return e.section === 'review' || e.section === 'archive'
    default: return true
  }
}

const normalize = (s: string) => s.toLowerCase().replace(/[\s-]/g, '')
export function matches(e: Entry, query: string) {
  if (!query.trim()) return true
  if (/^(spec-(cap80|return13)|fl-r\d+)$/i.test(query.trim())) return e.title.toUpperCase().split(' ').includes(query.trim().toUpperCase())
  const id = /^l-?(\d{3,})(#\d+)?$/i.exec(query.trim())
  if (id) return e.rows.some(r => (id[2] ? r.key : r.id) === 'L-' + id[1] + (id[2] ?? ''))
  const text = normalize([e.title, e.note, e.terms, e.source, sections[e.section][0], e.evidence,
    ...e.refs.map(r => r.label), ...e.rows.map(r => r.id + r.title + r.market + r.conclusion)].join(' '))
  return query.trim().split(/\s+/).every(word => text.includes(normalize(word)))
}
