<!doctype html>
<html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>十日对冲的盘中回撤 · L-335</title>
<style>
*{box-sizing:border-box}
:root{--ink:#142f38;--sub:#4f6870;--edge:#cbdbda;--sea:#00685c;--clay:#ae4824}
body{background:#f4f7f6;color:var(--ink);font:15px/1.65 system-ui,sans-serif;font-variant-numeric:tabular-nums;margin:0}
main{max-width:930px;padding:24px clamp(14px,4vw,42px);margin:auto}
header,nav,.line{display:flex;align-items:center;gap:10px;flex-wrap:wrap;justify-content:space-between}
header{color:var(--sub);border-bottom:1px solid var(--edge);padding-bottom:12px;font-size:14px}
a{color:var(--sea);text-underline-offset:4px}
h1{font-size:clamp(22px,5vw,34px);margin:20px 0 4px;line-height:1.4}
p{margin:5px 0 14px;color:var(--sub)}
nav{justify-content:flex-start;margin:20px 0 14px}
select{border:1px solid #89a9ac;border-radius:6px;padding:8px;background:white;color:var(--ink);font:inherit}
label,select,input{cursor:pointer}
input{width:16px;height:16px;vertical-align:middle;accent-color:var(--sea)}
section{background:white;border:1px solid var(--edge);border-radius:9px;padding:clamp(12px,3vw,24px)}
#value{font-size:clamp(27px,5vw,36px);color:var(--clay);line-height:1.3}
#caption{font-size:14px;margin:8px 0 18px}
.row{display:grid;grid-template-columns:6.25em 1fr 5em;align-items:center;gap:10px;line-height:2.25;font-size:14px}
.row b{text-align:right}
.track{background:#edf3f2;border-radius:2px}
.track i{height:11px;display:block;border-radius:2px;background:#60838a}
.row:nth-child(3) i{background:var(--clay)}
small{display:block;color:var(--sub);font-size:13px}
h2{font-size:19px;margin:25px 0 6px}
#charts{display:grid;grid-template-columns:1fr 1fr;gap:12px}
figure{background:white;margin:0;border-top:3px solid var(--sea);padding:14px;min-width:0}
figure:last-child{border-color:var(--clay)}
svg{display:block;width:100%;margin:12px 0 4px}
aside{border-left:3px solid #bb6738;padding:2px 12px;margin:20px 0}
@media(max-width:660px){#charts{grid-template-columns:1fr}.row{font-size:13px;gap:6px}}
</style>
<main>
<header><a href="RESULTS.md">← 回测报告</a><span>L-335　/　风险复核</span></header>
<h1>只看平仓，漏掉多少回撤？</h1>
<p>同一批币本位十日对冲订单，用不同频率记录账户净值。回撤从之前的高点算起，可能跨越多笔订单。</p>
<nav>
<select id="coin" aria-label="币种"><option>ETH</option><option>BTC</option></select>
<select id="mode" aria-label="成交方式"><option value="base">正常分步成交</option><option value="cap">同方向限量 1%</option></select>
<label><input id="late" type="checkbox"> 2023 年起</label>
</nav>
<section aria-live="polite">
<div class="line"><b>分钟标记最大回撤</b><strong id="value"></strong></div>
<p id="caption"></p>
<div id="bars"></div>
<small>同一刻度，满格为 6%。末价退出估算已扣剩余交易成本，要求所需市场在该分钟有成交。末价不能保证实际成交。</small>
</section>
<h2>最大回撤的两个时点</h2>
<p>两图纵轴相同，各展示前后 30 分钟。圆点标出该分钟末净值。时间按 UTC 标注，金额单位为 USDT。</p>
<div id="charts"></div>
<aside id="note"></aside>
<small id="coverage"></small>
<small>历史模拟按两币各 10,000 USDT 起算。限量组保留原下单规模。近段按之前累计净值继续，重置回撤峰值。开仓和平仓期间的成交在各五分钟末记账。</small>
</main>
<script>
const data=__DATA__
const $=id=>document.getElementById(id)
const pct=n=>(100*n).toFixed(3)+'%'
const number=n=>n.toLocaleString('zh-CN',{minimumFractionDigits:2,maximumFractionDigits:2})
function draw(){
 const c=$('coin').value,mode=$('mode').value,late=$('late').checked
 const z=data[c+mode+(late?'late':'all')],r=z.stats
 $('value').textContent=pct(r.mark)
 $('caption').textContent=z.n+' 笔交易。按分钟标记的最大回撤约为只看平仓的 '+(r.mark/r.settled).toFixed(1)+' 倍。单笔相对入场净值最深下跌 '+pct(z.worst)+'。'
 $('bars').innerHTML=[['settled','只看平仓'],['hour','小时末及平仓'],['mark','分钟标记'],['active','有成交时标记'],['sale','按末价退出']].map(([key,label])=>'<div class="row"><span>'+label+'</span><span class="track"><i style="width:'+(-r[key]*100/0.06)+'%"></i></span><b>'+pct(r[key])+'</b></div>').join('')
 const values=[...z.peak.path,...z.trough.path].filter(x=>x!==null)
 const lo=Math.min(...values),hi=Math.max(...values)
 const y=n=>16+(hi-n)*100/(hi-lo)
 $('charts').innerHTML=[z.peak,z.trough].map((p,j)=>{
  const label=j?'谷底':'前高',color=j?'#ae4824':'#00685c'
  let d=''
  p.path.forEach((n,i)=>{if(n!==null)d+=(i&&p.path[i-1]!==null?'L':'M')+(58+i*4)+' '+y(n)})
  return '<figure><div class="line"><b>'+label+'　'+number(p.value)+'</b><small>'+p.time+'</small></div>'+
   '<svg viewBox="0 0 310 142" role="img" aria-label="'+label+'前后净值"><g font-size="10.5" fill="#4f6870">'+
   [lo,hi].map(n=>'<path d="M58 '+y(n)+'H298" stroke="#dce6e6"/><text x="56" text-anchor="end" y="'+(y(n)+4)+'">'+number(n)+'</text>').join('')+
   '<path d="M178 12V120" stroke="#7c9798" stroke-dasharray="3 3"/><text x="58" y="137">−30 分</text><text x="178" y="137" text-anchor="middle">'+p.time.slice(-5)+'</text><text x="298" text-anchor="end" y="137">+30 分</text></g>'+
   '<path fill="none" stroke="'+color+'" stroke-width="2" d="'+d+'"/><circle cx="178" cy="'+y(p.value)+'" fill="'+color+'" stroke="white" stroke-width="2" r="5"/></svg>'+
   '<small>现货 '+number(p.spot)+'　合约标记 '+number(p.price)+'</small></figure>'
 }).join('')
 $('note').textContent='从高点到谷底减少 '+number(z.peak.value-z.trough.value)+' USDT。'+(z.recovered?'首次恢复到该高点的时间为 '+z.recovered+'。':'截至最后一笔，净值未再达到这个盘中高点。')+'回撤包含浮盈回落，不能当作单笔本金损失。'
 $('coverage').textContent='有 '+z.missing+' 个持仓分钟无法完整估值。两腿尚未配齐或正在退出合计 '+z.unhedged+' 分钟。'
}
for(const el of document.querySelectorAll('select,input'))el.onchange=draw
draw()
</script>
</html>
