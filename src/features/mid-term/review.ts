import type { MidTermTheme, ThemeCompany } from '../../data/midTermThemes'
import { ARCHIVED_COMPANIES } from '../ai-token-economics/investArchive'
import { ratingGroup } from '../research/rating'
import { findReviewed, type ReviewedGate } from '../research/reviewedGates'
import quotes from './quotes-2026-12-18.json'

export const REVIEW_DAY = '2026-12-18'
type Id = MidTermTheme['id']
type Scenario = [currency: string, bear: number, base: number, bull?: number]
type Inputs = Record<string, Scenario>
const us = (a: number,b: number,c: number): Scenario => ['USD',a,b,c]
const hk = (a: number,b: number,c: number): Scenario => ['HKD',a,b,c]
const cn = (a: number,b: number,c: number): Scenario => ['CNY',a,b,c]

// 按六份题材底稿的“Bear / Base / Bull”列转录。多地上市只用模型所对应的交易单位。
// TSLA、GOOGL 等在不同题材的估值范围不同，不跨题材借用母公司估值。
const inputs: Record<Id, Inputs> = {
  ai: Object.fromEntries(ARCHIVED_COMPANIES.filter(c => c.bear && c.base).map(c => [c.code, ['USD', c.bear!, c.base!] as Scenario])),
  oncology: {
    NTRA: us(115,211,331), TEM: us(27,57,103), GH: us(46,94,187), CAI: us(12,23.9,36.3),
    BLLN: us(59,111,172), VCYT: us(18.7,30.4,41.6), ADPT: us(10.8,23.3,38.6), IOVA: us(2.7,6.7,11.7),
  },
  adas: {
    TSLA: us(120,210,520), MBLY: us(3.8,5.6,8.5), PONY: us(1.8,4.8,8.4), WRD: us(1,4.3,8.4),
    '9660.HK': hk(1.74,3.1,5.34), '6880.HK': hk(143,219,335), HSAI: us(10.9,15.1,21.5),
    '2498.HK': hk(5.3,10.3,21.8), XPEV: us(5.5,9.9,18), '002920': cn(54.6,89.8,141),
    '603596': cn(13.2,23.9,35.2), '688326': cn(34,46.5,60),
  },
  robotics: {
    SYM: us(19.7,31.4,51), '9880.HK': hk(27.6,63.3,128.9), '688836': cn(111,198,356),
    '2432.HK': hk(6.4,13.3,25.5), '2590.HK': hk(3.4,8.4,13.7), '601689': cn(28.8,43.5,66.2),
    '2050.HK': hk(15.6,22.7,35), '688017': cn(76,164,306), '002472': cn(25.4,40.9,56.5),
    '300124': cn(41.1,56.6,75.2), '601100': cn(52.5,81.1,110.4), '6954.T': ['JPY',3460,5709,8174],
    '6324.T': ['JPY',2218,3802,6337], '6506.T': ['JPY',2159,3809,5551],
  },
  'cn-semis': {
    '0981.HK': hk(30.3,63.2,101.1), '688981': cn(25.8,53.8,86), '1347.HK': hk(30,60,105),
    '002371': cn(273,554,802), '688012': cn(100,193,313), '688072': cn(122,255,428),
    '688120': cn(96,180,264), '688256': cn(360,773,1289), '688041': cn(71,162,259),
    '688825': cn(15,29.8,51.1), '688795': cn(119,287,585), '688802': cn(120,281,563),
    '688019': cn(112,234,358), '688126': cn(9.1,15.5,25.2), '301269': cn(35,70,121), '600584': cn(26,49,72),
  },
  'biotech-global': {
    ONC: us(209,384,570), '1276.HK': hk(33,53,77.5), '1801.HK': hk(54,92,139),
    '9926.HK': hk(50,95,150), '6990.HK': hk(220,330,550), '3692.HK': hk(21.3,35.3,51),
    '1093.HK': hk(5.7,9.2,12.8), HCM: us(11,15.5,20.3), LEGN: us(13.1,25.5,41),
    ZLAB: us(13,24,40), '2269.HK': hk(17.2,40.8,60),
  },
}

export function reprice(price: number, currency: string, model?: Scenario) {
  if (!model || currency !== model[0] || !Number.isFinite(price) || price <= 0) return
  const [, bear, base, bull] = model
  if (!(bear > 0 && base > bear && (bull === undefined || bull > base))) return
  const ratio = price > bear && price < base ? (base - price) / (price - bear) : null
  const threshold = (base + 2 * bear) / 3
  return { bear, base, bull, ratio, threshold, upside: base / price - 1, downside: bear / price - 1,
    state: price <= bear ? '跌至悲观价，模型待重估' : price >= base ? '已达原基准价' :
      price <= threshold ? '达到 2∶1 价格线' : '未到 2∶1 价格线' }
}

function quote(code: string) {
  const raw = quotes[code as keyof typeof quotes]
  if (!raw) return
  const [currency, value, time, symbol] = raw
  if (typeof currency !== 'string' || typeof value !== 'number' || typeof time !== 'string' || typeof symbol !== 'string') return
  const japan = currency === 'JPY'
  return { code, currency, value, date: time.slice(0,10), time, source: japan ? 'Yahoo Finance' : '腾讯证券',
    url: japan ? 'https://finance.yahoo.com/quote/' + symbol + '/history/' : 'https://gu.qq.com/' + symbol }
}

// 复核结论独立于原研究。价格只重算原模型的空间，不能替代经营条件。
type Assessment = [rating: string, reason: string, source?: string]
const smic = 'https://www1.hkexnews.hk/listedco/listconews/sehk/2026/1112/2026111200683_c.pdf'
const google = 'https://abc.xyz/investor/events/event-details/2026/2026-Q3-Earnings-Call-2026-Ujou16CTw9/default.aspx'
const decisions: Record<Id, Record<string, Assessment>> = {
  ai: {
    AVGO: ['持有', 'FY26 第四季 AI 芯片收入同比增长 245%，自由现金流 133 亿美元。现价已接近旧基准，等下一季 AI 收入能否达到公司预计的 260 亿美元。', 'https://www.sec.gov/Archives/edgar/data/1730168/000173016826000089/avgo-11012026x8kxex99.htm'],
    TSM: ['观察（优先重估）', '11 月营收同比增长 63.5%，环比下降 4.3%。价格达线，原情景仍是初稿，需核实先进封装扩产与中周期利润。', 'https://pr.tsmc.com/english/news/3361'],
    ASML: ['观察', '三季度销售额 117 亿欧元。股价上涨后原模型已低于 2∶1，等 EUV 出货和订单验证。', 'https://www.investor.asml.com/news-releases/news-release-details/asml-reports-eu11.7-billion-total-net-sales-and-eu5.0-billion-net-income-q3-2026'],
    LRCX: ['观察（优先重估）', '9 月季收入 82.2 亿美元，毛利率 52.3%。需验证存储设备订单增长能否持续，避免按周期高点外推。', 'https://investor.lamresearch.com/2026-10-21-Lam-Research-Corporation-Reports-Financial-Results-for-the-Quarter-Ended-September-27%2C-2026'],
    INTC: ['回避', '股价贴近旧悲观价，分母过小会夸大盈亏比。外部代工收入和营业转盈均需重新核实。'],
    CRWV: ['回避', '融资成本仍是关键，等调整后营业利润持续覆盖净利息再复核。'],
    MSFT: ['持有', 'FY27 第一季 Azure 收入增长 48%。价格线已到，仍等下一季增速至少 40% 且剩余履约义务不环比下降。', 'https://www.microsoft.com/en-us/investor/events/fy-2027/earnings-fy-2027-q1'],
    GOOGL: ['持有', '三季度云收入同比增长 103%。跟踪云利润率与算力折旧，缺少题材同口径情景价。', google],
  },
  oncology: {
    NTRA: ['高质量不追价', '价格接近乐观情景，跟踪检测量增速与实际收费能否同时维持。'],
    TEM: ['不追价', '报价超过原基准，需要数据授权收入和现金回款支持更高估值。'],
    GH: ['不追价', '已接近乐观情景，等医保覆盖和检测毛利率验证。'],
    CAI: ['条件关注', '三季度自由现金流为负 3,970 万美元。另需复核经营现金流能否转正，报价仍高于价格线。', 'https://www.carislifesciences.com/about/news-and-media/caris-life-sciences-reports-third-quarter-2026-financial-results-and-increases-2026-revenue-guidance/'],
    BLLN: ['观察', '跟踪 Northstar Clear 上市后的订单和实收价格，计划日期不能证明已放量。'],
    VCYT: ['不追价', '已超过原基准，需剔除一次性影响后再判断现金流。'],
    ADPT: ['不追价', '当前定价依赖更高的检测量和报销覆盖，等待下一季验证。'],
    GRAL: ['事件观察', '等待 Galleri 审批和支付证据，二元结果不套用固定赔率。'],
    IOVA: ['高风险观察', '基准上涨空间有限，核对治疗中心利用率和现金消耗。'],
    MRNA: ['高风险观察', '个体化疫苗商业化取决于申报、产能和定价，旧平台估值不足以覆盖新适应症。'],
  },
  adas: {
    TSLA: ['不追价', '现价要求无人驾驶兑现额外利润，需核实许可与无安全员运营成本。'],
    GOOGL: ['观察', '云业务支持母公司利润，但不能单独证明 Waymo 单车盈利。按智驾业务独立跟踪。', google],
    NVDA: ['只作参考', '汽车业务贡献与算力业务分开看，暂不赋予智驾独立估值。'],
    MBLY: ['条件关注', '三季度收入同比下降 2%，2027 年指引增速能否达到 5% 仍待验证。', 'https://ir.mobileye.com/news-releases/news-release-details/mobileye-releases-third-quarter-2026-results-updates-guidance'],
    PONY: ['高风险观察', '三季度 Robotaxi 服务收入同比增长 165.4%，但仍需核对单车盈利及现金消耗。', 'https://ir.pony.ai/node/8801/pdf'],
    WRD: ['高风险观察', '车队扩张需要融资，跟踪季度现金消耗及海外单车收入。'],
    BIDU: ['观察', '萝卜快跑占比有限，核对订单恢复与牌照进展。'],
    '9660.HK': ['不追价', '超过原基准，等待智驾芯片装车量转为毛利和现金回款。'],
    '6880.HK': ['条件关注', '已进入原价格区间，但靠近悲观价。等解禁安排、第三方份额与经营盈利核实后重估。'],
    HSAI: ['不追价', '三季度毛利率 41%，出货同比增长 65.3%。最新报价已越过原基准，等价格竞争与毛利率再验证。', 'https://investor.hesaitech.com/news-releases/news-release-details/hesai-group-reports-third-quarter-2026-unaudited-financial'],
    '2498.HK': ['回避', '价格高于原基准，优先复核经营现金流缺口与激光雷达降价压力。'],
    XPEV: ['观察', '检查新车型毛利率和软件收入，增长尚不足以提供目标安全边际。'],
    '002920': ['观察', '跟踪存储成本转嫁与智能驾驶域控毛利率。'],
    '603596': ['条件关注', '等线控制动新项目转量产，并核对转增后的每股盈利。'],
    '688326': ['回避', '收入转化为现金与盈利的证据不足，价格仍超过原基准。'],
  },
  robotics: {
    TSLA: ['事件观察', 'Optimus 需看到外部客户付费交付，暂不分摊整车估值。'],
    SYM: ['不追价', 'FY26 第四季收入同比增长 26%，但现价超过原基准，需核对大客户订单及利润兑现。', 'https://ir.symbotic.com/static-files/1d378ad5-b290-427b-983e-86030712cad9'],
    '9880.HK': ['高风险观察', '报价超过原基准，检查整机交付、应收账款和毛利率。'],
    '688836': ['回避', '价格超过原乐观价，需核实量产成本与扣非利润。'],
    '2432.HK': ['高风险观察', '现价要求协作机器人快速放量并改善亏损，关注现金消耗。'],
    '2590.HK': ['条件关注', '仍按不计净现金的保守口径，等回款及净现金可用性确认。'],
    '601689': ['不追价', '价格高于原基准，机器人新增利润需与汽车主业分开验证。'],
    '2050.HK': ['条件关注（H 股）', 'H 股接近基准，需核实执行器收入。A 股仅列报价，不沿用港元模型。'],
    '688017': ['回避', '价格接近原乐观情景，等减速器订单转收入和利润。'],
    '002472': ['不追价', '已超过基准，核实齿轮主业盈利与机器人业务实际占比。'],
    '300124': ['高质量不追价', '接近基准，跟踪工业自动化订单和经营现金流。'],
    '601100': ['不追价', '价格超过原乐观价，需重估人形业务的实收收入。'],
    '6954.T': ['不追价', '截至 9 月的半年销售额同比增长 16.2%，现价已超过原基准，复核工业机器人订单。', 'https://www.fanuc.co.jp/en/ir/announce/pdf/2026/financialresult202609_e.pdf'],
    '6324.T': ['不追价', '接近原乐观情景，核实北美人形订单与产能利用率。'],
    '6506.T': ['不追价', '超过原基准，等伺服和机器人订单带动利润率提升。'],
  },
  'cn-semis': {
    '0981.HK': ['条件关注', '三季度毛利率升至 29.9%，H 股仍未达线，等折旧压力与产能利用率验证。', smic],
    '688981': ['回避', '三季度毛利率改善，但 A 股价格超出原乐观情景，按人民币模型单独评估。', smic],
    '1347.HK': ['不追价', '价格高于基准，核对新增产能的利用率和成熟制程单价。'],
    '002371': ['高质量不追价', '价格略高于基准，核实设备验收进度和经营现金流。'],
    '688012': ['不追价', '超过基准，先分离投资收益与刻蚀设备主业利润。'],
    '688072': ['不追价', '超过乐观情景，需按薄膜沉积主业重新核算每股盈利。'],
    '688120': ['不追价', '核对抛光设备验收与毛利率，现价要求高于基准的增长。'],
    '688256': ['高风险观察', '关注库存、预付款与回款是否匹配算力芯片收入。'],
    '688041': ['不追价', '现价超过基准，核对服务器芯片交付和应收账款。'],
    '688825': ['不追价', '存储涨价的周期性强，需要中周期盈利，不能外推峰值利润。'],
    '688795': ['高风险观察', '需核对实际解禁与减持披露，股价仍高于基准。'],
    '688802': ['高风险观察', '扣非盈利与芯片交付仍需验证，现价超过基准。'],
    '688019': ['高质量不追价', '接近基准，剔除非经常收益后复核材料主业增速。'],
    '688126': ['不追价', '高于原乐观情景，等待硅片利用率和毛利率修复。'],
    '301269': ['不追价', '估值依赖国产 EDA 的持续续费，核对合同转收入进度。'],
    '600584': ['不追价', '价格超过基准，等先进封装增量利润和资本开支回报验证。'],
    '588200': ['观察', '基金单价不能替代跟踪指数点位，需核实指数估值与持仓集中度。'],
    '588170': ['观察', '检查与其他芯片基金的持仓重合和折溢价。'],
    '3191.HK': ['观察', '复核基金规模、买卖价差和成交深度。'],
  },
  'biotech-global': {
    ONC: ['高质量不追价', '按美股 ADS 估值，关注泽布替尼美国销售增速及经营利润率。'],
    '1276.HK': ['观察（H 股）', '按原港元情景比较，核对授权首付款到账与海外临床进度。'],
    '1801.HK': ['观察', '接近原基准，跟踪合作里程碑和国内销售回款。'],
    '9926.HK': ['事件观察', '仅作粗略敏感性测算，等全球试验结果及监管反馈。'],
    SMMT: ['事件观察', '关键资产结果高度集中，等待全球试验及申报证据。'],
    '6990.HK': ['不追价', '估值依赖海外合作方推进适应症，核实里程碑兑现。'],
    '3692.HK': ['不追价', '报价超过原基准，需分离一次性授权收入。'],
    '1093.HK': ['观察', '核实授权现金流和存量药品降价压力。'],
    '688506': ['事件观察', '等待海外申报及全球试验数据，暂不计入未兑现的里程碑。'],
    HCM: ['观察', '半年收入接近上年同期，需确认呋喹替尼海外销售与授权现金流。', 'https://www.sec.gov/Archives/edgar/data/1648257/000110465926088458/hcm-20260730xex99d1.htm'],
    LEGN: ['条件关注', '三季度 CARVYKTI 全球销售同比增长 36%，美国增长 19%。需核实美国环比增长和利润分成。', 'https://www.sec.gov/Archives/edgar/data/1801198/000180119826000026/a991earningsreleaseq32026.htm'],
    ZLAB: ['高风险观察', '高于基准，等待引进产品销售覆盖研发与商业化成本。'],
    '2269.HK': ['等待证据', '尚未核实美国限制名单终稿及适用范围，暂停沿用原价格门槛。'],
    '513120': ['观察', '核对美国限制名单与成分股敞口，再判断政策影响。'],
    '159567': ['观察', '核对基金持仓与其他创新药基金的重复敞口及流动性。'],
  },
}

export function review(id: Id, c: ThemeCompany) {
  const codes = c.code.split(' / ')
  const code = codes.find(key => inputs[id][key]) ?? codes[0]
  const primary = quote(code)
  const others = codes.filter(x => x !== code).map(quote).filter(q => q !== undefined)
  const model = primary && code !== '2269.HK' ? reprice(primary.value, primary.currency, inputs[id][code]) : undefined
  const [rating, reason, source] = decisions[id][code] ?? ['等待证据', '合并记录须逐家公司拆分，不能用一个价格或评级代表整组。']
  const group = rating === '等待证据' ? 'unrated' : ratingGroup(rating)
  const fragile = !!model && model.downside >= -0.05
  const anchor = id === 'ai' ? ARCHIVED_COMPANIES.find(x => x.code === code)?.valuation : undefined
  return { rating, reason, source, primary, others, model, group, fragile, anchor,
    changed: group !== ratingGroup(c.rating), reached: !fragile && !!model && model.ratio !== null && model.ratio >= 2 }
}

export type Review = ReturnType<typeof review>
export function reviewLabel({ model, fragile }: Review) {
  if (!model) return '暂无可比估值'
  if (fragile && model.ratio !== null) return '接近悲观价，比例失真'
  if (model.ratio === null) return model.state
  return model.ratio.toFixed(2) + '∶1 · ' + model.state
}

type Latest = Record<string, { day: string; value: number }>

/** 本次复核之后又重算过的（公司库，或单独重算的），以新结论为准。单独重算的没有自带报价，用本题材每天更新的 */
export const newerReview = (gates: readonly ReviewedGate[] | null, c: ThemeCompany, latest?: Latest): ReviewedGate | undefined => {
  const found = findReviewed(gates, c.code)
  if (!found || found.date <= REVIEW_DAY) return undefined
  const now = latest?.[found.code]
  return found.gap === undefined && now ? { ...found, gap: 1 - found.gate / now.value } : found
}

/** 现在算不算到便宜价：有新结论看新结论；没有才拿本题材的旧模型，配每天自动更新的报价重算 */
export function reachedNow(item: Review, newer?: ReviewedGate, latest?: Latest): boolean {
  if (newer) return newer.gap !== undefined && newer.gap <= 0 && !/^(回避|等待证据)/.test(newer.rating)
  const { primary, model } = item
  const now = primary && latest?.[primary.code]
  if (!primary || !model || !now || now.day <= primary.date) return item.reached
  const next = reprice(now.value, primary.currency, [primary.currency, model.bear, model.base, model.bull])
  return !!next && next.downside < -0.05 && next.ratio !== null && next.ratio >= 2
}
