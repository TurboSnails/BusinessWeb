// 研究结论的成熟度：网站研究只到「数字核对过」，能否据此决策取决于本人估值与决策记录。
import type { Company } from '../../data/companies'
import { scenarioPriceForCalc } from '../../data/scenarioPrice'

export type ResearchStage = 'screen' | 'draft' | 'verified'
export const RESEARCH_STAGE: Record<ResearchStage, { label: string; desc: string }> = {
  screen: { label: '只粗筛过', desc: '程序化补全或只有结论，没有可用的情景价' },
  draft: { label: '初步估算', desc: '有情景价，但未逐家核读最新公告' },
  verified: { label: '数字核对过', desc: '已核读公司原件；估值仍是未认证的草案' },
}

// 只看情景价：公司库精简载荷的 scenarios 只带 price
type Scenario = NonNullable<Company['scenarios']>[number]
type StageInput = Pick<Company, 'auto' | 'reviewed' | 'researchReport'> & { scenarios?: (Pick<Scenario, 'price'> & Partial<Scenario>)[] }

// 暂停情景（change 为暂停标记）的价只是存档，不算可用情景价；精简列表投影已剥离，全量在这里剥离，两条路径结果一致
const hasNumericScenario = (c: Pick<StageInput, 'scenarios'>): boolean =>
  !!c.scenarios?.some(s => {
    const price = scenarioPriceForCalc({ price: s.price, change: s.change })
    return price.status === 'ok' || (price.status === 'text' && /\d/.test(price.text ?? ''))
  })

export function researchStage(c: StageInput): ResearchStage {
  if (c.reviewed || c.researchReport) return 'verified'
  if (!c.auto && hasNumericScenario(c)) return 'draft'
  return 'screen'
}

export type OwnStage = 'none' | 'valued' | 'recorded'
export const OWN_STAGE: Record<OwnStage, string> = { none: '未自行估值', valued: '已自行估值', recorded: '已写决策记录' }
/** 本人层：写了决策记录 > 做过本人 DCF 或估值报告 > 都没有 */
export const ownStage = (hasDecision: boolean, hasOwnValuation: boolean): OwnStage => (hasDecision ? 'recorded' : hasOwnValuation ? 'valued' : 'none')
