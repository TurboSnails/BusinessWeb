<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>月末反弹，挑行业有用吗？ · L-279</title>
<style>
*{box-sizing:border-box}body{background:#f5f7fa;color:#172b40;max-width:950px;margin:auto;padding:26px 5% 50px;font:16px/1.6 system-ui,sans-serif;font-variant-numeric:tabular-nums}a{color:#155c81}h1{font-size:clamp(23px,4vw,34px);line-height:1.32;margin:14px 0 8px}
p{margin:6px 0 14px}small{display:block;color:#516578;font-size:14px}
section{border:1px solid #dbe4ea;border-radius:12px;padding:20px;background:white;margin:14px 0}select{width:100%;font:inherit;color:inherit;background:white;padding:8px;border:1px solid #9aafc0;border-radius:6px}
.grid{display:grid;grid-template-columns:1fr 1fr;gap:12px}.legend{display:grid;grid-template-columns:repeat(3,1fr);gap:6px;margin:10px 0}
b{display:block;font-size:clamp(17px,3vw,26px)}.pick{color:#006e61}.all{color:#935119}.spy{color:#5447a4}svg{display:block;width:100%;height:245px}input{accent-color:#006e61;width:100%;margin:8px 0}button{color:#164163;border:1px solid #beccd8;background:#f8fbfc;padding:6px 10px;border-radius:6px;cursor:pointer;font:inherit}.controls{display:flex;gap:8px;align-items:center;justify-content:space-between}#stamp{font-weight:650}#basket{overflow-wrap:anywhere}#range{color:#405669;font-size:14px}
@media(max-width:520px){body{padding:18px 4%;font-size:15px}.grid{grid-template-columns:1fr;gap:6px}section{padding:13px}.legend{font-size:14px}.legend b{font-size:16px}svg{height:192px}}
</style>
<main><a href="RESULTS.md">← 完整研究</a><h1>月末反弹，挑行业有用吗？</h1>
<p>每月按同一日期进出，用十万美元分别买入选出的行业、全部九个行业、标普 500 ETF。三组每边均扣 5 基点，空仓无息。</p>
<div class="grid"><label>按什么排强弱<select id="signal"><option value="M">过去 12 个月，跳过最近一个月</option><option value="H" selected>与过去 252 日最高收盘价的距离</option></select></label>
<label>何时买什么<select id="style"><option value="low">卖压窗口之后买最弱两只</option><option value="top">卖压窗口内买最强两只</option><option value="omit">卖压窗口内剔除最弱两只</option></select></label></div>
<section><small>每次卖出后的账户权益 · 美元</small>
<div class="legend"><div class="pick">所选行业<b id="p0"></b></div><div class="all">九行业等权<b id="p1"></b></div><div class="spy">标普 500<b id="p2"></b></div></div>
<svg role="img" aria-label="所选行业、九行业和标普 500 的历次交易后权益" id="chart"></svg>
<input type="range" id="pos" value="297" min="0" max="297" aria-label="查看月份">
<div class="controls"><button id="prev">上一月</button><span id="stamp"></span><button id="next">下一月</button></div>
<p id="range"></p><div id="basket"></div>
<div class="legend"><div class="pick">所选净收益<b id="b0"></b></div><div class="all">九行业净收益<b id="b1"></b></div><div class="spy">标普净收益<b id="b2"></b></div></div>
<small>净收益按每次等额投入估算，账户只买整数份，未到账分红计入权益，不能用于买入。图上只标每月卖出点，持仓中的回撤见报告。</small></section>
<small>2002 年 1 月至 2026 年 10 月。收盘价模拟，早期部分订单相对日量偏大。SPY 同费对照为事后分析。六项策略均未通过观察门槛。</small></main>
<script>
const [dates,picks,series]=__DATA__, el=id=>document.getElementById(id)
const palette=['#006e61','#ac621d','#6151b2']
let keys, X
function draw(){
 const k=el('signal').value+el('style').value, w=k.endsWith('low')?'R':'P'
 keys=[k,w+'market',w+'spy']
 const width=el('chart').clientWidth,h=el('chart').clientHeight
 const max=Math.ceil(Math.max(...keys.flatMap(x=>series[x].map(t=>t[0])))/50000)*50000
 X=i=>47+i/297*(width-56)
 const Y=v=>10+(1-v/max)*(h-35)
 let svg=''
 for(let j=0;j<=4;j++){
 const v=max*j/4
 svg+='<line x1="45" x2="'+width+'" y1="'+Y(v)+'" y2="'+Y(v)+'" stroke="#e1e7ee"/><text text-anchor="end" x="41" y="'+(Y(v)+4)+'" font-size="11" fill="#435770">'+v/10000+'万</text>'
 }
 for(let i of [0,96,192,297])svg+='<text x="'+X(i)+'" text-anchor="'+(i===297?'end':'middle')+'" y="'+(h-3)+'" font-size="12" fill="#435770">'+dates[i][0].slice(0,4)+'</text>'
 for(let j of [2,1,0])svg+='<polyline points="'+series[keys[j]].map(([v],i)=>X(i)+','+Y(v)).join(' ')+'" fill="none" stroke="'+palette[j]+'" stroke-width="'+(j?1.5:2.1)+'" stroke-linejoin="round"/>'
 el('chart').innerHTML=svg+'<line id="marker" y1="4" y2="'+(h-22)+'" stroke="#1c3549" stroke-dasharray="4 3"/>'
 show()
}
function show(){
 const i=+el('pos').value,[month,start,mid,end]=dates[i],k=keys[0]
 el('stamp').textContent=month
 el('range').textContent=k.endsWith('low')?mid+' 至 '+end:start+' 至 '+mid
 el('basket').textContent=picks[k][i].replaceAll(',', ' · ')
 el('prev').disabled=i===0
 el('next').disabled=i===297
 for(const x of ['x1','x2'])el('marker').setAttribute(x,X(i))
 keys.forEach((k,j)=>{const [v,r]=series[k][i];el('p'+j).textContent=Math.round(v).toLocaleString('en-US');el('b'+j).textContent=(r>0?'+':'')+(r/100).toFixed(2)+'%'})
}
el('prev').onclick=()=>{el('pos').stepDown();show()}
el('next').onclick=()=>{el('pos').stepUp();show()}
el('pos').oninput=show
el('signal').onchange=el('style').onchange=window.onresize=draw
draw()
</script></html>
