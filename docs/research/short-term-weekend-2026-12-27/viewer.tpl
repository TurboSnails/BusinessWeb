<!doctype html>
<html lang="zh-CN"><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>周末持仓的账户差额 · L-296</title>
<style>
*{box-sizing:border-box}
body{margin:0;background:#fff;color:#143955;font:16px/1.58 system-ui,"PingFang SC","Microsoft YaHei",sans-serif;font-variant-numeric:tabular-nums}
main{width:min(880px,92%);margin:clamp(16px,4vw,48px) auto}a{color:#006961;text-underline-offset:4px}
h1{font-size:clamp(23px,4.2vw,38px);line-height:1.24;letter-spacing:-.02em;margin:16px 0 8px}
p{margin:6px 0 14px;max-width:44em}
#pick{display:grid;grid-template-columns:repeat(4,1fr);gap:4px;margin-top:22px}
button{font:inherit;color:#143955;background:#e9f3f8;border:none;border-radius:5px;min-height:44px;padding:5px 11px;cursor:pointer}
button:hover{box-shadow:inset 0 0 0 1px #006961}
button[aria-pressed=true]{color:white;background:#143955}
:focus-visible{outline:3px solid #9c4705;outline-offset:2px}
#path{margin:20px 0;display:grid;grid-template-columns:max-content 1fr max-content;align-items:center;gap:10px;font-size:14px}
#path span{text-align:center;color:#006961;border-bottom:3px dotted;margin-bottom:17px}
#path b:last-child{text-align:right}
figure{margin:0}
figcaption,.read,.jump{display:flex;align-items:baseline;justify-content:space-between;gap:6px 14px;flex-wrap:wrap}
strong{font-size:clamp(21px,4vw,29px)}
.chart{position:relative;cursor:crosshair;touch-action:pan-y}
svg{display:block;width:100%;height:255px;overflow:visible}
svg text{font:12px system-ui;fill:#143955}
input{width:100%;margin:0;height:38px;cursor:pointer;accent-color:#006961}
.read{background:#e9f3f8;border-left:4px solid #006961;padding:12px}
.read b{font-size:18px}
.jump{margin:9px 0 16px;justify-content:flex-start;gap:6px}
.jump button{font-size:14px;background:transparent;color:#006961;text-decoration:underline;text-underline-offset:4px}
#note{color:#9c4705;font-weight:600}
small{display:block;font-size:14px;margin:10px 0}
[hidden]{display:none}
@media(max-width:570px){#pick{grid-template-columns:1fr 1fr}#path{font-size:13px;gap:6px}svg{height:210px}.read{font-size:14px}.jump button{padding:4px 7px}}
</style>
<main>
<a href="RESULTS.md">查看 L-296 回测报告</a>
<h1>周五换仓，周一差了多少钱？</h1>
<p>172 个普通周末，四种做法都没通过检验。切换策略，查看每周交易结束时账户领先或落后的金额。</p>
<div id="pick" role="group" aria-label="交易方式">
<button data-k="Gbuy">买入黄金</button><button data-k="Tbuy">买入国债</button><button data-k="Gsell">暂卖黄金</button><button data-k="Tsell">暂卖国债</button>
</div>
<div id="path"></div>
<figure>
<figcaption><b id="label"></b><strong id="end"></strong></figcaption>
<div class="chart"><svg role="img" aria-label="每周退出时相对对照账户的累计差额，单位为元"></svg></div>
<input aria-label="查看配对周" type="range" min="0" max="171" value="171">
<div class="read" aria-live="polite"></div>
<div class="jump"><button id="low">最大落后</button><button id="stop">回补缺口</button><button id="last">最后一周</button></div>
</figure>
<p id="note"></p><p id="detail"></p>
<small>每个点代表一组完整的配对周，节假日缺周跳过。线在零以上表示领先。拖动滑块或用左右键查看明细。</small>
<small>只模拟这些周末。每次 ETF 买卖各扣 3 基点，分时首笔无法保证成交。每基点等于 0.01%。</small>
</main>
<script>
const data=__DATA__, el=s=>document.querySelector(s),svg=el('svg'),slider=el('input')
const money=v=>v.toLocaleString('zh-CN',{minimumFractionDigits:2,maximumFractionDigits:2})+' 元'
const gap=v=>(v<0?'落后 ':v>0?'领先 ':'持平 ')+money(Math.abs(v))
const bp=v=>(v>0?'+':'')+v.toFixed(2)+' 基点'
let key='Gbuy',x,y,rows
function select(i){
 slider.value=i
 const [f,m,v,a,b,r,q]=rows[i]
 slider.setAttribute('aria-valuetext',f+' 至 '+m+'，'+gap(v))
 el('.read').innerHTML='<b>'+f+' 至 '+m.slice(5)+'</b><b>'+gap(v)+'</b><span>策略 '+money(a)+'</span><span>对照 '+money(b)+'</span><span>'+(q?'周五交易 '+q.toLocaleString('zh-CN')+' 份':'已停做，保留余仓')+'</span>'
 el('#cursor').setAttribute('x1',x(i));el('#cursor').setAttribute('x2',x(i))
 el('circle').setAttribute('cx',x(i));el('circle').setAttribute('cy',y(v))
}
function render(){
 const r=data[key],sell=key.endsWith('sell')
 rows=r.points
 for(const b of document.querySelectorAll('[data-k]'))b.setAttribute('aria-pressed',b.dataset.k===key)
 el('#path').innerHTML='<b>周五 10:30<br>'+(sell?'卖出底仓':'买入 ETF')+'</b><span>'+(sell?'13:00 做回购':'持有过周末')+'</span><b>周一 10:30<br>'+(sell?'买回 ETF':'卖出 ETF')+'</b>'
 el('#label').textContent=sell?'期末比一直持有':'期末比续做逆回购'
 el('#end').textContent=gap(rows.at(-1)[2])
 el('#end').style.color=rows.at(-1)[2]<0?'#9c4705':'#006961'
 el('#stop').hidden=!r.stop
 el('#note').textContent=r.stop?'2025 年 9 月 8 日买回原仓还差 580.43 元。只买回 23,900 份，虚线段停止交易，仍比原仓少 100 份。':key[0]==='T'?'有一次拟交易份额占对应小时成交量的 87.5%，按首笔价格成交很可能过于乐观。':'周末平均几乎打平，最差一周却落后 7.98 个百分点。'
 el('#detail').textContent=(sell?'已有底仓另备 2 万元，卖款做一天期逆回购。':'10 万元起步，与周五 13:00 做一天期逆回购比较。周四已获得的计息权利两边相同。')+'按等额本金计算，周末平均差为 '+bp(r.avg)+'，同周周二至周三为 '+bp(r.mid)+'。曲线按整手账户逐周计算。'
 const w=svg.clientWidth,h=svg.clientHeight,d=rows.map(a=>a[2]),lo=Math.min(0,...d),hi=Math.max(0,...d),start=rows.findIndex(a=>a[0]===r.stop)
 x=i=>63+i*(w-72)/(d.length-1)
 y=v=>16+(hi-v)*(h-52)/(hi-lo)
 let html=''
 for(const v of [0,lo,hi].filter((n,i)=>!i||Math.abs(y(n)-y(0))>22)){
  html+='<text x="55" y="'+(y(v)+4)+'" text-anchor="end">'+Math.round(v).toLocaleString('zh-CN')+'</text><path stroke="'+(v?'#c7d8e4':'#143955')+'" d="M60 '+y(v)+'H'+w+'"/>'
 }
 rows.forEach(([f],i)=>{if(i&&f.slice(0,4)!==rows[i-1][0].slice(0,4))html+='<text x="'+x(i)+'" y="'+(h-7)+'" text-anchor="middle">'+f.slice(0,4)+'</text>'})
 const line=(from,to,dash)=>'<polyline stroke-width="2" fill="none" stroke="'+(dash?'#9c4705':'#006961')+'" stroke-dasharray="'+(dash?'4 3':'none')+'" points="'+d.slice(from,to).map((v,j)=>x(from+j)+','+y(v)).join(' ')+'"/>'
 html+=start<0?line(0,d.length,false):line(0,start+1,false)+line(start,d.length,true)
 svg.innerHTML=html+'<line id="cursor" y1="4" y2="'+(h-26)+'" stroke="#143955" opacity=".6"/><circle r="5" fill="#143955" stroke="white" stroke-width="2"/>'
 el('#low').onclick=()=>select(d.indexOf(lo));el('#last').onclick=()=>select(d.length-1);el('#stop').onclick=()=>select(start)
 select(+slider.value)
}
for(const b of document.querySelectorAll('[data-k]'))b.onclick=()=>{key=b.dataset.k;render()}
slider.oninput=()=>select(+slider.value)
function track(e){select(Math.min(rows.length-1,Math.max(0,Math.round((e.clientX-svg.getBoundingClientRect().left-x(0))/(x(1)-x(0))))))}
svg.onpointerdown=track;svg.onpointermove=e=>{if(e.buttons)track(e)}
window.onresize=render;render()
</script></html>
