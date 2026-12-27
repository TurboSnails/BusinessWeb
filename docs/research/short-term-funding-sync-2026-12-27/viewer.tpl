<!doctype html>
<html lang="zh-CN">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>两条腿同时成交有多难？｜高资金费订单审计</title>
<style>
*{box-sizing:border-box}
body{background:#fbfaf6;color:#173444;font:16px/1.65 system-ui,sans-serif;font-variant-numeric:tabular-nums;margin:auto;max-width:850px;padding:clamp(12px,4vw,40px)}
nav,.tools,.reading,.coins,summary,.labels{display:flex;align-items:center;justify-content:space-between;gap:10px}
nav{border-bottom:1px solid #98aea8;font-size:14px;padding-bottom:12px;color:#476460}
a{color:#006d62;text-underline-offset:4px}
h1{font:700 clamp(22px,4.5vw,34px)/1.4 "Songti SC",serif;margin:22px 0 6px}
p{color:#365767;margin:6px 0 16px}
.coins{gap:0}
button,select{background:transparent;border:1px solid #758c92;padding:8px;font:inherit;color:inherit;cursor:pointer;min-width:0}
button{flex:1;padding:8px 14px}
button+button{border-left:0}
button[aria-pressed=true]{color:white;background:#173444}
:focus-visible{outline:3px solid #bd4c1d;outline-offset:2px}
.tools{flex-wrap:wrap;margin:20px 0 16px}
select{flex:auto}
.reading{border-block:1px solid #8caba6;padding:12px 0}
.reading span,.labels,footer{font-size:14px;color:#3a5964}
b{display:block;color:#173444;font-size:clamp(20px,4vw,31px);line-height:1.3}
#desc{margin:12px 0}
.labels,summary{font-size:14px;display:grid;grid-template-columns:112px 1fr 56px 94px;gap:10px;text-align:right}
.labels{padding:9px 0}
.labels span:first-child{text-align:left}
summary{cursor:pointer;padding:6px 0;list-style:none}
summary::-webkit-details-marker{display:none}
summary:hover,details[open]{background:#eef3f0}
summary span:first-child{text-align:left}
summary span:first-child:before{content:"+ ";color:#126e64}
details[open] summary span:first-child:before{content:"− "}
details{border-top:1px solid #d8dfdc}
details p{margin:0;padding:8px 10px 12px;font-size:14px}
.meter{display:flex;height:10px;background:#e1e6e3}
i{background:#157869;display:block}
.lost{background:#be5323}
.warn{color:#96380b}
footer{border-top:1px solid #8caba6;margin:10px 0;padding:14px 0}
@media(max-width:600px){.coins{width:100%}button{padding:7px}.tools{gap:8px}.labels,summary{grid-template-columns:87px 1fr 43px 65px;font-size:12px;gap:4px}.reading span{font-size:12px}.reading{gap:4px}select{font-size:14px}}
</style>
<nav><a href="RESULTS.md">← 回测报告</a> L-322　2023 年起</nav>
<h1>两条腿同时成交有多难？</h1>
<p>固定原有十日订单，比较现货和永续合约能配成多少。切换记录来源，查看每笔模拟成交与剩余数量。</p>
<div class="tools">
<div class="coins" role="group" aria-label="品种"><button>BTC</button><button>ETH</button><button>BCH</button><button>XRP</button></div>
<select id="mode" aria-label="成交假设">
<option value="ideal">原五分钟整单</option>
<option value="bar">五分钟限量</option>
<option value="second">同秒限量</option>
<option value="active" selected>同秒且方向一致</option>
<option value="ticket">同向且每腿至少 100 USDT</option>
</select>
<select id="source" aria-label="记录来源"><option value="0">聚合成交</option><option value="1">逐笔成交</option></select>
</div>
<div aria-live="polite">
<div class="reading"><span>开足笔数<b id="full"></b></span><span>平均开仓率<b id="mean"></b></span><span>扣占款后 USDT<b id="net"></b></span></div>
<p id="desc"></p>
</div>
<div class="labels"><span>开仓日</span><span>开仓比例</span><span>％</span><span>扣占款后</span></div>
<div id="rows"></div>
<footer>展开每一行查看数量和退出耗时。绿色代表已平，橙色代表两小时后仍持有，浅灰为未开仓。若有未平仓订单，该币种不汇总盈亏。每笔持仓按年化 4% 估算占款成本。成交记录只反映历史交易，不能证明实际可成交。</footer>
<script>
const db=__DATA__
const el=id=>document.getElementById(id)
const money=x=>x===null?'未平清':(x>0?'+':'')+x.toFixed(2).replace('-','−')
const pct=x=>(100*x).toFixed(1)
let coin='XRP'
function draw(){
 const mode=el('mode').value
 const data=db[el('source').value][coin],s=data.stats[mode]
 document.querySelectorAll('button').forEach(b=>b.setAttribute('aria-pressed',String(b.textContent===coin)))
 el('full').textContent=s.full+' / '+s.n
 el('mean').textContent=pct(s.meanFill)+'%'
 el('net').textContent=money(s.after)
 const notes={ideal:'两腿均按原五分钟均价全部成交。',bar:'每五分钟最多使用较小腿成交量的 1%。',second:'每秒最多使用较小腿成交量的 1%。',active:'每秒只取同方向主动成交，两腿均限制在该方向成交量的 1% 以内。',ticket:'在同秒同向限量基础上，每次每腿至少成交 100 USDT。'}
 el('desc').textContent=notes[mode]+(s.unclosed?'两小时后剩余 '+Number(s.unclosed.toFixed(4))+' '+coin+' 未平清。':'扣占款前合计 '+money(s.net)+' USDT。')+'未开仓 '+s.skipped+' 笔。'
 el('rows').innerHTML=data.orders.filter(r=>r.mode===mode).map(r=>{
  const part=r.unclosed/r.plan
  const time=r.closeLast===null?'无退出成交':r.unclosed?'两小时内未平清':'最后一批平仓在退出窗口第 '+(r.closeLast/(mode==='ideal'||mode==='bar'?300:1)+1)+(mode==='ideal'||mode==='bar'?' 个五分钟':' 秒')
  return '<details><summary><span>'+r.date+'</span><span class="meter"><i style="width:'+100*(r.ratio-part)+'%"></i><i class="lost" style="width:'+part*100+'%"></i></span><span>'+pct(r.ratio)+'</span><strong class="'+(r.unclosed?'warn':'')+'">'+money(r.after)+'</strong></summary><p>原计划 '+r.plan+' '+coin+'，开仓 '+r.size+'，剩余 '+r.unclosed+'。'+time+'。'+(r.net===null?'':'扣占款前 '+money(r.net)+' USDT。')+'</p></details>'
 }).join('')
}
document.querySelectorAll('button').forEach(b=>b.onclick=()=>{coin=b.textContent;draw()})
el('mode').onchange=el('source').onchange=draw
draw()
</script>
</html>
