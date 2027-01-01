import { expect, it } from 'vitest'
import commands from '../../data/haSkills.json'
import { groups } from './catalogData'
import { searchCatalog } from './catalogSearch'
import { suggestions, taskHints } from './taskHints'

// Fixed phrasing for the first visible result in the unfiltered catalog.
const tasks = [
  ['两个方案怎么选', 'design-principles'],
  ['怎么给项目定目标', 'project-goals'],
  ['新功能值得做吗', 'empirical-research'],
  ['帮我把研究提示词写好', 'deepen-task'],
  ['细化这个功能需求', 'kf-deeper'],
  ['前后端一起改', 'fullstack-workflow'],
  ['用多个 AI 一起开发', 'dev-team'],
  ['给子助手选模型', 'subagent-routing'],
  ['帮我理清需求', 'ha-clarify'],
  ['把讨论整理成 PRD', 'ha-spec'],
  ['把需求拆成工单', 'ha-tasks'],
  ['帮我审查代码', 'ha-review'],
  ['复盘这次开发', 'ha-retro'],
  ['查一下这家公司怎么赚钱', 'stock-analysis'],
  ['腾讯值多少钱', 'comprehensive-equity-valuation'],
  ['分析交易风险', 'trading-analysis-team'],
  ['小说人物前后矛盾', 'novel-editor'],
  ['润色短篇小说', 'literary-writing-mentor'],
  ['起个网文书名', 'tomato-novel-coach'],
  ['帮我写视频分镜', 'video-prompt-builder'],
  ['回测策略', 'ha-strategy'],
  ['写一份市场周报', 'ha-weekly'],
  ['这个生意有没有人付费', 'ha-business'],
  ['帮我写 PR 说明', 'ha-pr'],
]

function first(query: string) {
  const { results, rows, firstCommands } = searchCatalog(query)
  const skill = results[0]?.items[0]?.id
  return firstCommands ? rows[0]?.command ?? skill : skill ?? rows[0]?.command
}

it.each(tasks)('按任务搜索「%s」首项应为 %s', (query, result) => {
  expect(first(query)).toBe(result)
})

it('原名、两种助手的命令与旧别名始终优先，复制整句时保留显式选择', () => {
  for (const skill of groups.flatMap(group => group.items)) expect(first(skill.id)).toBe(skill.id)
  for (const row of commands) {
    for (const prefix of ['$', '/']) expect(first(prefix + row.command)).toBe(row.command)
    for (const alias of row.legacy ?? []) expect(first(alias.toUpperCase())).toBe(row.source)
  }
  expect(first(' /HA-REVIEW 帮我拆任务')).toBe('ha-review')
  expect(first('$project-goals 先别执行代码审查')).toBe('project-goals')
  expect(first('/ha 请给公司估值')).toBe('ha-value')
  expect(first('＄ha-goals')).toBe('ha-goals')
  expect(first('grill-me')).toBe('ha-clarify')
  expect(first('写提示词')).toBe('deepen-task')
  expect(first('写视频提示词')).toBe('video-prompt-builder')
})

it('每个示例在当前分类都有结果，词表不存在孤立条目', () => {
  const ids = new Set([...groups.flatMap(group => group.items.map(item => item.id)), ...commands.map(row => row.source)])
  expect(Object.keys(taskHints).filter(key => !ids.has(key))).toEqual([])
  for (const id of ['skills', 'ha-commands', ...groups.map(group => group.id)]) {
    for (const query of suggestions[id]) {
      const { rows, total, results } = searchCatalog(query)
      const count = id === 'skills' ? rows.length + total : id === 'ha-commands' ? rows.length
        : results.find(group => group.id === id)?.items.length ?? 0
      expect(count, query).toBeGreaterThan(0)
    }
  }
})

it.each([
  ['如何衡量这次迭代是否成功', 'project-goals'],
  ['想比较两个方案的取舍', 'design-principles'],
  ['把规格拆成几个小任务', 'ha-tasks'],
  ['帮我写一份需求文档', 'ha-spec'],
  ['帮我给这个 PR 做代码评审', 'ha-review'],
  ['想分析这只股票', 'stock-analysis'],
  ['这笔交易的风险有哪些', 'trading-analysis-team'],
  ['把小说的伏笔找出来', 'novel-editor'],
  ['帮我想一个网文书名', 'tomato-novel-coach'],
  ['能帮我找商机吗', 'ha-business'],
])('改换表达后仍可查找「%s」', (query, result) => expect(first(query)).toBe(result))

it.each(['商机没有这条命令', '做酸菜鱼', '订酒店', '出门带伞吗', '模型飞机', 'ha-unknown', '学英语', '不存在的工具', '123456xyz', '查询天气'])(
  '缺少相关任务时不给无关推荐「%s」', query => expect(first(query)).toBeUndefined(),
)
