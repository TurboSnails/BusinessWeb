// 美银全球金融压力指数（GFSI）41 个分项与本站复刻的逐项对照（静态，口径见 L-119 SPEC 附录 A 与 L-124 SPEC 第 2 节）。
// ids 是 public/data/stress-signal.json 里 components / v2.components 的 id（scripts/lib/stress-signal.mjs COMPONENTS、V2_COMPONENTS）。
// 美银 2024 年的名单是 42 项，2026 年去掉 Libor-OIS 后为 41 项。

export type BofaGroup = 'risk' | 'skew' | 'flow'
export type CoverageStatus = 'replicated' | 'added' | 'reference' | 'unavailable'
export type UnavailableReason = 'paid' | 'no-free-history' | 'discontinued'

export interface BofaItem {
  /** 美银原名 */
  bofa: string
  /** 中文说法 */
  label: string
  group: BofaGroup
  status: CoverageStatus
  /** 对应的分项 id（payload 里的 id）；拿不到的为空 */
  ids: string[]
  /** 已复刻：原版（23 项）的代用；扩充版新增：用什么算 */
  proxy?: string
  /** 扩充版改用的隐含波动（来源与起点） */
  implied?: string
  /** 扩充版新增的数据来源 */
  source?: string
  reference?: 'eem' | 'hyg' | 'ieac' | 'ihyg'
  reason?: UnavailableReason
  /** 拿不到的具体原因 */
  note?: string
}

export const GROUP_LABEL: Record<BofaGroup, string> = { risk: '风险', skew: '偏斜（对冲需求）', flow: '资金流向' }
export const STATUS_LABEL: Record<CoverageStatus, string> = { replicated: '已复刻', added: '扩充版新增', reference: '仅供观察', unavailable: '尚未覆盖' }
export const REASON_LABEL: Record<UnavailableReason, string> = { paid: '付费终端', 'no-free-history': '缺少可用长序列', discontinued: '已停发' }

const R = (bofa: string, label: string, ids: string[], proxy: string, implied?: string): BofaItem => ({ bofa, label, group: 'risk', status: 'replicated', ids, proxy, implied })
const A = (group: BofaGroup, bofa: string, label: string, id: string, proxy: string, source: string): BofaItem => ({ bofa, label, group, status: 'added', ids: [id], proxy, source })
const P = (group: BofaGroup, bofa: string, label: string, reference: BofaItem['reference'], proxy: string): BofaItem => ({ bofa, label, group, status:'reference', ids:[], reference, proxy })
const U = (group: BofaGroup, bofa: string, label: string, reason: UnavailableReason, note: string): BofaItem => ({ bofa, label, group, status: 'unavailable', ids: [], reason, note })

export const BOFA_ITEMS: BofaItem[] = [
  // ---- 风险（29）
  R('SP500 Imp Vol', '标普 500 隐含波动', ['R1'], 'VIX'),
  R('Nikkei Imp Vol', '日经隐含波动', ['R2'], '日经 225 已实现波动', '日经 VI（Yahoo，2018 起）'),
  R('HSI Imp Vol', '恒指隐含波动', ['R3'], '恒指已实现波动', 'CBOE 中国大盘 ETF 波动 VXFXI（2011 起，近似）'),
  R('FTSE Imp Vol', '富时隐含波动', ['R4'], '富时 100 已实现波动'),
  R('ESTX50 Imp Vol', '斯托克 50 隐含波动', ['R5'], '德国 DAX 已实现波动', 'VSTOXX（STOXX，1999 起）'),
  R('USDJPY Imp Vol', '美元兑日元隐含波动', ['R7'], '已实现波动'),
  R('EURUSD Imp Vol', '欧元兑美元隐含波动', ['R8'], '已实现波动'),
  R('GBPUSD Imp Vol', '英镑兑美元隐含波动', ['R9'], '已实现波动'),
  R('Int Rate Imp Vol USD', '美元利率隐含波动', ['R6'], '美债 10 年收益率日变动的波动', 'MOVE 指数（2002 起）'),
  A('risk', 'Int Rate Imp Vol EUR', '欧元利率隐含波动', 'R14', '德债 10 年收益率日变动的波动（已实现）', '德国央行'),
  R('Comdty Imp Vol Crude', '原油隐含波动', ['R10'], 'WTI 已实现波动', 'CBOE OVX（2009 起）'),
  R('Comdty Imp Vol Gold', '黄金隐含波动', ['R11'], '黄金期货已实现波动', 'CBOE GVZ（2009 起）'),
  R('Comdty Imp Vol Copper', '铜隐含波动', ['R12'], '铜期货已实现波动'),
  R('IG Corp CDS USD', '美元投资级信用', ['C1'], 'Baa 与 10 年国债利差'),
  R('HY Corp CDS USD', '美元高收益信用', ['C3'], '高收益债基相对国债基的回撤'),
  P('risk', 'IG Corp CDS EUR', '欧元投资级信用', 'ieac', 'IEAC 相对 IBGX 的总回报差，无法直接衡量 CDS 利差'),
  P('risk', 'HY Corp CDS EUR', '欧元高收益信用', 'ihyg', 'IHYG 相对 IBGX 的总回报差，无法直接衡量 CDS 利差'),
  R('3Y/5Y Credit Curve EUR', '欧元信用曲线（违约溢价）', ['C2'], '美国 Baa 与 Aaa 利差（币种不同）'),
  U('risk', 'IG Foreign Sovereign Bond Spread', '投资级外国主权利差', 'no-free-history', '可用的混合评级或公司债序列不能拆出投资级主权债'),
  U('risk', 'Sub-IG Foreign Sovereign Bond Spread', '高收益外国主权利差', 'no-free-history', '缺少单独按非投资级划分的主权债序列'),
  A('risk', 'Euro member Bond Spread', '欧元区成员国利差', 'C4', '全部政府债与 AAA 级收益率曲线的 10 年利差', 'ECB'),
  U('risk', 'Euribor-OIS', 'Euribor 与 OIS 利差', 'no-free-history', 'ECB 不再提供日度 Euribor（授权限制），免费的只有月度'),
  U('risk', 'Tibor-OIS', 'Tibor 与 OIS 利差', 'paid', '尚未核实可持续使用的公开同口径日线'),
  R('Govt-OIS USD', '美元国债与 OIS 利差', ['F3'], '联邦基金利率与 3 个月国债利差'),
  A('risk', 'Govt-OIS EUR', '欧元政府债与 OIS 利差', 'F4', 'EONIA / €STR 与 AAA 级 3 个月收益率的利差', 'ECB'),
  U('risk', 'Basis Swap EURUSD', '欧元兑美元基差互换', 'paid', '尚未核实可持续使用的公开同口径日线'),
  U('risk', 'Basis Swap USDJPY', '美元兑日元基差互换', 'paid', '尚未核实可持续使用的公开同口径日线'),
  U('risk', 'Bond Basis USD', '美元债券基差', 'discontinued', 'FRED 的掉期利率 2016 年停更'),
  U('risk', 'Bond Basis EUR', '欧元债券基差', 'paid', '尚未核实可持续使用的公开同口径日线'),
  // ---- 偏斜（8）
  { bofa: 'SP500 Skew', label: '标普 500 偏斜', group: 'skew', status: 'replicated', ids: ['S1'], proxy: 'CBOE SKEW' },
  U('skew', 'ESTX50 Skew', '斯托克 50 偏斜', 'paid', '尚未核实可持续使用的公开同口径日线'),
  U('skew', 'Nikkei Skew', '日经偏斜', 'paid', '尚未核实可持续使用的公开同口径日线'),
  A('skew', 'USDJPY Skew', '美元兑日元偏斜', 'S5', '美元兑日元 21 日跌幅（日元走强）', 'FRED'),
  A('skew', 'EURJPY Skew', '欧元兑日元偏斜', 'S4', '欧元兑日元 21 日跌幅', 'FRED'),
  { bofa: 'AUDJPY Skew', label: '澳元兑日元偏斜', group: 'skew', status: 'replicated', ids: ['S3'], proxy: '澳元兑日元 21 日跌幅' },
  U('skew', 'CDS Index Skew USD', '美元 CDS 指数偏斜', 'paid', '尚未核实可持续使用的公开同口径日线'),
  U('skew', 'CDS Index Skew EUR', '欧元 CDS 指数偏斜', 'paid', '尚未核实可持续使用的公开同口径日线'),
  // ---- 资金流向（4）
  P('flow', 'Equity Fund Flow EM', '新兴市场股票基金流向', 'eem', 'EEM 份额变化，仅代表这只新兴市场股票基金'),
  P('flow', 'HY Bond Flow', '高收益债基金流向', 'hyg', 'HYG 份额变化，仅代表这只高收益债基金'),
  {
    bofa: 'Money Mkt Flow', label: '货币基金流向', group: 'flow', status: 'replicated', ids: ['W1'],
    proxy: '零售货币基金规模 4 周变化（FRED 约每月才更新；扩充版在其后接 ICI 每周数据）',
  },
  U('flow', 'Volume Flow', '成交量流向', 'paid', '美银自有口径，无免费数据'),
]

/** 原版里不与美银分项一一对应的代用 */
export const EXTRA_PROXIES: { id: string; label: string; note: string }[] = [
  { id: 'R13', label: '新兴市场股票波动', note: 'EEM 已实现波动；扩充版 2013 年起改用 CBOE VXEEM 隐含波动' },
  { id: 'F2', label: '商业票据与国债利差', note: '3 个月金融商业票据减 3 个月国债，资金市场压力' },
  { id: 'S2', label: 'VIX 期限结构', note: 'VIX ÷ VIX3M，短期对冲需求' },
  { id: 'F1', label: 'TED 利差', note: '对应美银已删去的 Libor-OIS；2022-01 停发，只在之前的历史里计数' },
]

export const BOFA_COUNTS = {
  total: BOFA_ITEMS.length,
  replicated: BOFA_ITEMS.filter(i => i.status === 'replicated').length,
  added: BOFA_ITEMS.filter(i => i.status === 'added').length,
  reference: BOFA_ITEMS.filter(i => i.status === 'reference').length,
  unavailable: BOFA_ITEMS.filter(i => i.status === 'unavailable').length,
  implied: BOFA_ITEMS.filter(i => i.implied).length,
}

// ---------------------------------------------------------------- 原版 23 项的读数说明（页面「分项明细」折叠区）

export type MoveGroup = 'vol' | 'credit' | 'funding' | 'hedge' | 'flow'
export const MOVE_GROUP_LABEL: Record<MoveGroup, { name: string; hint: string }> = {
  vol: { name: '波动', hint: '价格摆动有多剧烈' },
  credit: { name: '信用', hint: '借钱给企业要多少补偿' },
  funding: { name: '资金市场', hint: '短期借钱贵不贵' },
  hedge: { name: '避险与对冲', hint: '有没有人在抢保护、往安全货币躲' },
  flow: { name: '资金流向', hint: '钱有没有撤到货币基金' },
}

export interface ComponentMeta {
  group: MoveGroup
  /** 读数单位（跟在数字后面） */
  unit: string
  digits: number
  /** 读数是什么 */
  what: string
  /** 为什么它变大说明压力变大 */
  why: string
}

const VOL = (what: string): ComponentMeta => ({ group: 'vol', unit: '%', digits: 1, what: `${what}过去 21 个交易日日涨跌幅的波动（年化）`, why: '价格摆动变大，说明市场分歧和恐慌在升温' })

/** 键为 payload components 的 id（scripts/lib/stress-signal.mjs COMPONENTS）；所有分项都已统一成「越大压力越大」 */
export const COMPONENT_META: Record<string, ComponentMeta> = {
  R1: { group: 'vol', unit: '点', digits: 1, what: '标普 500 期权隐含的未来 30 天波动', why: '大家愿意花更多钱买保护，说明怕跌' },
  R2: VOL('日经 225 '),
  R3: VOL('恒生指数 '),
  R4: VOL('富时 100 '),
  R5: VOL('德国 DAX '),
  R6: { group: 'vol', unit: '个基点', digits: 1, what: '美债 10 年收益率每日变动的波动（21 日）', why: '利率上蹿下跳，债市定价不稳，会传到所有资产' },
  R7: VOL('美元兑日元'),
  R8: VOL('欧元兑美元'),
  R9: VOL('英镑兑美元'),
  R10: VOL('WTI 原油'),
  R11: VOL('黄金期货'),
  R12: VOL('铜期货'),
  R13: VOL('新兴市场股票 ETF（EEM）'),
  C1: { group: 'credit', unit: '个百分点', digits: 2, what: 'Baa 级公司债收益率减 10 年国债', why: '利差变宽，说明投资者要更多补偿才肯借钱给企业' },
  C2: { group: 'credit', unit: '个百分点', digits: 2, what: 'Baa 级减 Aaa 级公司债收益率', why: '差的公司比好的公司多付的利息变多，说明违约担心上升' },
  C3: { group: 'credit', unit: '%', digits: 2, what: '高收益债基相对中期国债基离一年高点的回撤', why: '回撤加深，说明垃圾债在被抛售' },
  F1: { group: 'funding', unit: '个百分点', digits: 2, what: '3 个月 Libor 减 3 个月国债（2022-01 停发）', why: '银行之间互相借钱要的风险溢价' },
  F2: { group: 'funding', unit: '个百分点', digits: 2, what: '3 个月金融商业票据减 3 个月国债', why: '金融机构短期融资变贵，资金面在收紧' },
  F3: { group: 'funding', unit: '个百分点', digits: 2, what: '联邦基金利率减 3 个月国债', why: '资金抢购短期国债避险时，国债收益率被压低、利差变宽' },
  S1: { group: 'hedge', unit: '点', digits: 1, what: 'CBOE SKEW：标普深度虚值看跌期权相对贵的程度', why: '有人在买「大跌保险」，尾部担心上升' },
  S2: { group: 'hedge', unit: '', digits: 3, what: 'VIX ÷ 3 个月 VIX', why: '比值上升（尤其超过 1），说明眼前的恐慌高于远期' },
  S3: { group: 'hedge', unit: '%', digits: 2, what: '澳元兑日元 21 日跌幅（正数为下跌）', why: '资金撤出高息货币、回流日元避险' },
  W1: { group: 'flow', unit: '%', digits: 2, what: '零售货币基金规模 4 周变化', why: '钱涌进货币基金，说明在躲风险' },
}
