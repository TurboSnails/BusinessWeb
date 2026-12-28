// Node 24. Use the same groups, evidence order and comparable returns as the ranking page.
import { readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { catalog, levels, markets, report, selectStrategies } from '../src/features/short-term-theme/strategyCatalog.ts'

const dir = resolve(import.meta.dirname, '../docs/research')
const read = file => readFileSync(join(dir, file), 'utf8')
const link = (id, file) => report(id).dir + '/' + file
const idOf = row => 'L-' + row.sources[0]
const pct = n => (n > 0 ? '+' : '') + n + '%'
const metric = m => 'net' in m ? m.days + ' 日净均 ' + pct(m.net) : m.label + ' ' + m.value

function csv(rows) {
  const quote = value => {
    const s = String(value)
    // Preserve numeric returns but keep text from being interpreted as a spreadsheet formula.
    const safe = typeof value === 'string' && /^\s*[=+@-]/.test(s) ? "'" + s : s
    return '"' + safe.replaceAll('"', '""') + '"'
  }
  return '\uFEFF' + rows.map(row => row.map(quote).join(',')).join('\n') + '\n'
}

function plain(text) {
  return text.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/\*\*|\x60/g, '')
}

export function shortTermArchive() {
  const ledger = new Map()
  for (const line of read('LEDGER.md').split('\n')) {
    const key = /^\| L-(\d+) \|/.exec(line)
    if (key) ledger.set(Number(key[1]), line.split('|').slice(1, -1).map(s => s.trim()))
  }
  const owners = new Map()
  const groups = [['主报告', '市场', '策略组', '回测结论', '代表指标', '可比持有天数', '平均净收益（%）', '同期限排名', '回测发现与局限', '全部研究编号', '主报告路径']]
  const studies = [['研究编号', '登记日', '市场', '策略组', '组别结论', '归档位置', '研究题目', '研究对象', '登记口径', '该项研究结论', '方案路径', '报告路径', '交互图路径', '复核明细路径']]
  const ranked = ['5', '10'].map(days => selectStrategies('', '', days))
  const sections = []
  const counts = []
  for (const [i, market] of markets.entries()) {
    const rows = selectStrategies(market, '', 'evidence')
    const totals = levels.map(level => rows.filter(g => g.level === level).length)
    counts.push('|' + ['[' + market + '](#market-' + i + ')', ...totals, rows.length].join('|') + '|')
    sections.push('<a id="market-' + i + '"></a>', '', '## ' + market + '（' + rows.length + ' 组）', '')
    for (const g of rows) {
      const m = g.metric
      const rank = 'net' in m ? ranked.find(list => list.includes(g)).indexOf(g) + 1 : ''
      groups.push([idOf(g), market, g.title, g.level, metric(m), m.days ?? '', m.net ?? '', rank,
        g.finding, g.sources.map(id => 'L-' + id).join(' / '), link(g.sources[0], 'RESULTS.md')])
      sections.push('### ' + g.title, '', '**' + g.level + '** · ' + metric(m), '', g.finding, '')
      for (const id of g.sources) {
        if (owners.has(id) || !ledger.has(id)) throw Error('重复或缺少登记 L-' + id)
        owners.set(id, g)
        const { title, chart, supplements = [] } = report(id)
        const result = link(id, 'RESULTS.md')
        const fig = chart ? ' · [交互图](' + link(id, chart) + ')' : ''
        const details = supplements.map(item => ' · [' + item.title + '](' + link(id, item.path) + ')').join('')
        sections.push('- [L-' + id + ' ' + title + '](' + result + ') · [方案](' + link(id, 'PLAN.md') + ')' + fig + details)
      }
      sections.push('')
    }
  }
  const ids = [...owners.keys()].sort((a, b) => a - b)
  for (const id of ids) {
    const g = owners.get(id)
    const { title, chart, supplements = [] } = report(id)
    const record = ledger.get(id)
    if (record.length !== 7 || !record[6] || record[6] === '待算') throw Error('登记未完成 L-' + id)
    studies.push([record[0], record[1], g.market, g.title, g.level, id === g.sources[0] ? '主报告' : '相关研究',
      title, ...record.slice(4).map(plain), link(id, 'PLAN.md'), link(id, 'RESULTS.md'), chart ? link(id, chart) : '',
      supplements.map(item => link(id, item.path)).join(' | ')])
  }
  const docs = new Set(ids.map(id => report(id).dir))
  const n = ids.filter(id => report(id).chart).length
  const details = ids.reduce((sum, id) => sum + (report(id).supplements?.length ?? 0), 0)
  const overview = [
    '# 短线策略分类总览', '',
    'L-' + ids[0] + ' 至 L-' + ids.at(-1) + ' · ' + catalog.length + ' 组策略 · ' + ids.length +
    ' 个研究编号 · ' + docs.size + ' 份主文档 · ' + details + ' 份复核明细 · ' + n + ' 张交互图。L-178 与 L-179 共用一份报告。', '',
    '[策略组表](short-term-groups.csv) · [逐项研究明细](short-term-studies.csv) · [研究登记簿](LEDGER.md)', '',
    '先看回测结论，再查相同持有期的收益。每组首篇报告提供展示指标，随后列出变体和复核。观察中仅供跟踪，仍需验证。组别结论不能代替每条规则的检验结果。', '',
    '|' + ['市场', ...levels, '合计'].join('|') + '|', '|---|---:|---:|---:|---:|', ...counts,
    '|' + ['全部', ...levels.map(level => catalog.filter(g => g.level === level).length), catalog.length].join('|') + '|', '',
    '## 观察中的策略', '',
    ...selectStrategies('', '', 'evidence').filter(g => g.level === '观察中').map(g =>
      '- [' + g.title + '](' + link(g.sources[0], 'RESULTS.md') + ') · ' + g.market + ' · ' + metric(g.metric)),
    '', '## 同期限收益排名', '',
    '只比较各组展示规则的扣费后平均收益。不同市场、样本和成本假设仍有差异。金额、年化和相对基准的差额另见各组。', '',
  ]
  for (const rows of ranked) {
    overview.push('### 持有 ' + rows[0].metric.days + ' 日', '', '|名次|平均净收益|策略组|回测结论|', '|---:|---:|---|---|')
    rows.forEach((g, i) => overview.push('|' + [i + 1, pct(g.metric.net),
      '[' + g.title + '](' + link(g.sources[0], 'RESULTS.md') + ')', g.level].join('|') + '|'))
    overview.push('')
  }
  return {
    'short-term-index.md': [...overview, ...sections].join('\n'),
    'short-term-groups.csv': csv(groups),
    'short-term-studies.csv': csv(studies),
  }
}

if (import.meta.main) {
  for (const [name, text] of Object.entries(shortTermArchive())) writeFileSync(join(dir, name), text)
}
