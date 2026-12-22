// 证伪条件的最新实际值。只列事实，查不到就写查不到。
const sec = path => `https://www.sec.gov/Archives/edgar/data/${path}`

export const order = ['adr:CBRS', 'us:NTRA', 'ndx:RKLB', 'adr:TSM', 'us:AVGO', 'us:MRVL', 'us:AXP', 'us:GOOG', 'us:MSFT']
export const nameOf = {
  'adr:CBRS': 'Cerebras（CBRS）', 'us:NTRA': 'Natera（NTRA）', 'ndx:RKLB': 'Rocket Lab（RKLB）', 'adr:TSM': '台积电（TSM）',
  'us:AVGO': '博通（AVGO）', 'us:MRVL': 'Marvell（MRVL）', 'us:AXP': '美国运通（AXP）', 'us:GOOG': 'Alphabet（GOOG）', 'us:GOOGL': 'Alphabet A 类（GOOGL）', 'us:MSFT': '微软（MSFT）',
}
const ntraRelease = { title: 'Natera 2026Q3 业绩公告（8-K 附件）', url: sec('0001604821/000160482126000032/ntra-20260930xex991.htm'), asOf: '2026-11-05', locator: '收入、毛利率、现金流、指引' }
export const ntra = {
  period: '2026 年第三季度，期末 2026-09-30，2026-11-05 披露，GAAP',
  figures: '收入 7.94 亿美元，同比 +34.1%；GAAP 毛利率 64.7%，净亏 0.599 亿美元；临床 MRD 检测约 31.6 万次，同比约 +56%。',
  source: ntraRelease,
  sources: [ntraRelease,
    { title: 'Natera 2026Q3 演示材料（8-K 附件）', url: sec('0001604821/000160482126000032/ntra-20260930xex992.htm'), asOf: '2026-11-05', locator: '临床 MRD 检测量' },
    { title: 'Natera 2026Q3 季报（10-Q）', url: sec('0001604821/000162828026071145/ntra-20260930.htm'), asOf: '2026-11-05', locator: '债务、股本' }],
  change: '原研究 12 月初已用三季报，情景仍成立，三档价格不变。更正两处：毛利率 64.6% 改为 64.7%；债务约 2.39 亿改为约 0.80 亿美元，每股影响约 1.1 美元。',
}

export const checks = [
  { key: 'adr:CBRS', condition: '营收连续两个季度环比下滑', latest: '2026Q2 环比 −6.9%，Q3 环比 +17.0%。最近没有连续两季下滑。', date: '2026-11-12', url: sec('0002021728/000162828026073366/cbrsannouncesfinancialresu.htm') },
  { key: 'adr:CBRS', condition: '最大客户的收入占比不降', latest: '2026Q3 为 38%，Q2 为 34%，环比上升；2025Q3 为 70%，同比下降。占比来自季报摘读。', date: '2026-11-12', url: sec('0002021728/000162828026073494/cbrs-20260930.htm') },
  { key: 'adr:CBRS', condition: '现金消耗快过融资', latest: 'Q3 单季：经营加资本开支流出约 8.39 亿，融资净流入约 0.16 亿美元，消耗快过融资。前三季：流出约 14.35 亿，融资 78.69 亿美元（含上市），融资多于消耗。', date: '2026-11-12', url: sec('0002021728/000162828026073494/cbrs-20260930.htm') },
  { key: 'us:NTRA', condition: 'Signatera 检测量增速连续两个季度低于 20%', latest: '公司披露的是临床 MRD 检测量（Signatera 加 Latitude）：Q2 约 28.3 万、Q3 约 31.6 万次，同比都约 +56%。Signatera 单独数量没查到。', date: '2026-11-05', url: sec('0001604821/000160482126000032/ntra-20260930xex992.htm') },
  { key: 'us:NTRA', condition: '主要适应症的医保报销被收紧', latest: '没有查到收紧。公司称 Medicare 新增覆盖肝细胞癌连续监测。', date: '2026-11-05', url: ntraRelease.url },
  { key: 'ndx:RKLB', condition: 'Neutron 首飞或复用再推迟一年以上', latest: '公司称首飞不早于 2027 年，没有给具体日期，所以推迟总时长没法确定。复用时间表没查到。', date: '2026-10-14', url: sec('0001819994/000181999426000067/rklb-20261014.htm') },
  { key: 'ndx:RKLB', condition: '发射业务毛利率转负', latest: '查不到。公司只披露合并 GAAP 毛利率，Q3 为 33.6%。', date: '2026-11-09', url: sec('0001819994/000181999426000073/rklb-11092026ex991.htm') },
  { key: 'adr:TSM', condition: '季度毛利率', latest: '2026Q3 为 66.4%，Q2 为 67.7%，2025Q3 为 59.5%。Q4 指引 65%–67%。', date: '2026-10-15', url: sec('0001046179/000104617926000726/a3q26e_withguidancexfinal.htm') },
  { key: 'adr:TSM', condition: '客户订单与扩产进度、新增产能回报', latest: '11 月营收 5,619 亿新台币，同比 +63.5%。Q3 资本开支 138.4 亿美元，前三季 406.4 亿。分客户订单和新增产能单独回报没查到。', date: '2026-12-10', url: sec('0001046179/000104617926000870/tsm-revenue20261210.htm') },
  { key: 'us:AVGO', condition: 'AI 半导体收入连续两个季度同比增速低于 20%', latest: '2026 财年 Q3 同比 +221%（167 亿美元），Q4 同比 +245%（223 亿美元）。', date: '2026-12-09', url: sec('0001730168/000173016826000089/avgo-11012026x8kxex99.htm') },
  { key: 'us:AVGO', condition: '最大的定制芯片客户转向自研或别家', latest: '没有查到相关披露。年报摘读：一家分销客户占全年收入 49%，上年 32%。', date: '2026-12-16', url: sec('0001730168/000173016826000094/avgo-20261101.htm') },
  { key: 'us:MRVL', condition: '项目量产节奏', latest: '管理层在电话会称，新的一线客户定制项目下一财年量产（二手转述）。具体项目和日期没查到。', date: '2026-12-01', url: 'https://investor.marvell.com/news-events/press-releases' },
  { key: 'us:MRVL', condition: '数据中心收入与客户集中度', latest: '数据中心收入 26.504 亿美元，同比 +75%，上季 21.715 亿。单一客户占比没查到；直接客户 48%、分销 52%（季报摘读）。', date: '2026-12-01', url: sec('0001835632/000183563226000034/mrvl-20261031.htm') },
  { key: 'us:AXP', condition: '持卡人消费额同比增速连续两个季度低于 5%', latest: '账单消费额剔除汇率：2026Q2 +9%，Q3 +8%。', date: '2026-10-23', url: 'https://s26.q4cdn.com/747928648/files/doc_earnings/2026/q3/presentation/Q3-2026-Earnings-Presentation.pdf' },
  { key: 'us:AXP', condition: '核销率明显上升', latest: '2026Q3 净核销率 1.8%，上年同期 1.9%。', date: '2026-10-23', url: 'https://s26.q4cdn.com/747928648/files/doc_earnings/2026/q3/presentation/Q3-2026-Earnings-Presentation.pdf' },
  { key: 'us:GOOG', condition: '搜索广告收入连续两个季度同比下滑', latest: '2026Q3 为 633.50 亿美元，同比 +12.0%。', date: '2026-10-28', url: 'https://s206.q4cdn.com/479360582/files/doc_financials/2026/q3/2026q3-alphabet-earnings-release.pdf' },
  { key: 'us:GOOG', condition: '谷歌云营收增速跌破 20%', latest: '2026Q3 为 307.09 亿美元，同比 +103%。', date: '2026-10-28', url: 'https://s206.q4cdn.com/479360582/files/doc_financials/2026/q3/2026q3-alphabet-earnings-release.pdf' },
  { key: 'us:MSFT', condition: 'Azure 增长、资本开支和自由现金流是否同步改善', latest: '没有同步。Azure 同比 +48%；购置固定资产 393.67 亿美元；自由现金流 186.33 亿美元，上年同期 256.63 亿，下降 27%。', date: '2026-10-28', url: 'https://www.microsoft.com/en-us/Investor/earnings/FY-2027-Q1/press-release-webcast' },
]
