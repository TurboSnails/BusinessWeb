// labkit 在登记锁内传入各工作区的原文。复用网站的归类规则，不读取或覆盖网站索引。
import { readFileSync } from 'node:fs'
import { buildRegistry } from './lib/research-registry.mjs'

const sources = JSON.parse(readFileSync(0, 'utf8'))
const rejected = sources.flatMap(({ ledger, studies }) => {
  const { rows } = buildRegistry(ledger, studies, { fileExists: () => false })
  return rows.filter(row => row.verdict === '不通过')
    .map(({ id, date, title, market, method, structured, verdict }) =>
      ({ id, date, title, market, method, structured, verdict }))
})
process.stdout.write(JSON.stringify(rejected))
