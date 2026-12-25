// 2026-12-05 那次研究里的八家公司：评级、理由和旧情景价原样留档，只给「AI 主题」题材页的原研究栏用。
// 现在的看法在 investView.ts；当时的完整版本在 docs/research/ai-chain-refresh-2026-12-26/view-2026-12-05.ts.txt。
export interface ArchivedCompany {
  code: string
  name: string
  market: 'us' | 'adr' | 'ndx'
  rating: string
  note?: string
  reason: string
  base?: number
  bear?: number
  valuation: string
}

export const ARCHIVED_COMPANIES: ArchivedCompany[] = [
  { code: 'AVGO', name: '博通', market: 'us', rating: '持有', reason: '定制 ASIC 与网络直接受益云建设，旧页最新季营收 +85.5%；但赔率不到买入门槛', base: 400, bear: 228, valuation: '旧模型锚点 9-29' },
  { code: 'TSM', name: '台积电', market: 'adr', rating: '观察', note: '优先重估', reason: '先进制程与封装是资本开支的必经环节；12-04 称晶圆已无余量、扩产卡在设备交货，客户当场要产能；距 52 周高点 −26%', base: 514.48, bear: 286.13, valuation: '估值初稿（12-04，未认证）' },
  { code: 'ASML', name: 'ASML', market: 'adr', rating: '观察', note: '优先重估', reason: '先进算力扩产受益；12-04 台积电 CEO 当众点名 ASML 等设备商交货不够、限制了它的扩产（中央社、CNBC 报道已核）', base: 1883.39, bear: 1067.14, valuation: '估值初稿（12-04，未认证，只有一种方法）' },
  { code: 'LRCX', name: '泛林', market: 'us', rating: '观察', note: '优先重估', reason: '旧页营收 +30%、净利 +32%，存储扩产利好刻蚀；12-04 也被台积电点名交货跟不上；距 52 周高点 −55%', base: 304, bear: 156, valuation: '旧模型锚点 9-29，用的是周期高位盈利' },
  { code: 'INTC', name: '英特尔', market: 'us', rating: '回避', reason: 'Foundry 旧季营业亏损约 20.89 亿美元，代工反转未证实', base: 99, bear: 58, valuation: '旧模型锚点 9-29' },
  { code: 'CRWV', name: 'CoreWeave', market: 'ndx', rating: '回避', reason: '收入 +168%、积压 1325 亿美元，但旧季净利息 6.4 亿美元高于调整后营业利润 1.28 亿；有「债券按垃圾债交易」的报道（标题）', base: 96.67, bear: 19.35, valuation: '旧模型锚点 10-06（情景价按当时的 +5.4% / −78.9% 换算）' },
  { code: 'MSFT', name: '微软', market: 'us', rating: '持有', note: '接近买入门槛', reason: 'Azure +48%、商业 RPO 6770 亿美元、Foundry 收入翻三倍，且称 Token 定价高于预期', base: 580, bear: 385, valuation: '旧模型锚点 9-29' },
  { code: 'GOOGL', name: 'Alphabet', market: 'us', rating: '持有', reason: 'Google Cloud +103%、营业利润率约 36%，API 每分钟 Token 环比 +45%，自有 TPU：模块里证据最强的平台', valuation: '无站内模型；TTM PE 14.9 低于远期 18.7，含投资收益，需拆' },
]
