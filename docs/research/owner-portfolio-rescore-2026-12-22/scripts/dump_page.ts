// 用页面自己的代码算危机回放，输出给 verify_page.py 核对。在仓库根目录运行：
// npx esbuild docs/research/owner-portfolio-rescore-2026-12-22/scripts/dump_page.ts --bundle --platform=node --format=esm --outfile=/tmp/dump_page.mjs && node /tmp/dump_page.mjs
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { selectStress } from '../../../../src/features/investment-plan/exposure'
import { ownerPlanDocument } from '../../../../src/features/investment-plan/ownerPortfolio'
import { isCashRow } from '../../../../src/features/investment-plan/tracking'
import { priceSymbolOf } from '../../../../src/features/investment-plan/volatility'

const price = (s: string) => {
  const f = `public/data/portfolio-prices/${s}.json`
  return existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : null
}
const s = selectStress(ownerPlanDocument(), r => (isCashRow(r) ? 'cash' : price(priceSymbolOf(r)!)), price('SPY'))!
const out = {
  pricesAsOf: price('SPY').asOf,
  betas: s.betas,
  scenarios: s.results.map((r, i) => ({ id: r.scenario.id, mdd: r.maxDrawdown, ret: r.portfolioReturn, base: s.baseline[i].maxDrawdown, proxied: r.proxied.map(p => p[0]), noData: r.noData })),
}
writeFileSync('docs/research/owner-portfolio-rescore-2026-12-22/outputs/page.json', JSON.stringify(out, null, 1) + '\n')
