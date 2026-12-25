import { midTermTheme, type MidTermTheme, type ThemeCompany } from '../../data/midTermThemes'
import { COMPANIES } from '../ai-token-economics/investView'

const ai = midTermTheme('ai')
const spending = ai.catalysts.find(c => c.what.includes('资本开支措辞'))?.what ?? ''
const rent = ai.indicators.find(i => i.includes('新兴云租价')) ?? ''
const chipMaker = COMPANIES.find(c => c.code === 'NVDA')?.name ?? ''
const delivery = midTermTheme('robotics').invalidation.find(i => i.includes('对外交付推迟')) ?? ''

// 各题材从原研究的跟踪指标和失效条件中各选一个重点，完整口径保留在详情。
export const briefs = {
  ai: {
    sector: '算力与芯片', focus: '云厂商增加的资本开支，有多少流向芯片和设备？',
    watch: spending.replace(/^(.+)、Alphabet 季报与 (\d+ 年)资本开支措辞$/, '看$1和谷歌母公司 $2的计划。建数据中心和买设备准备花多少钱？'),
    risk: rent.replace(/^(\S+) 新兴云租价.*回到 ([\d.]+) 美元以下.*$/, (_, chip: string, price: string) => `看${chipMaker} ${chip} 芯片的每小时租价。低于 ${Number(price)} 美元，就要再看这款芯片还缺不缺。`),
  },
  oncology: { sector: '医药健康', focus: '术后复发监测能否在竞争加剧时保持增长？', watch: 'Signatera 检测量和每次检测实收价格', risk: 'MRD 检测量增速跌破 25%' },
  adas: { sector: '智能制造', focus: '辅助驾驶能否普及到低价车型，Robotaxi 单车能否盈利？', watch: '15 万元以下车型的城市 NOA 渗透率', risk: '致死事故引发全国或全州停运超三个月' },
  robotics: { sector: '智能制造', focus: '人形机器人出货能否转化为零部件公司的利润？', watch: '整机出货与毛利率、零部件人形业务收入', risk: delivery.replace(/^(.+)把 .+ 对外交付推迟到 (.+)$/, '看$1何时把人形机器人交给外部客户。若推迟到 $2，就要再看有多少客户会买。') },
  'cn-semis': { sector: '算力与芯片', focus: '盈利增长靠存储涨价，还是国产替代？', watch: '内存芯片的大宗订单价涨了吗？芯片工厂开得满吗？卖芯片的钱扣掉生产成本，还能剩几成？', risk: 'DRAM 合约价在 2027 年中以前转跌' },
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
