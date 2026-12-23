// 投资计划 2026 页的静态数据：回撤梯度、情景、日历、持仓模板与纪律
import { type Tone } from './planFormat'
import { SINGLE_CAP, THEME_CAP } from '../plan/decisionLines'

export const DRAWDOWN_LADDER = [
  { dd: '-15%', step: '检查而不是行动', detail: '确认备用金与压力损失预算；把下面两档的资金来源写清楚' },
  { dd: '-25%', step: '补第一批', detail: '底仓内权益低于目标时，按再平衡规则补到目标的约1/3差额' },
  { dd: '-35%', step: '补第二批', detail: '同上，再补约1/3；此前确认备用金仍满足压力期限' },
  { dd: '-45%', step: '补第三批', detail: '补齐剩余差额。资金只来自底仓内的债、黄金、现金，不来自备用金' }
]

export const SCENARIOS: { name: string; tone: Tone; watch: string[]; effect: string; act: string[] }[] = [
  {
    name: '软着陆延续',
    tone: 'green',
    watch: ['失业率平稳，初请低于25万', '通胀缓慢回落', '信用利差处于低位'],
    effect: '权益通常受益，但估值已高时上行空间有限；债券与黄金拖累不大。',
    act: ['按目标权重运行', '不追涨加仓', '用再平衡把涨多的部分收回来']
  },
  {
    name: '滞胀',
    tone: 'yellow',
    watch: ['通胀回升，薪资增速居高不下', '增长数据转弱', '长端利率上行'],
    effect: '股债可能同时承压，黄金与短债相对更稳；长久期债券最受伤。',
    act: ['检查债券的久期，避免全是长债', '黄金权重只在阈值内微调', '不为“躲通胀”临时买没研究过的资产']
  },
  {
    name: '衰退',
    tone: 'red',
    watch: ['萨姆规则触发', '信用利差快速走阔', '银行拨备连续上升'],
    effect: '权益回撤，高质量债券与黄金通常提供缓冲；小盘与周期股受损更重。',
    act: ['升级到“防御”阶段并执行清单', '备用金优先于一切', '按回撤梯度分批，而不是一次抄底']
  },
  {
    name: '政策重置',
    tone: 'blue',
    watch: ['央行降息或扩表', '财政大规模刺激', '利差明显回落'],
    effect: '风险资产常先于经济数据反弹；此时多数人仍在观望。',
    act: ['不因为“已经涨了一截”就放弃再平衡', '主动额度仍只用于看得懂的公司', '把这次的触发过程写进复盘']
  }
]

export interface CalEvent {
  date: string // YYYY-MM-DD
  label: string
  detail: string
  region: '美国' | '中国' | '个人'
  firm: boolean // true=官方已公布的固定日期；false=按往年规律估算
  checkedAt?: string // 核验日，不是数据发布时间
  source?: string
}

// 日期以官方发布为准；估算项标“约”。
export const CALENDAR: CalEvent[] = [
  { date: '2026-10-14', label: '美股三季报季开启', detail: '大型银行先发，看拨备与消费信贷质量', region: '美国', firm: false },
  { date: '2026-10-27', label: 'FOMC 议息（10/27–28）', detail: '关注对降息路径与缩表的措辞', region: '美国', firm: true, checkedAt: '2026-10-13', source: 'https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm' },
  { date: '2026-10-29', label: '大型科技财报密集周', detail: '微软、谷歌、Meta、亚马逊、苹果：看资本开支与AI回报', region: '美国', firm: false },
  { date: '2026-10-31', label: 'A股三季报披露截止', detail: '上市规则要求前九个月结束后一个月内披露；具体公司日期看预约与公告', region: '中国', firm: true, checkedAt: '2026-10-13', source: 'https://www.sse.com.cn/lawandrules/sselawsrules2025/stocks/mainipo/c/c_20260424_10816589.shtml' },
  { date: '2026-11-03', label: '美国中期选举', detail: '政策不确定性上升；只检查，不据此交易', region: '美国', firm: true, checkedAt: '2026-10-13', source: 'https://www.fec.gov/introduction-campaign-finance/election-results-and-voting-information/' },
  { date: '2026-11-06', label: '10月非农就业', detail: '08:30 美国东部时间；更新“萨姆规则读数”与“初请”', region: '美国', firm: true, checkedAt: '2026-10-13', source: 'https://www.bls.gov/schedule/news_release/empsit.htm' },
  { date: '2026-11-10', label: '10月 CPI', detail: '08:30 美国东部时间；看核心服务通胀是否回落', region: '美国', firm: true, checkedAt: '2026-10-13', source: 'https://www.bls.gov/schedule/news_release/cpi.htm' },
  { date: '2026-11-20', label: '英伟达财报', detail: 'AI算力需求的风向标', region: '美国', firm: false },
  { date: '2026-12-04', label: '11月非农就业', detail: '08:30 美国东部时间；更新信号仪表盘', region: '美国', firm: true, checkedAt: '2026-10-13', source: 'https://www.bls.gov/schedule/news_release/empsit.htm' },
  { date: '2026-12-09', label: 'FOMC 议息（12/8–9）+ 点阵图', detail: '关注2027年利率路径沟通', region: '美国', firm: true, checkedAt: '2026-10-13', source: 'https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm' },
  { date: '2026-12-15', label: '中央经济工作会议（约）', detail: '定下一年宏观政策基调', region: '中国', firm: false },
  { date: '2026-12-20', label: '检查明年资金需求', detail: '大额支出、应急、税费；决定2027年主动额度', region: '个人', firm: true },
  { date: '2026-12-31', label: '账户与税费整理', detail: '对账、整理持仓记录、移出长期无研究价值的标的', region: '个人', firm: true },
  { date: '2027-01-08', label: '12月非农就业', detail: '08:30 美国东部时间；更新信号仪表盘', region: '美国', firm: true, checkedAt: '2026-10-13', source: 'https://www.bls.gov/schedule/news_release/empsit.htm' },
  { date: '2027-01-15', label: '年度复盘', detail: '用本页“年度复盘”页签，对照年初判断与实际', region: '个人', firm: true }
]

export const MONTHLY_TASKS = [
  '更新「风险仪表盘」的六项信号',
  '核对备用金能覆盖几个月必要支出',
  '检查配置权重是否触及偏离阈值（到检查日才动）',
  '给本月每笔买卖补一条决策记录（37.4）',
  '主动持仓：有无证伪条件被触发？'
]
export const YEAR_END_TASKS = [
  '算出全年净收益、费用、最大回撤',
  '对照年初判断，填写「年度复盘」',
  '确认2027年的主动额度（可以是零）',
  '检查应急储备与已知大额支出',
  '修订愿望账本（第38章）'
]

export const FOCUS = new Set(['NVDA', 'MSFT', 'GOOGL', 'GOOG', 'AMZN', 'META', 'AAPL', 'TSLA', 'AVGO', 'TSM', 'JPM', 'BAC', 'WFC', 'C', 'NFLX'])

export interface Holding {
  id: string
  name: string
  role: string
  target: string // 底仓内目标占比 %
  band: string // 相对偏离阈值 %
  amount: string // 当前金额
}

export function cloneHoldings(rows: Holding[]): Holding[] {
  return rows.map(r => ({ ...r }))
}

export type HoldingsUndo = { message: string; snapshot: Holding[] }

// 书第9章9.10「先用宽基搭底仓」：权益占比是档位旋钮，权益内 A股宽基60%、标普500 30%、红利10%。
const broad = (equity: number): Holding[] => [
  { id: 'h1', name: 'A股宽基', role: '本土权益核心（沪深300、中证800这类）', target: String(equity * 0.6), band: '25', amount: '' },
  { id: 'h2', name: '标普500', role: '境外宽基，先查额度、溢价与汇率', target: String(equity * 0.3), band: '25', amount: '' },
  { id: 'h3', name: '红利低波', role: '风格倾斜，不替代宽基', target: String(equity * 0.1), band: '25', amount: '' },
  { id: 'h4', name: '中短债/纯债', role: '稳定与缓冲，查久期与信用', target: String(100 - equity), band: '25', amount: '' }
]
export const TEMPLATES: Array<{ id: string; label: string; rows: Holding[] }> = [
  { id: 'conservative', label: '保守档', rows: broad(30) },
  { id: 'balanced', label: '均衡档', rows: broad(50) },
  { id: 'aggressive', label: '积极档', rows: broad(70) },
  // 作者本人的五项等权案例，含主题指数恒生科技；书第9章9.2说明了它的问题，保留作对照
  { id: 'author', label: '作者案例', rows: [
    { id: 'h1', name: '红利低波', role: '现金流与低波动权益', target: '20', band: '25', amount: '' },
    { id: 'h2', name: '纯债基金', role: '稳定与缓冲', target: '20', band: '25', amount: '' },
    { id: 'h3', name: '标普500', role: '境外权益', target: '20', band: '25', amount: '' },
    { id: 'h4', name: '黄金ETF', role: '对冲货币与通胀', target: '20', band: '25', amount: '' },
    { id: 'h5', name: '恒生科技', role: '主题指数（书中建议放主动额度）', target: '20', band: '35', amount: '' }
  ] }
]
export const DEFAULT_HOLDINGS: Holding[] = TEMPLATES[1].rows

export const RULES = [
  '不借钱、不加杠杆、不融资买入',
  '备用金不投股票，也不用来补仓',
  '主动亏损不动用配置底仓，各管各的',
  SINGLE_CAP,
  THEME_CAP,
  '再平衡只在检查日做，用相对偏离阈值判断',
  '没看懂的不买；买入前写好证伪条件',
  '不依据宏观预测买卖（第16章），宏观只用来检查预算'
]
