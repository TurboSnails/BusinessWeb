<!doctype html>
<html lang="zh-CN">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>币本位资金费 · 十日对冲账本｜L-333</title>
<style>
*{box-sizing:border-box}
:root{--fg:#173633;--sub:#506c68;--line:#cddcd6;--green:#006859;--red:#ac4529}
body{margin:0;background:#f5f7f2;color:var(--fg);font:15px/1.65 "PingFang SC","Microsoft YaHei",sans-serif;font-variant-numeric:tabular-nums}
main{max-width:865px;margin:auto;padding:26px clamp(14px,4vw,36px)}
header,section,footer,.opts{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px}
header{border-bottom:1px solid var(--line);padding-bottom:13px;font-size:14px}
a{color:var(--green);text-underline-offset:4px}
h1{margin:22px 0 5px;font-size:clamp(24px,5vw,34px);line-height:1.3}
p{margin:5px 0 15px;color:var(--sub)}
.opts{justify-content:flex-start;margin:18px 0}
label,select,input{cursor:pointer}
select{border:1px solid #8ea9a2;border-radius:7px;background:white;color:var(--fg);padding:8px;font:inherit;max-width:100%}
input{width:17px;height:17px;vertical-align:middle;accent-color:var(--green)}
article{border:1px solid var(--line);background:white;border-radius:12px;padding:clamp(12px,3vw,24px)}
section{align-items:end;color:var(--sub);font-size:14px}
strong,b{display:block;font:600 17px/1.5 ui-monospace,monospace;color:var(--fg)}
strong{font-size:clamp(25px,5vw,36px)}
svg{width:100%;display:block;margin:14px 0}
footer{border-top:1px solid var(--line);padding-top:14px}
footer span{font-size:14px;color:var(--sub)}
#item{font:600 14px/1.6 ui-monospace,monospace}
#cursor{width:100%;margin:10px 0}
aside{border-left:3px solid var(--green);padding:1px 12px;margin:18px 0}
small{display:block;color:var(--sub);font-size:13px}
</style>
<main>
<header><a href="RESULTS.md">← 回测报告</a><span>L-333　/　历史模拟</span></header>
<h1>币本位资金费 · 十日对冲账本</h1>
<p>买现货作抵押，卖出币本位永续合约。切换成交方式，看看资金成本会吃掉多少收益。</p>
<div class="opts">
<select aria-label="币种" id="coin"><option>BTC</option><option>ETH</option></select>
<select aria-label="成交假设" id="mode">
<option value="normal">分步成交</option>
<option value="cap">同方向限量 1%</option>
<option value="double">双倍成本</option>
<option value="delay">延后一小时</option>
<option value="wider">拉长间隔</option>
<option value="simultaneous">同时成交</option>
</select>
<label><input type="checkbox" id="late"> 2023 年起</label>
<label><input type="checkbox" id="charge"> 扣年化 4% 占款</label>
</div>
<article>
<section aria-live="polite">
<div>累计已平仓盈亏 · USDT<strong id="total"></strong></div>
<div>盈利 / 总笔数<b id="count"></b></div>
<div>最后入场<b id="last"></b></div>
</section>
<svg role="img" aria-label="已平仓盈亏按日历累计，横向平线表示无新增盈亏"></svg>
<footer><span>逐笔查看 · 入场至平仓</span><span id="item"></span></footer>
<input type="range" min="0" step="1" aria-label="交易序号" id="cursor">
</article>
<aside id="note"></aside>
<small>初始 10,000 USDT。主段截至 2026-06-29，日历横轴保留空仓期。附段 7 至 11 月没有触发。图中不含持仓中的浮动损益。</small>
<small>按入场日期筛选，保留原仓位。占款按每笔入场账户的全部净值计十天，不改变后续仓位。同方向限量沿用原分步交易数量，以五分钟成交量估算。</small>
</main>
<script>
const data=__ROWS__
const byId=id=>document.getElementById(id)
const coin=byId('coin'),mode=byId('mode'),late=byId('late'),charge=byId('charge'),slider=byId('cursor'),chart=document.querySelector('svg')
const sign=n=>(n<0?'−':'+')+Math.abs(n).toFixed(2)
const color=n=>n<0?'var(--red)':'var(--green)'
function draw(){
 const i=charge.checked?3:2
 const start=late.checked?'2023-01-01':'2020-09-01'
 const rows=data[coin.value][mode.value].filter(r=>r[0]>=start)
 const sum=[0]
 for(const row of rows)sum.push(sum.at(-1)+row[i])
 const net=sum.at(-1)
 byId('total').textContent=sign(net)
 byId('total').style.color=color(net)
 byId('count').textContent=rows.filter(r=>r[i]>0).length+' / '+rows.length
 byId('last').textContent=rows.at(-1)[0]
 const recent=rows.filter(r=>r[0]>='2023').reduce((s,r)=>s+r[3],0)
 byId('note').textContent='按当前成交假设，2023 年起扣占款后合计 '+sign(recent)+' USDT。2025 年仅一次入场，2026 年无入场。'
 slider.max=rows.length-1
 slider.value=slider.max
 const W=chart.clientWidth,H=W<450?204:235
 const min=Math.min(...sum),max=Math.max(...sum)
 const x=d=>48+(W-56)*(Date.parse(d)-Date.parse(start))/(Date.parse('2026-06-29')-Date.parse(start))
 const y=n=>15+(max-n)*(H-46)/(max-min)
 chart.setAttribute('viewBox','0 0 '+W+' '+H)
 let s=''
 for(const n of [min,max,0].filter((v,j,a)=>a.indexOf(v)===j)){
  s+='<path d="M48 '+y(n)+'H'+(W-8)+'" stroke="'+(n===0?'#8aa29e':'#dce5e1')+'"/>'
  if(n===0||Math.abs(y(0)-y(n))>16)s+='<text x="40" y="'+(y(n)+4)+'" text-anchor="end">'+Math.round(n)+'</text>'
 }
 for(let year=late.checked?2023:2021;year<=2026;year++){
  const a=x(year+'-01-01')
  s+='<path d="M'+a+' 15V'+(H-31)+'" stroke="#dce5e1" stroke-dasharray="2 4"/><text x="'+a+'" y="'+(H-7)+'" text-anchor="middle">'+(W<390?String(year).slice(2):year)+'</text>'
 }
 let path='M48 '+y(0)
 rows.forEach((r,j)=>{path+='H'+x(r[1])+'V'+y(sum[j+1])})
 chart.innerHTML='<g font-size="12" fill="#506c68">'+s+'</g><path d="'+path+'H'+(W-8)+'" fill="none" stroke="'+color(net)+'" stroke-width="2.3"/><circle id="pick" r="5" stroke="white" stroke-width="2"/>'
 slider.oninput=()=>{
  const j=Number(slider.value),r=rows[j],p=byId('pick')
  p.setAttribute('cx',x(r[1]))
  p.setAttribute('cy',y(sum[j+1]))
  p.setAttribute('fill',color(r[i]))
  byId('item').textContent=(j+1)+' · '+r[0]+' → '+r[1]+'　'+sign(r[i])+' USDT'
  slider.setAttribute('aria-valuetext',byId('item').textContent)
 }
 slider.oninput()
}
for(const el of [coin,mode,late,charge])el.onchange=draw
new ResizeObserver(draw).observe(chart)
draw()
</script>
</html>
