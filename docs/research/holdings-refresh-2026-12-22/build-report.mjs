// 由复核数据生成公开报告与内部报告里的两张表。用法：node docs/research/holdings-refresh-2026-12-22/build-report.mjs
import { readFileSync, writeFileSync } from 'node:fs'
import { holdingStudies } from '../../../src/data/coverage202612/holdings.ts'
import { priceStudy } from '../../../src/data/coverage202612/model.ts'
import { checks, nameOf, ntra, order } from './evidence.mjs'

const studies = new Map(['us', 'ndx', 'adr'].flatMap(m => holdingStudies(m)).map(s => [s.key, s]))
// 重建历史报告时沿用原报价。
const { quotes } = JSON.parse(readFileSync('public/research/data-refresh-2026-12-23/tencent-quotes.json', 'utf8'))
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const id = key => key.replace(':', '-')
const code = key => key.split(':')[1]
const quoteOf = key => quotes['us' + code(key)]
const link = s => `<a href="${esc(s.url)}" target="_blank" rel="noopener noreferrer">${esc(s.title)}</a>`
const list = items => `<ul>${items.map(i => `<li>${i}</li>`).join('')}</ul>`
// 核对每只股票的实际报价日期。
const priceDates = [...new Set([...order, 'us:GOOGL'].map(key => quoteOf(key).marketTime.slice(0, 10)))]
if (priceDates.length !== 1) throw new Error(`行情快照日期不一致：${priceDates.join('、')}`)
const at = priceDates[0]
const cn = day => `${Number(day.slice(5, 7))} 月 ${Number(day.slice(8, 10))} 日`

const summary = order.map(key => {
  const s = studies.get(key)
  return s ? { key, period: s.period, figures: s.check.finding, source: s.sources[0], change: s.change } : { key, ...ntra }
})
const scenarioRow = key => {
  const s = studies.get(key), price = quoteOf(key).price
  if (!s) return `<tr><td>${nameOf[key]}</td><td>${price}</td><td>115</td><td>211</td><td>331</td><td>沿用 12 月初情景，对应 2028 年收入</td></tr>`
  const [a, b, c] = priceStudy(s).values
  const note = price > a && price < b ? `上行 ${((b / price - 1) * 100).toFixed(1)}%，下行 ${((1 - a / price) * 100).toFixed(1)}%，${((b - price) / (price - a)).toFixed(2)}:1` : '报价高于基准价，没有正向价差'
  return `<tr><td><a href="#${id(key)}">${nameOf[key]}</a></td><td>${price}</td><td>${a}</td><td>${b}</td><td>${c}</td><td>${note}</td></tr>`
}
const article = key => {
  const s = studies.get(key)
  if (!s) return `<article id="${id(key)}"><h2>${nameOf[key]}</h2><p class="lead">最新季报没有推翻原情景，只更正两处数字。</p><p class="muted">${esc(ntra.period)}</p><p>${esc(ntra.figures)}</p><p>${esc(ntra.change)}</p>${list(ntra.sources.map(x => `${link(x)}<br><span class="muted">${x.asOf}，${esc(x.locator)}</span>`))}</article>`
  const v = priceStudy(s).values
  return `<article id="${id(key)}"><h2>${nameOf[key]}</h2><p class="lead">${esc(s.headline)}</p><p class="muted">${esc(s.period)}</p>
<h3>关键数字</h3>${list(s.metrics.map(([k, t]) => `<strong>${esc(k)}</strong>　${esc(t)}`))}
<h3>和原研究差在哪</h3><p>${esc(s.change)}</p>
<h3>三种情景（2027 年底，未折现）</h3><p>${esc(s.model.unit)}。${esc(s.model.bridge)}</p><p>${esc(s.model.rationale)}</p>
${list(s.model.cases.map((c, i) => `<strong>${['悲观', '基准', '乐观'][i]} ${v[i]} 美元</strong>　${c.driver} × ${c.multiple} 倍。${esc(c.assumption)}看点：${esc(c.trigger)}。`))}
<h3>什么会推翻判断</h3>${list(s.risk.map(esc))}
<h3>容易看错的地方</h3>${list(s.pitfalls.map(esc))}
<h3>来源</h3>${list(s.sources.map(x => `${link(x)}<br><span class="muted">${x.asOf}，${esc(x.locator)}</span>`))}<p><a href="#top">回到顶部</a></p></article>`
}
const sharedClass = `<article id="us-GOOGL"><h2>${nameOf['us:GOOGL']}</h2><p class="lead">与 GOOG 同一家公司，情景共用，投票权不同。</p><p>GOOGL 每股一票，GOOG 没有投票权，每股经济权益相同。研究正文、三种情景和来源见 <a href="#us-GOOG">Alphabet（GOOG）</a>，价差按 GOOGL 自己的报价算。</p><p>${esc(studies.get('us:GOOGL').change)}</p></article>`
const checkRows = checks.map(c => `<tr><td>${nameOf[c.key]}</td><td>${esc(c.condition)}</td><td>${esc(c.latest)}</td><td><a href="${esc(c.url)}" target="_blank" rel="noopener noreferrer">${c.date}</a></td></tr>`).join('\n')

writeFileSync('public/research/holdings-refresh-2026-12-22/index.html', `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>9 家公司最新财报复核｜2026 年 12 月 22 日</title>
<style>
*{box-sizing:border-box}body{margin:auto;max-width:992px;color:#152e38;background:#f5f7f6;font:16px/1.75 -apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif;padding:28px 20px 64px;overflow-wrap:anywhere}a{color:#006c60;text-underline-offset:4px}h1,h2,h3{line-height:1.35}h1{font-size:clamp(28px,5vw,40px)}h2{font-size:25px;margin:0 0 8px}h3{font-size:18px;margin:20px 0 6px}.lead{font-size:18px}.muted{color:#536971;font-size:14px}ul{padding-left:1.3em;margin:6px 0}li{margin:6px 0}.scroll{overflow-x:auto}table{border-collapse:collapse;width:100%;min-width:640px;font-size:14px;overflow-wrap:normal}th,td{border-bottom:1px solid #ccd8d6;padding:9px 8px;text-align:left;vertical-align:top}article{margin-top:32px;background:#fff;padding:20px;border-radius:10px}
</style>
<header id="top"><h1>9 家公司最新财报复核</h1>
<p class="lead">八家重建情景，其中 Cerebras 是首次建档。Natera 的情景不变，只更正两处数字。GOOGL 与 GOOG 是同一家公司，共用情景。</p>
<p>材料截至 2026 年 12 月 24 日，报价取 ${cn(at)}供应商最后报价。财务数字来自公司公告和监管文件。标明“摘读”“转述”“推算”的内容，证据强度较低。</p>
<p class="muted">情景价是研究假设，对应 2027 年底，没有折现，也没有分配概率。悲观价仍可能跌破。</p></header>
<h2>最新财报</h2><div class="scroll"><table><thead><tr><th>公司</th><th>财报期与披露日</th><th>关键数字</th><th>来源</th></tr></thead><tbody>
${summary.map(r => `<tr><td><a href="#${id(r.key)}">${nameOf[r.key]}</a></td><td>${esc(r.period)}</td><td>${esc(r.figures)}</td><td>${link(r.source)}</td></tr>`).join('\n')}
</tbody></table></div>
<h2>情景与报价（美元）</h2><div class="scroll"><table><thead><tr><th>公司</th><th>${at} 报价</th><th>悲观</th><th>基准</th><th>乐观</th><th>价差</th></tr></thead><tbody>
${order.flatMap(key => key === 'us:GOOG' ? [key, 'us:GOOGL'] : [key]).map(scenarioRow).join('\n')}
</tbody></table></div>
<h2>证伪条件的最新读数</h2><p>这是 12 月 22 日的写法和读数，保留备查。12 月 24 日已把判断不了的条件改成数字，并补上 Rocket Lab 发射业务毛利率（约 35%）和 Marvell 最大直接客户占比（22%），以<a href="../../invest/my-plan#ip-owner-books-title">我的持仓</a>为准。</p><div class="scroll"><table><thead><tr><th>公司</th><th>观察条件</th><th>最新实际值</th><th>披露日与来源</th></tr></thead><tbody>
${checkRows}
</tbody></table></div>
${order.map(key => article(key) + (key === 'us:GOOG' ? sharedClass : '')).join('\n')}
<p class="muted">本报告仅供研究参考，不构成个人投资建议。</p></html>
`)

const cell = s => String(s).replace(/\|/g, '／')
const md = `<!-- 由 build-report.mjs 生成，勿手改 -->
## 公司 → 最新财报日 → 关键数字 → 来源

| 公司 | 财报期与披露日 | 关键数字 | 来源 |
|---|---|---|---|
${summary.map(r => `| ${nameOf[r.key]} | ${cell(r.period)} | ${cell(r.figures)} | [${cell(r.source.title)}](${r.source.url}) |`).join('\n')}

## 与原研究假设的差异

| 公司 | 差异与处理 |
|---|---|
${summary.map(r => `| ${nameOf[r.key]} | ${cell(r.change)} |`).join('\n')}

## 证伪条件的最新实际值

只列事实，不判断去留。

| 公司 | 条件 | 最新实际值 | 披露日与来源 |
|---|---|---|---|
${checks.map(c => `| ${nameOf[c.key]} | ${cell(c.condition)} | ${cell(c.latest)} | [${c.date}](${c.url}) |`).join('\n')}
`
writeFileSync('docs/research/holdings-refresh-2026-12-22/tables.md', md)
console.log(`报告已生成：${order.map(code).join('、')}`)
