// 投资分析流程（/invest/playbook）的数据结构。内容来源：docs/research/analysis-system-2026-12-23/RESULTS.md。
export type StageId = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8
export type Tier = 'use' | 'small' | 'watch' | 'info'

export interface Check {
  /** 要判断的问题 */
  q: string
  /** 看什么数据 */
  look: string
  /** 读数对应的做法 */
  rule: string
  /** 判断线从哪来：论文、本站回测、现行规则，还是没检验过的经验值 */
  basis: 'paper' | 'site' | 'rule' | 'habit'
}

export interface Stage {
  id: StageId
  name: string
  question: string
  when: string
  /** 一句话：这一步最该照做的事 */
  key: string
  checks: Check[]
  stop: string[]
  ignore: string[]
  tools: { label: string; to: string }[]
  /** papers.json 的 id */
  papers: string[]
  /** 登记编号 */
  studies: string[]
}

export interface StrategyRow {
  id: string
  title: string
  stage: number
  role: string
  tier: Tier
  action: string
  worksWhen: string
  failsWhen: string
  numbers: string
  confidence: string
  ledgerIds: string[]
}

export interface AvoidGroup {
  id: string
  title: string
  action: string
  numbers: string
  ledgerIds: string[]
}

export interface Paper {
  id: string
  authors: string
  year: number
  title: string
  venue: string
  url: string
  stages: number[]
  finding: string
  caveat: string
  siteRelation: 'agree' | 'conflict' | 'untested'
  checked: 'fulltext' | 'abstract' | 'secondary'
}

export interface Advice {
  title: string
  why: string
  how: string
  strength: '强' | '中' | '弱'
}

export interface Gate {
  id: string
  stage: StageId
  q: string
  /** 答「否」「不知道」时怎么办 */
  no: string
  unknown: string
}
