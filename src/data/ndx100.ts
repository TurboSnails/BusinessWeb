import type { Company } from './companies'

export const NDX_CODES: string[] = [
  'AAPL', 'ABNB', 'ADBE', 'ADI', 'ADP', 'ADSK', 'AEP', 'ALAB', 'AMAT', 'AMD',
  'AMGN', 'AMZN', 'ANT', 'APP', 'ARM', 'ASML', 'AVGO', 'AXON', 'BKNG', 'BKR',
  'CCEP', 'CDNS', 'CEG', 'CMCSA', 'COST', 'CPRT', 'CRWD', 'CSCO', 'CSX', 'CTAS',
  'DASH', 'DDOG', 'EXC', 'FANG', 'FAST', 'FER', 'FTNT', 'GEHC', 'GILD', 'GM',
  'GOOG', 'GOOGL', 'HLT', 'HON', 'HONA', 'IDXX', 'INTC', 'INTU', 'ISRG', 'KDP',
  'KLAC', 'KMB', 'LIN', 'LITE', 'LRCX', 'MAR', 'MDLN', 'MDLZ', 'MELI', 'META',
  'MNST', 'MPWR', 'MRNA', 'MRVL', 'MSFT', 'MSTR', 'MU', 'NBIS', 'NFLX', 'NVDA',
  'NXPI', 'ORLY', 'PANW', 'PAYX', 'PCAR', 'PDD', 'PEP', 'PLTR', 'PYPL', 'QCOM',
  'REGN', 'RKLB', 'ROP', 'ROST', 'SBUX', 'SHOP', 'SNDK', 'SNPS', 'SPCX', 'STX',
  'TER', 'TMUS', 'TRI', 'TSLA', 'TTWO', 'TXN', 'VRTX', 'WDAY', 'WDC', 'WMT',
  'XEL',
]

export const NDX_ASOF = '纳斯达克于 12 月 21 日调整名单。按 12 月 24 日收盘名单，共 101 只证券，对应 100 家公司。'
export const NDX_MEMBERSHIP_CHECK = {
  checkedAt: '2026-12-24', snapshotAsOf: '2026-12-24', source: 'https://www.nasdaq.com/press-release/nasdaq-announces-annual-reconstitution-nasdaq-100-indexr-2026-12-12',
  securityCount: 101, companyCount: 100,
} as const

// 纳指100 新增（不在标普500、也不在「美股非标普」池内）9 家的基础记录；评级、结论、情景等由 details/ndx.ts 覆盖。
// HONA 2026-06-29 分拆上市后进入标普500，研究页已迁到 details/ndxToSp500.ts（us 分组），这里不再重复一条 ndx:HONA。
const NEW: [string, string, string][] = [
  ['ALNY', 'Alnylam', '医疗保健'],
  ['ALAB', 'Astera Labs', '信息技术'],
  ['CCEP', '可口可乐欧洲太平洋', '日常消费'],
  ['CRWV', 'CoreWeave', '信息技术'],
  ['FER', 'Ferrovial', '工业'],
  ['MSTR', 'Strategy（MicroStrategy）', '信息技术'],
  ['NBIS', 'Nebius', '信息技术'],
  ['RKLB', 'Rocket Lab', '工业'],
  ['TRI', '汤森路透', '工业'],
]

/** details/ndx.ts 里这批研究的情景按 2026-10-06 收盘建立；写明定价日，财报后才能识别出研究已过期 */
const NDX_RESEARCH_ASOF = '价格锚定 2026-10-06 收盘。名单采用2026-10-09 Invesco官方QQQ持仓代理，2026-10-13核验：101只权益证券、100家公司，GOOG/GOOGL合并为一家；新增MRNA与Nasdaq 10-09生效公告一致。现金、期货等5项已排除；不是Nasdaq GIW官方成分权重导出。各公司最新行情时间另列，财务与旧情景模型保留各自原期间，行情刷新不等于完成重估。'

export const ndxBase: Company[] = NEW.map(([code, name, sector]) => ({
  code, name, market: 'ndx' as const, sector, batch: '纳指100 新增',
  rating: '观察', headline: '待补充', metrics: [], thesis: [], risk: [], next: [], asOf: NDX_RESEARCH_ASOF,
}))
