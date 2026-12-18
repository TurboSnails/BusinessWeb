import type { MidTermTheme, ThemeCompany } from '../../data/midTermThemes'

// 各题材从原研究的跟踪指标和失效条件中各选一个重点，完整口径保留在详情。
export const briefs = {
  ai: { sector: '算力与芯片', focus: '云厂商增加的资本开支，有多少流向芯片和设备？', watch: '微软和 Alphabet 的 2027 年资本开支指引', risk: 'H100 每小时租价跌破 2 美元' },
  oncology: { sector: '医药健康', focus: '术后复发监测能否在竞争加剧时保持增长？', watch: 'Signatera 检测量和每次检测实收价格', risk: 'MRD 检测量增速跌破 25%' },
  adas: { sector: '智能制造', focus: '辅助驾驶能否普及到低价车型，Robotaxi 单车能否盈利？', watch: '15 万元以下车型的城市 NOA 渗透率', risk: '致死事故引发全国或全州停运超三个月' },
  robotics: { sector: '智能制造', focus: '人形机器人出货能否转化为零部件公司的利润？', watch: '整机出货与毛利率、零部件人形业务收入', risk: 'Optimus 对外交付推迟到 2028 年以后' },
  'cn-semis': { sector: '算力与芯片', focus: '盈利增长靠存储涨价，还是国产替代？', watch: 'DRAM 合约价、晶圆厂产能利用率和毛利率', risk: 'DRAM 合约价在 2027 年中以前转跌' },
  'biotech-global': { sector: '医药健康', focus: '海外授权能否带来现金收入并推动新药获批？', watch: '授权首付款、全球 III 期试验的患者构成', risk: '美国限制中国创新药企业或授权交易' },
} satisfies Record<MidTermTheme['id'], { sector: string; focus: string; watch: string; risk: string }>

export function matchesCompany(company: ThemeCompany, query: string) {
  return [company.name, company.code].some(value => value.toLowerCase().includes(query.trim().toLowerCase()))
}

export const companyAnchor = (code: string) => 'mt-company-' + code.replace(/[^a-zA-Z0-9\u4e00-\u9fff]+/g, '-')

// 仅对精确到日的计划比较日期。月份、估计日期与待公告项均按研究原文展示。
export function eventDay(when: string, asOf: string) {
  if (/^\d{4}-\d{2}-\d{2}$/.test(when)) return when
  if (/^\d{2}-\d{2}$/.test(when)) return asOf.slice(0, 4) + '-' + when
  return null
}
