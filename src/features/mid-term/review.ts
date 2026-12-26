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
    NTRA: ['高质量不追价', '价格已很高。要看检测量和收费能不能都守住。'],
    TEM: ['不追价', '价格比合理价高。要看卖数据的钱能不能收回来。'],
    GH: ['不追价', '价格已很高。等医保付费和利润得到证实。'],
    CAI: ['条件关注', '三季度自由现金流为负 3,970 万美元。另需复核经营现金流能否转正，报价仍高于价格线。', 'https://www.carislifesciences.com/about/news-and-media/caris-life-sciences-reports-third-quarter-2026-financial-results-and-increases-2026-revenue-guidance/'],
    BLLN: ['观察', '跟踪 Northstar Clear 上市后的订单和实收价格，计划日期不能证明已放量。'],
    VCYT: ['不追价', '价格比合理价高。去掉一次性的钱再看现金。'],
    ADPT: ['不追价', '现在的价要检测更多、医保多付。等下一季看。'],
    GRAL: ['事件观察', '等待 Galleri 审批和支付证据，二元结果不套用固定赔率。'],
    IOVA: ['高风险观察', '能涨的不多。要看治疗中心忙不忙、钱烧多快。'],
    MRNA: ['高风险观察', '定制疫苗要看审批、产量和定价，现在算不准。'],
  },
  adas: {
    TSLA: ['不追价', '现价要求无人驾驶兑现额外利润，需核实许可与无安全员运营成本。'],
    GOOGL: ['观察', '云业务支持母公司利润，但不能单独证明 Waymo 单车盈利。按智驾业务独立跟踪。', google],
    NVDA: ['只作参考', '汽车业务贡献与算力业务分开看，暂不赋予智驾独立估值。'],
    MBLY: ['条件关注', '三季度收入同比下降 2%，2027 年指引增速能否达到 5% 仍待验证。', 'https://ir.mobileye.com/news-releases/news-release-details/mobileye-releases-third-quarter-2026-results-updates-guidance'],
    PONY: ['高风险观察', '三季度 Robotaxi 服务收入同比增长 165.4%，但仍需核对单车盈利及现金消耗。', 'https://ir.pony.ai/node/8801/pdf'],
    WRD: ['高风险观察', '车队扩张需要融资，跟踪季度现金消耗及海外单车收入。'],
    BIDU: ['观察', '萝卜快跑占比有限，核对订单恢复与牌照进展。'],
    '9660.HK': ['不追价', '价格比合理价高。等芯片装车变成收到的钱。'],
    '6880.HK': ['条件关注', '价格快到最差情况了。等解禁和经营赚钱查清。'],
    HSAI: ['不追价', '出货一年多了 65.3%。可价格比合理价高，再看看。', 'https://investor.hesaitech.com/news-releases/news-release-details/hesai-group-reports-third-quarter-2026-unaudited-financial'],
    '2498.HK': ['回避', '价格比合理价高。还缺现金，产品又在降价。'],
    XPEV: ['观察', '检查新车型毛利率和软件收入，增长尚不足以提供目标安全边际。'],
    '002920': ['观察', '跟踪存储成本转嫁与智能驾驶域控毛利率。'],
    '603596': ['条件关注', '等线控制动新项目转量产，并核对转增后的每股盈利。'],
    '688326': ['回避', '还看不出能赚到现金。价格比合理价高。'],
  },
  robotics: {
    TSLA: ['事件观察', 'Optimus 需看到外部客户付费交付，暂不分摊整车估值。'],
    SYM: ['不追价', '最近一季收入多 26%。可价格比合理价高。', 'https://ir.symbotic.com/static-files/1d378ad5-b290-427b-983e-86030712cad9'],
    '9880.HK': ['高风险观察', '价格比合理价高。要看交货、欠款和利润。'],
    '688836': ['回避', '价格比最好情况还高。成本和利润要查清。'],
    '2432.HK': ['高风险观察', '现在的价要求卖得快、亏得少。盯着钱烧多快。'],
    '2590.HK': ['条件关注', '账上的现金先不算。等确认这笔钱能用。'],
    '601689': ['不追价', '价格比合理价高。机器人赚的钱要单独看。'],
    '2050.HK': ['条件关注（H 股）', '港股价接近合理价。要查机器人零件卖了多少。'],
    '688017': ['回避', '价格已很高。等订单变成收入和利润。'],
    '002472': ['不追价', '价格比合理价高。机器人生意占多少要查清。'],
    '300124': ['高质量不追价', '价格接近合理价。要看订单和收到的现金。'],
    '601100': ['不追价', '价格比最好情况还高。人形机器人收入要重算。'],
    '6954.T': ['不追价', '半年销售多 16.2%。可价格比合理价高。', 'https://www.fanuc.co.jp/en/ir/announce/pdf/2026/financialresult202609_e.pdf'],
    '6324.T': ['不追价', '价格已很高。要查美国订单和工厂忙不忙。'],
    '6506.T': ['不追价', '价格比合理价高。等订单带来更多利润。'],
  },
  'cn-semis': {
    '0981.HK': ['条件关注', '三季度毛利率升至 29.9%，H 股仍未达线，等折旧压力与产能利用率验证。', smic],
    '688981': ['回避', '三季度毛利率改善，但 A 股价格超出原乐观情景，按人民币模型单独评估。', smic],
    '1347.HK': ['不追价', '价格高于基准，核对新增产能的利用率和成熟制程单价。'],
    '002371': ['高质量不追价', '价格略比合理价高。要看设备验收和现金。'],
    '688012': ['不追价', '价格比合理价高。炒股赚的要和主业分开算。'],
    '688072': ['不追价', '价格比最好情况还高。主业赚多少要重算。'],
    '688120': ['不追价', '现在的价要求增长比预想快。要看验收和利润。'],
    '688256': ['高风险观察', '关注库存、预付款与回款是否匹配算力芯片收入。'],
    '688041': ['不追价', '价格比合理价高。要看芯片交货和欠款。'],
    '688825': ['不追价', '存储涨价的周期性强，需要中周期盈利，不能外推峰值利润。'],
    '688795': ['高风险观察', '价格比合理价高。大股东卖没卖要查。'],
    '688802': ['高风险观察', '价格比合理价高。主业赚不赚钱还要看。'],
    '688019': ['高质量不追价', '价格接近合理价。去掉一次性的钱再看增长。'],
    '688126': ['不追价', '价格比最好情况还高。等工厂忙起来、利润回来。'],
    '301269': ['不追价', '价格靠客户一直续费撑着。要看合同变成收入。'],
    '600584': ['不追价', '价格比合理价高。等新投的钱赚回来。'],
    '588200': ['观察', '基金单价不能替代跟踪指数点位，需核实指数估值与持仓集中度。'],
    '588170': ['观察', '检查与其他芯片基金的持仓重合和折溢价。'],
    '3191.HK': ['观察', '复核基金规模、买卖价差和成交深度。'],
  },
  'biotech-global': {
    ONC: ['高质量不追价', '按美股价格看。盯着主打药在美国卖得快不快。'],
    '1276.HK': ['观察（H 股）', '要看签约的钱到没到账、海外试验到哪了。'],
    '1801.HK': ['观察', '价格接近合理价。要看合作进展和收到的钱。'],
    '9926.HK': ['事件观察', '只是粗算。等全球试验结果和审批意见。'],
    SMMT: ['事件观察', '关键资产结果高度集中，等待全球试验及申报证据。'],
    '6990.HK': ['不追价', '价格靠国外伙伴把药做成。要看分成钱到没到。'],
    '3692.HK': ['不追价', '价格比合理价高。一次性的钱要分开算。'],
    '1093.HK': ['观察', '核实授权现金流和存量药品降价压力。'],
    '688506': ['事件观察', '等待海外申报及全球试验数据，暂不计入未兑现的里程碑。'],
    HCM: ['观察', '半年收入接近上年同期，需确认呋喹替尼海外销售与授权现金流。', 'https://www.sec.gov/Archives/edgar/data/1648257/000110465926088458/hcm-20260730xex99d1.htm'],
    LEGN: ['条件关注', '三季度 CARVYKTI 全球销售同比增长 36%，美国增长 19%。需核实美国环比增长和利润分成。', 'https://www.sec.gov/Archives/edgar/data/1801198/000180119826000026/a991earningsreleaseq32026.htm'],
    ZLAB: ['高风险观察', '价格比合理价高。等卖药的钱盖过开销。'],
    '2269.HK': ['等待证据', '美国那份限制名单还没出来。以前的价先不用。'],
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
const CURRENCY: Record<string, string> = { CNY: '元', HKD: '港元', USD: '美元', JPY: '日元' }
export const priceText = (value: number, currency: string) => `${value} ${CURRENCY[currency] ?? currency}`
export function reviewLabel({ model, fragile, primary }: Review) {
  if (!model || !primary) return '还没估出便宜价'
  if (fragile && model.ratio !== null) return '价格贴近最差情况，便宜价算不准'
  if (model.state === '跌至悲观价，模型待重估') return '比估的最差价还低，要重新算'
  const line = priceText(Number(model.threshold.toFixed(2)), primary.currency)
  return model.ratio !== null && model.ratio >= 2 ? `到便宜价了（约 ${line}），还要再查` : `跌到约 ${line}才算便宜`
}

/** 每天的报价比复核时新，就按新价重算旧模型 */
export function atLatest(item: Review, latest?: Latest): Review {
  const { primary, model } = item
  const now = primary && latest?.[primary.code]
  if (!primary || !model || !now || now.day <= primary.date) return item
  const next = reprice(now.value, primary.currency, [primary.currency, model.bear, model.base, model.bull])
  return next ? { ...item, model: next, fragile: next.downside >= -0.05 } : item
}

/** 有新结论的，评级和分组跟新结论走 */
export function shownRating(item: Review, c: ThemeCompany, newer?: ReviewedGate) {
  if (!newer) return { rating: item.rating, group: item.group, changed: item.changed }
  const rating = newer.rating.replace(/（.*）/, '')
  const group = rating === '等待证据' ? 'unrated' as const : ratingGroup(rating)
  return { rating, group, changed: group !== ratingGroup(c.rating) }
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
