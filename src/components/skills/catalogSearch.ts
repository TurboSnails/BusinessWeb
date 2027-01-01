import commands from '../../data/haSkills.json'
import { groups, type Command } from './catalogData'
import { taskHints } from './taskHints'

const normalize = (s: string) => s.normalize('NFKC').toLowerCase().trim()
const bySource = new Map(commands.map(row => [row.source, row]))
const hints = Object.entries(taskHints).map(([source, phrases]) => ({
  source, phrases: phrases.split(' ').map(phrase => phrase.split('+')),
}))
const commandText = (row: Command) =>
  [row.command, row.name, row.group, row.source, ...(row.legacy ?? []), row.intent, row.example].join(' ')

export function searchCatalog(query: string) {
  const raw = normalize(query)
  const input = raw.replace(/^[$/]/, '').trim()
  const router = input === 'ha'
  const terms = input.split(/\s+/)
  const invocation = /^[$/]/.test(raw) ? terms[0] : input
  const compact = input.replace(/\s+/g, '')
  const intent = new Map<string, number>()
  if (input) {
    for (const { source, phrases } of hints) {
      const matches = phrases.filter(parts => parts.every(part => compact.includes(part)))
      if (matches.length) intent.set(source, 50 + Math.max(...matches.map(parts => parts.join('').length)))
    }
  }

  // Exact invocations take precedence over task phrases, then literal text in the descriptions.
  function rank(source: string, name: string, text: string, command?: Command) {
    if (!input) return 0
    if (command && command.command === terms[0]) return 100
    if (source === invocation || command?.legacy?.includes(invocation)) return 95
    if (normalize(name) === input) return 90
    const match = intent.get(source)
    if (match) return match
    if (normalize(name).includes(input) || source.includes(input)) return 30
    const body = normalize(text)
    return terms.every(term => body.includes(term)) ? 10 : 0
  }

  const rankedRows = commands.map(row => ({
    row, score: rank(row.source, row.name, commandText(row), row),
  })).filter(item => !input || item.score > 0).sort((a, b) => b.score - a.score)

  // The sidebar keeps its original order even as the result sections move.
  const sections = groups.map(group => {
    const ranked = router ? [] : group.items.map(skill => {
      const row = bySource.get(skill.id)
      const text = [group.title, skill.name, skill.id, skill.summary, skill.example, skill.keywords,
        row && commandText(row)].join(' ')
      return { skill, score: rank(skill.id, skill.name, text, row) }
    }).filter(item => !input || item.score > 0).sort((a, b) => b.score - a.score)
    return { ...group, items: ranked.map(item => item.skill), score: ranked[0]?.score ?? 0 }
  })
  const results = sections.filter(group => group.items.length).sort((a, b) => b.score - a.score)
  const rows = rankedRows.map(item => item.row)
  const firstCommands = /^ha(?:-|\s|$)/.test(input) || (rankedRows[0]?.score ?? 0) > (results[0]?.score ?? 0)
  return { sections, results, rows, firstCommands, router, searching: !!input,
    total: results.reduce((sum, group) => sum + group.items.length, 0) }
}
