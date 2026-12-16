// 人工调仓时单独运行，日常价格更新不应回写建仓成本或历史样本。
import { readFile, writeFile } from 'node:fs/promises'
import { build } from 'esbuild'

const root = new URL('../', import.meta.url)
const { outputFiles } = await build({
  entryPoints: ['src/features/investment-plan/ownerKelly.ts'], bundle: true, write: false, platform: 'node', format: 'esm',
})
const { weeklyStats } = await import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64'))
const start = '2026-12-15'
const cutoff = '2026-12-11'
const specs = [
  ['定制芯片', 'AI趋势·芯片', [['AVGO', '博通', 60], ['MRVL', '迈威尔科技', 40]], { manualTier: 2 }],
  ['加速芯片', 'AI趋势·芯片', [['CBRS', 'Cerebras']], { manualTier: 1 }],
  ['半导体制造', 'AI趋势·芯片', [['TSM', '台积电']]],
  ['AI 医疗应用', 'AI 医疗应用', [['NTRA', 'Natera']]],
  ['金融', '金融', [['AXP', '美国运通']]],
  ['AI 云', 'AI趋势·云', [['GOOG', '谷歌', 55], ['MSFT', '微软', 45]]],
  ['航天', '商业航天', [['RKLB', 'Rocket Lab']]],
  ['白银', '贵金属', [['SLV', '白银', 100, 'silver']]],
]
const groups = []
for (const [label, theme, assets, allocation] of specs) {
  const series = await Promise.all(assets.map(async ([code]) => JSON.parse(await readFile(new URL('public/data/portfolio-prices/' + code + '.json', root), 'utf8'))))
  const members = assets.map(([code, name, portion = 100, kind], i) => {
    const index = series[i].dates.indexOf(start)
    const price = series[i].close?.[index]
    if (!(price > 0)) throw new Error(code + ' 缺少建仓日收盘价')
    return { code, name, portion, kind, price }
  })
  const stats = weeklyStats(series[0], cutoff, series[1] && { series: series[1], weight: members[1].portion / 100 })
  groups.push({ label, theme, ...allocation, members, ...stats })
}
await writeFile(new URL('src/features/investment-plan/ownerAllocation.json', root), JSON.stringify({ start, cutoff, groups }, null, 2) + '\n')
