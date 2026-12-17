import type { Company } from './companies'

// 只补名单导入时的定性占位。估值、评级和程序化标记仍由原有研究流程管理。
type InitialThesis = Pick<Company, 'thesis' | 'next'> & Partial<Pick<Company, 'headline' | 'risk'>> & {
  thesisSource: NonNullable<Company['thesisSource']>
}

const notes: Record<string, InitialThesis> = {
  'us:HONA': {
    thesis: [
      '航电、发动机与控制系统随飞机交付。飞机服役后，飞行和维修又带来备件与服务需求，装机量的影响能延续多年。',
      '2026 年第三季度，机械零件供应限制了商用售后交付。若订单持续增长而交付跟不上，库存占用的现金可能增加，利润改善也会推迟。',
    ],
    next: ['对照商用售后收入、积压订单与自由现金流，检查零部件供应改善后能否更快交付和回款。'],
    thesisSource: {
      title: 'Honeywell Aerospace 2026年第三季度业绩新闻稿（更新2026展望）',
      url: 'https://investor.honeywellaerospace.com/news-releases/news-release-details/honeywell-aerospace-reports-third-quarter-results-updates-2026',
    },
  },
}

export function applyInitialThesis(company: Company): Company {
  const note = notes[`${company.market}:${company.code}`]
  if (!note || company.thesis.length !== 1 || company.thesis[0] !== '程序化初筛占位，尚未形成投资论点') return company

  // 有些档案已补入情景或风险，原文和新核查项均应保留。
  const next = company.next.filter(line =>
    line !== '等待行情刷新补齐价格与供应商摘要' && line !== '若纳入深度研究，再核读公告并建情景')
  return {
    ...company,
    headline: note.headline && company.headline.startsWith('程序化初筛：') ? note.headline : company.headline,
    thesis: note.thesis,
    thesisSource: note.thesisSource,
    risk: note.risk && company.risk.length === 1 && company.risk[0].startsWith('尚未手工研究') ? note.risk : company.risk,
    next: [...next, ...note.next],
  }
}
