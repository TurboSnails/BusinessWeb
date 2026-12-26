// 从公司复核（src/data/coverage202612/holdings.ts）取 AI 产业链各公司的一句话结论，写进 AI 页用的 investCompanies.ts。
// 公司页重算以后跑一次：node scripts/build-ai-company-lines.mjs。忘了跑，investView.test.ts 会报错。
// 只抄文字：整份复核数据很大，AI 页不直接引用。
import { writeFileSync } from 'node:fs'
import { createServer } from 'vite'

const OUT = 'src/features/ai-token-economics/investCompanies.ts'
/** 层 → [代码, 页面上的名字, 公司库市场] */
const LIST = {
  chip: [['NVDA', '英伟达', 'us'], ['AMD', 'AMD', 'us'], ['AVGO', '博通', 'us'], ['MRVL', 'Marvell', 'us'], ['ARM', 'Arm', 'adr'], ['QCOM', '高通', 'us'], ['CBRS', 'Cerebras', 'adr']],
  fab: [['TSM', '台积电', 'adr'], ['ASML', '阿斯麦', 'adr'], ['LRCX', '泛林', 'us'], ['KLAC', '科磊', 'us'], ['CDNS', '铿腾电子', 'us'], ['SNPS', '新思科技', 'us'], ['INTC', '英特尔', 'us']],
  memory: [['MU', '美光', 'us']],
  network: [['ANET', 'Arista', 'us'], ['DELL', '戴尔', 'us'], ['SMCI', '超微电脑', 'us']],
  neocloud: [['CRWV', 'CoreWeave', 'ndx'], ['NBIS', 'Nebius', 'ndx']],
  cloud: [['MSFT', '微软', 'us'], ['GOOGL', '谷歌母公司', 'us'], ['AMZN', '亚马逊', 'us'], ['META', 'Meta', 'us'], ['ORCL', '甲骨文', 'us']],
  model: [['ANT', 'Anthropic', 'adr']],
  data: [['SNOW', 'Snowflake', 'adr'], ['MDB', 'MongoDB', 'adr'], ['DDOG', 'Datadog', 'us']],
  app: [['PLTR', 'Palantir', 'us'], ['NOW', 'ServiceNow', 'us'], ['CRM', 'Salesforce', 'us'], ['ADBE', 'Adobe', 'us'], ['APP', 'AppLovin', 'us'], ['PANW', '派拓网络', 'us'], ['CRWD', 'CrowdStrike', 'us']],
}

const server = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true } })
const { reviewedStudies } = await server.ssrLoadModule('/src/data/coverage202612/holdings.ts')
const missing = []
const rows = Object.entries(LIST).flatMap(([layer, list]) => list.flatMap(([code, name, market]) => {
  const study = reviewedStudies(market).find(r => r.key === `${market}:${code}`)
  if (!study?.check?.down) { missing.push(`${market}:${code}`); return [] }
  return [{ code, name, layer, market, lead: study.headline, down: study.check.down }]
}))
await server.close()
const q = s => `'${s.replaceAll('\\', '\\\\').replaceAll("'", "\\'")}'`
writeFileSync(OUT, `// 由 scripts/build-ai-company-lines.mjs 生成，不要手改。文字和公司页的结论同一句。
import type { CompanyView } from './investView'

export const COMPANY_LINES: CompanyView[] = [
${rows.map(r => `  { ${Object.entries(r).map(([k, v]) => `${k}: ${q(v)}`).join(', ')} },`).join('\n')}
]
`)
console.log(`${rows.length} 家写进 ${OUT}${missing.length ? `；还没有复核的：${missing.join('、')}` : ''}`)
