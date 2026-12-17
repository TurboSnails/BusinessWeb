import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

// 只向页面打包摘要。完整事件、原件散列和策略细节保留在研究目录。
const pick = ({cagr,maxDD})=>({cagr,maxDD})
export function summary(r) {
  const period=({from,to,hold,unconditional,models})=>({
    from,to,hold:pick(hold),unconditional,
    models:Object.fromEntries(Object.entries(models).map(([id,m])=>[id,{
      ...pick(m.defense), fixed: m.fixed.cagr, exposure: +(100*m.defense.exposure).toFixed(2),
      hits:m.match.hits,official:m.match.official,extra:m.match.extra,
      n:m.forward[21].n,r21:m.forward[21].mean,r63:m.forward[63].mean,
    }])),
  })
  return {
    early:period(r.early), late:period(r.late), all:period(r.all), after2020:period(r.after2020),
    sensitivity:r.sensitivity.map(row=>({lag:row.lag,...pick(row.defense)})),
    denominatorOnly:pick(r.diagnostic.zero.defense),
  }
}
if (process.argv[1]===fileURLToPath(import.meta.url)){
  const input=JSON.parse(readFileSync(new URL('./results.json',import.meta.url),'utf8'))
  writeFileSync(new URL('../../../src/features/us-market/stressBacktestData.json',import.meta.url),JSON.stringify(summary(input),null,2)+'\n')
}
