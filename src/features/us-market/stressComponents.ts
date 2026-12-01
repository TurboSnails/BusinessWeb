// 美银全球金融压力指数（GFSI）41 个分项与本站复刻的逐项对照（静态，口径见 L-119 SPEC 附录 A 与 L-124 SPEC 第 2 节）。
// ids 是 public/data/stress-signal.json 里 components / v2.components 的 id（scripts/lib/stress-signal.mjs COMPONENTS、V2_COMPONENTS）。
// 美银 2024 年的名单是 42 项，2026 年去掉 Libor-OIS 后为 41 项。

export type BofaGroup = 'risk' | 'skew' | 'flow'
export type CoverageStatus = 'replicated' | 'added' | 'unavailable'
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
  reason?: UnavailableReason
  /** 拿不到的具体原因 */
  note?: string
}

export const GROUP_LABEL: Record<BofaGroup, string> = { risk: '风险', skew: '偏斜（对冲需求）', flow: '资金流向' }
export const STATUS_LABEL: Record<CoverageStatus, string> = { replicated: '已复刻', added: '扩充版新增', unavailable: '拿不到' }
export const REASON_LABEL: Record<UnavailableReason, string> = { paid: '付费终端', 'no-free-history': '无免费长序列', discontinued: '已停发' }

const R = (bofa: string, label: string, ids: string[], proxy: string, implied?: string): BofaItem => ({ bofa, label, group: 'risk', status: 'replicated', ids, proxy, implied })
const A = (group: BofaGroup, bofa: string, label: string, id: string, proxy: string, source: string): BofaItem => ({ bofa, label, group, status: 'added', ids: [id], proxy, source })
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
  U('risk', 'IG Corp CDS EUR', '欧元投资级信用', 'no-free-history', 'FRED 的 ICE 欧元信用利差只给最近 3 年'),
  U('risk', 'HY Corp CDS EUR', '欧元高收益信用', 'no-free-history', 'FRED 的 ICE 欧元高收益利差只给最近 3 年'),
  R('3Y/5Y Credit Curve EUR', '欧元信用曲线（违约溢价）', ['C2'], '美国 Baa 与 Aaa 利差（币种不同）'),
  U('risk', 'IG Foreign Sovereign Bond Spread', '投资级外国主权利差', 'no-free-history', 'FRED 的新兴市场利差只给最近 3 年'),
  U('risk', 'Sub-IG Foreign Sovereign Bond Spread', '高收益外国主权利差', 'no-free-history', '同上'),
  A('risk', 'Euro member Bond Spread', '欧元区成员国利差', 'C4', '全部政府债与 AAA 级收益率曲线的 10 年利差', 'ECB'),
  U('risk', 'Euribor-OIS', 'Euribor 与 OIS 利差', 'no-free-history', 'ECB 不再提供日度 Euribor（授权限制），免费的只有月度'),
  U('risk', 'Tibor-OIS', 'Tibor 与 OIS 利差', 'paid', '彭博等终端才有报价，没有免费数据'),
  R('Govt-OIS USD', '美元国债与 OIS 利差', ['F3'], '联邦基金利率与 3 个月国债利差'),
  A('risk', 'Govt-OIS EUR', '欧元政府债与 OIS 利差', 'F4', 'EONIA / €STR 与 AAA 级 3 个月收益率的利差', 'ECB'),
  U('risk', 'Basis Swap EURUSD', '欧元兑美元基差互换', 'paid', '彭博等终端才有报价，没有免费数据'),
  U('risk', 'Basis Swap USDJPY', '美元兑日元基差互换', 'paid', '彭博等终端才有报价，没有免费数据'),
  U('risk', 'Bond Basis USD', '美元债券基差', 'discontinued', 'FRED 的掉期利率 2016 年停更'),
  U('risk', 'Bond Basis EUR', '欧元债券基差', 'paid', '彭博等终端才有报价，没有免费数据'),
  // ---- 偏斜（8）
  { bofa: 'SP500 Skew', label: '标普 500 偏斜', group: 'skew', status: 'replicated', ids: ['S1'], proxy: 'CBOE SKEW' },
  U('skew', 'ESTX50 Skew', '斯托克 50 偏斜', 'paid', '彭博等终端才有报价，没有免费数据'),
  U('skew', 'Nikkei Skew', '日经偏斜', 'paid', '彭博等终端才有报价，没有免费数据'),
  A('skew', 'USDJPY Skew', '美元兑日元偏斜', 'S5', '美元兑日元 21 日跌幅（日元走强）', 'FRED'),
  A('skew', 'EURJPY Skew', '欧元兑日元偏斜', 'S4', '欧元兑日元 21 日跌幅', 'FRED'),
  { bofa: 'AUDJPY Skew', label: '澳元兑日元偏斜', group: 'skew', status: 'replicated', ids: ['S3'], proxy: '澳元兑日元 21 日跌幅' },
  U('skew', 'CDS Index Skew USD', '美元 CDS 指数偏斜', 'paid', '彭博等终端才有报价，没有免费数据'),
  U('skew', 'CDS Index Skew EUR', '欧元 CDS 指数偏斜', 'paid', '彭博等终端才有报价，没有免费数据'),
  // ---- 资金流向（4）
  U('flow', 'Equity Fund Flow EM', '新兴市场股票基金流向', 'paid', 'EPFR 等付费；ICI 周度流向没有新兴市场口径'),
  U('flow', 'HY Bond Flow', '高收益债基金流向', 'paid', 'EPFR 等付费；ICI 周度流向没有高收益口径'),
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
  unavailable: BOFA_ITEMS.filter(i => i.status === 'unavailable').length,
  implied: BOFA_ITEMS.filter(i => i.implied).length,
}
