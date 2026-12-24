// 由复核数据生成公开报告。用法：node docs/research/priority-refresh-2026-12-24/build-report.mjs
import { readFileSync, writeFileSync } from 'node:fs'
import { priceStudy } from '../../../src/data/coverage202612/model.ts'
import { priorityRows } from '../../../src/data/coverage202612/priority.ts'

const nameOf = { 'us:USB': '合众银行（USB）', 'us:STT': '道富银行（STT）', 'us:CB': '丘博保险（CB）', 'us:RMD': '瑞思迈（RMD）', 'us:GM': '通用汽车（GM）', 'us:NVDA': '英伟达（NVDA）', 'us:ADBE': 'Adobe（ADBE）', 'us:HBAN': '亨廷顿银行（HBAN）', 'us:MTB': '美国制商银行（MTB）' }
const snapshot = JSON.parse(readFileSync('src/data/companyMarketSnapshot.json', 'utf8'))
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const id = key => key.replace(':', '-')
const link = s => `<a href="${esc(s.url)}" target="_blank" rel="noopener noreferrer">${esc(s.title)}</a>`
const list = items => `<ul>${items.map(i => `<li>${i}</li>`).join('')}</ul>`
const dates = [...new Set(priorityRows.map(s => snapshot[s.key].date))]
if (dates.length !== 1) throw new Error(`行情快照日期不一致：${dates.join('、')}`)
const row = s => {
  const price = snapshot[s.key].price, [a, b, c] = priceStudy(s).values
  const room = price > a && price < b ? `往上 ${((b / price - 1) * 100).toFixed(1)}%，往下 ${((1 - a / price) * 100).toFixed(1)}%，${((b - price) / (price - a)).toFixed(2)}:1` : '报价已不在悲观和基准之间'
  return `<tr><td><a href="#${id(s.key)}">${nameOf[s.key]}</a></td><td>${price}</td><td>${a}</td><td>${b}</td><td>${c}</td><td>${room}</td><td>${((b + 2 * a) / 3).toFixed(2)}</td></tr>`
}
const article = s => {
  const v = priceStudy(s).values
  return `<article id="${id(s.key)}"><h2>${nameOf[s.key]}</h2><p class="lead">${esc(s.headline)}</p><p class="muted">${esc(s.period)}</p>
<h3>关键数字</h3>${list(s.metrics.map(([k, t]) => `<strong>${esc(k)}</strong>　${esc(t)}`))}
<h3>好的地方</h3>${list(s.pros.map(esc))}
<h3>不好的地方</h3>${list(s.cons.map(esc))}
<h3>和原来的判断差在哪</h3><p>${esc(s.change)}</p>
<h3>三种情景（2027 年底，未折现）</h3><p>${esc(s.model.unit)}。${esc(s.model.bridge)}</p><p>${esc(s.model.rationale)}</p>
${list(s.model.cases.map((c, i) => `<strong>${['悲观', '基准', '乐观'][i]} ${v[i]} 美元</strong>　${c.driver} × ${c.multiple} 倍。${esc(c.assumption)}看点：${esc(c.trigger)}。`))}
<h3>什么会推翻判断</h3>${list([esc(s.discipline.invalid), ...s.risk.map(esc)])}
<h3>容易看错的地方</h3>${list(s.pitfalls.map(esc))}
<h3>来源</h3>${list(s.sources.map(x => `${link(x)}<br><span class="muted">${x.asOf}，${esc(x.locator)}</span>`))}<p><a href="#top">回到顶部</a></p></article>`
}
writeFileSync('public/research/priority-refresh-2026-12-24/index.html', `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>九家美国公司最新财报复核｜2026 年 12 月 24 日</title>
<style>
*{box-sizing:border-box}body{margin:auto;max-width:992px;color:#152e38;background:#f5f7f6;font:16px/1.75 -apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif;padding:28px 20px 64px;overflow-wrap:anywhere}a{color:#006c60;text-underline-offset:4px}h1,h2,h3{line-height:1.35}h1{font-size:clamp(28px,5vw,40px)}h2{font-size:25px;margin:0 0 8px}h3{font-size:18px;margin:20px 0 6px}.lead{font-size:18px}.muted{color:#536971;font-size:14px}ul{padding-left:1.3em;margin:6px 0}li{margin:6px 0}.scroll{overflow-x:auto}table{border-collapse:collapse;width:100%;min-width:640px;font-size:14px;overflow-wrap:normal}th,td{border-bottom:1px solid #ccd8d6;padding:9px 8px;text-align:left;vertical-align:top}article{margin-top:32px;background:#fff;padding:20px;border-radius:10px}
</style>
<header id="top"><h1>九家美国公司最新财报复核</h1>
<p class="lead">九家里没有一家便宜到值得现在买。前五家原来是「优先关注」，生意大多更好了，但价格不够便宜。后四家（英伟达、Adobe、亨廷顿银行、美国制商银行）股价跌了不少，按旧估价算便宜；用最新财报重算以后，往上和往下的空间差不多，或者往下更大，离「往上至少是往下的两倍」还远。</p>
<p>材料截至 2026 年 12 月 24 日，报价取 ${dates[0]} 供应商最后报价。财务数字来自公司公告和监管文件，关键数字用美国证监会的结构化数据核对过。标明“媒体转述”“推算”的内容，证据强度较低。</p>
<p class="muted">情景价是研究假设，对应 2027 年底，没有折现，也没有分配概率。悲观价仍可能跌破。</p></header>
<h2>价格放在一起看（美元）</h2><div class="scroll"><table><thead><tr><th>公司</th><th>${dates[0]} 报价</th><th>悲观</th><th>基准</th><th>乐观</th><th>往上和往下的空间</th><th>到这个价，往上是往下的两倍</th></tr></thead><tbody>
${priorityRows.map(row).join('\n')}
</tbody></table></div>
${priorityRows.map(article).join('\n')}
<p class="muted">本报告仅供研究参考，不构成个人投资建议。</p></html>
`)
console.log('ok')
