// 由 ownerTheses.ts / thesisChecks.ts 重写 README 里「最近实际值」一节，保证文档与页面同一份数。
// 用法：node docs/research/holdings-exit-rules-2026-12-24/build-table.mjs
import { readFileSync, writeFileSync } from 'node:fs'
import { build } from 'esbuild'

const out = await build({ entryPoints: ['src/features/investment-plan/thesisChecks.ts'], bundle: true, write: false, format: 'esm', platform: 'node', loader: { '.json': 'json' } })
const { THESIS_CHECKS, VERDICT_LABEL } = await import('data:text/javascript;base64,' + Buffer.from(out.outputFiles[0].contents).toString('base64'))
const file = 'docs/research/holdings-exit-rules-2026-12-24/README.md'
const [before, after] = readFileSync(file, 'utf8').split(/<!-- table -->[\s\S]*<!-- \/table -->/)
const rows = THESIS_CHECKS.map(c => `| ${c.code} | ${c.item}${c.isNew ? '（新）' : ''} | ${c.latest} | ${VERDICT_LABEL[c.verdict]} | [${c.reported}](${c.source}) |`)
writeFileSync(file, `${before}<!-- table -->\n| 代码 | 条件 | 最近实际值 | 现在 | 披露日与来源 |\n|---|---|---|---|---|\n${rows.join('\n')}\n<!-- /table -->${after}`)
