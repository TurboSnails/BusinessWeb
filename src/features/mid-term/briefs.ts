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
    sector: '算力与芯片', focus: '云公司多花的钱，有多少流到芯片和机器？',
    watch: spending.replace(/^(.+)、Alphabet 季报与 (\d+ 年)资本开支措辞$/, '看$1和谷歌母公司 $2的计划。建数据中心和买设备准备花多少钱？'),
    risk: rent.replace(/^(\S+) 新兴云租价.*回到 ([\d.]+) 美元以下.*$/, (_, chip: string, price: string) => `看${chipMaker} ${chip} 芯片的每小时租价。低于 ${Number(price)} 美元，就要再看这款芯片还缺不缺。`),
  },
  oncology: { sector: '医药健康', focus: '术后查血看复发的生意，对手多了还能涨吗？', watch: '这类检测做了多少次，每次能收到多少钱', risk: '术后查血复发的检测量涨得慢于 25%' },
  adas: { sector: '智能制造', focus: '便宜车能装上辅助驾驶吗？无人出租车一辆能赚钱吗？', watch: '15 万元以下的车有多少能在市区辅助驾驶', risk: '出了死亡事故，全国或全州停运超过三个月' },
  robotics: { sector: '智能制造', focus: '人形机器人卖多了，零件公司能赚到钱吗？', watch: '机器人卖出多少台、能赚几成，零件公司收到多少钱', risk: delivery.replace(/^(.+)把 .+ 对外交付推迟到 (.+)$/, '看$1何时把人形机器人交给外部客户。若推迟到 $2，就要再看有多少客户会买。') },
  'cn-semis': { sector: '算力与芯片', focus: '多赚的钱是靠内存涨价，还是靠顶替进口？', watch: '内存芯片的大宗订单价涨了吗？芯片工厂开得满吗？卖芯片的钱扣掉生产成本，还能剩几成？', risk: '内存大宗价 2027 年中以前开始跌' },
  'biotech-global': { sector: '医药健康', focus: '把药卖给外国公司，能收到现钱、能获批吗？', watch: '签约先拿多少钱；全球大试验里有多少外国病人', risk: '美国限制中国药企，或限制这类买卖' },
} satisfies Record<MidTermTheme['id'], { sector: string; focus: string; watch: string; risk: string }>

export function matchesCompany(company: ThemeCompany, query: string) {
  return [company.name, company.code].some(value => value.toLowerCase().includes(query.trim().toLowerCase()))
}

export const companyAnchor = (code: string) => 'mt-company-' + code.replace(/[^a-zA-Z0-9\u4e00-\u9fff]+/g, '-')

export { eventDay, eventWindow, plainWhen } from './when'
