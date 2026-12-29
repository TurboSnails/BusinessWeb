<!doctype html>
<html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>L-386 · 一年能遇到几次满月节税？</title>
<style>
*{box-sizing:border-box}body{margin:auto;color:#15383c;background:#f7f7f2;font:16px/1.6 system-ui,sans-serif;font-variant-numeric:tabular-nums}
main{max-width:940px;margin:auto;padding:22px clamp(14px,4vw,42px) 56px}
a{color:#005958}nav,.row,.legend{display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap}nav,section{border-bottom:1px solid #93aaa8;padding-bottom:16px}section{margin-top:20px}
nav,.note,.legend,label{font-size:14px;color:#405a60}
h1{font-size:clamp(24px,4vw,36px);margin:20px 0 0;letter-spacing:-.04em}h2{font-size:19px;margin:0}
p{margin:6px 0 12px}button,select{font:inherit;border:1px solid #849994;border-radius:6px;min-height:44px;padding:8px 10px;color:inherit;background:white;cursor:pointer}
button[aria-pressed=true]{background:#124846;color:#fff}button:hover{border-color:#063833}button:focus-visible,select:focus-visible{outline:3px solid #9c440e;outline-offset:2px}
#choices,.numbers,.starts,.heads{display:grid;grid-template-columns:repeat(4,1fr);gap:8px}
#choices button{text-align:left}#choices span{font-size:14px;display:block}#choices b{font-size:21px}
.numbers{margin:18px 0;gap:16px 10px}.numbers b{display:block;font-size:24px}.numbers span{font-size:14px}
.legend{justify-content:start;gap:10px 18px}.track{display:flex;overflow:hidden;border-radius:6px;min-height:20px;margin-bottom:10px}.track i{display:block}
.legend span:before{content:'';display:inline-block;width:12px;height:12px;margin-right:5px;border-radius:3px;background:var(--color)}
.starts,.heads{grid-template-columns:1fr 1fr}.heads{font-size:14px;font-weight:600;text-align:center}
#slots{margin-top:5px}.starts{margin:5px 0}.starts button{font-size:14px;display:grid;grid-template-columns:44px 1fr 74px;align-items:center;gap:6px;text-align:right}
.bar{position:relative;width:100%;height:17px;display:block;background:linear-gradient(90deg,transparent 49.5%,#8a9c99 49.5% 50.5%,transparent 50.5%)}.bar i{height:12px;top:3px;position:absolute}
.starts button[aria-pressed=true] i{background:#fff!important}
#detail{border-left:4px solid #14665e;background:#e6eee8;padding:12px;margin:12px 0 0}
@media(max-width:650px){#choices,.numbers{grid-template-columns:1fr 1fr}.starts button{grid-template-columns:auto auto;gap:3px;padding:6px;font-size:13px}.starts button span:first-child{text-align:left}.bar{grid-column:1/-1;grid-row:2}.numbers b{font-size:22px}.numbers span{font-size:13px}}
</style>
<main><nav><a href="RESULTS.md">← 回测报告</a><span>L-386　沪深 A 股</span></nav>
<h1>一年能遇到几次满月节税？</h1>
<p>20 万元分成十仓，每隔两个月建仓一次。只有已拿到高派息资格、晚卖一个交易日恰好能跨过满月门槛时，才调整卖出日。</p>
<section><div class="row"><h2>四种安排的年均增量</h2><label>建仓年 <select id="year"><option value="all">2017 至 2022</option></select></label></div>
<p class="note">普通池不筛历史派息。高派息池要求买入前 365 天内有单次派息率至少 3% 的记录。20 日按交易日计算，满月按下月同日计算，休市顺延。点选金额查看详情。</p>
<div id="choices"></div>
<div class="numbers" id="values" aria-live="polite"></div>
<div class="track" aria-hidden="true"></div><div class="legend"></div>
<p id="risk" class="note"></p>
</section>
<section><h2>同一策略，换个建仓日</h2>
<p class="note">按每月第几个交易日建仓排列。竖线为零，右侧为晚卖多得，左侧为少得。金额为该日程的全年期望差额，单位元。</p>
<div class="heads"><span>奇数月建仓</span><span>偶数月建仓</span></div><div id="slots"></div>
<div id="detail" aria-live="polite"></div></section>
<p class="note">金额只计调整卖出日带来的变化，未计股票自身盈亏。固定预算逐轮重置，未模拟跨轮资金被冻结的损失。模拟概率取决于随机选股假设，四种安排都未达到观察门槛。</p></main>
<script>
const data=__DATA__,el=id=>document.getElementById(id)
const fmt=x=>x.toFixed(2).replace('-','−'),pct=x=>fmt(x*100)+'%'
const labels={U20:'普通池 · 20 日',UM:'普通池 · 满月',D20:'高派息池 · 20 日',DM:'高派息池 · 满月'}
let key='DM',slot=0
function get(k){const y=el('year').value;return y==='all'?data[k]:data[k].annual[y]}
for(const yr of Object.keys(data.DM.annual))el('year').add(new Option(yr,yr))
for(const [k,name] of Object.entries(labels)){
 const b=document.createElement('button');b.id=k;b.onclick=()=>{key=k;show()};el('choices').append(b)
}
function selectSlot(i){
 slot=i
 for(let j=0;j<20;j++)el('s'+j).setAttribute('aria-pressed',String(i===j))
 const [chance,net,tax]=get(key).starts[i]
 el('detail').textContent=(i<10?'奇':'偶')+'数月第 '+(1+i%10)+' 个交易日建仓，全年至少遇到一次的概率为 '+pct(chance)+'，全年平均少缴税 '+fmt(tax)+' 元，计入价格、费用和利息后净增量为 '+fmt(net)+' 元。'
}
function show(){
 const r=get(key)
 for(const [k,name] of Object.entries(labels)){
  el(k).innerHTML='<span>'+name+'</span><b>'+fmt(get(k).net)+' 元</b>';el(k).setAttribute('aria-pressed',String(k===key))
 }
 el('values').innerHTML=[['至少遇到一次',pct(r.chance)],['年均调整卖出',fmt(r.actions)+' 次'],['年均少缴税',fmt(r.tax)+' 元'],['净增量中位数',fmt(r.median)+' 元']].map(([l,v])=>'<span>'+l+'<b>'+v+'</b></span>').join('')
 const parts=[['多拿',r.win,'#087169'],['持平',r.zero,'#b6c7c6'],['少拿',r.loss,'#ab4d17']]
 document.querySelector('.track').innerHTML=parts.map(([l,x,c])=>'<i style="width:'+100*x+'%;background:'+c+'"></i>').join('')
 document.querySelector('.legend').innerHTML=parts.map(([l,x,c])=>'<span style="--color:'+c+'">'+l+' '+pct(x)+'</span>').join('')
 el('risk').textContent='模拟账户全年净增量的 5% 至 95% 分位为 '+fmt(r.p05)+' 至 '+fmt(r.p95)+' 元。按年息 4% 且晚卖多扣 10 基点，平均增量为 '+fmt(r.stress)+' 元。'
 const scale=Math.max(1,...r.starts.map(p=>Math.abs(p[1])))
 el('slots').replaceChildren()
 for(let j=0;j<10;j++){
  const row=document.createElement('div');row.className='starts'
  for(const i of [j,j+10]){
   const b=document.createElement('button'),x=r.starts[i][1],w=x/scale*50
   b.id='s'+i;b.onclick=()=>selectSlot(i);b.setAttribute('aria-label',(i<10?'奇':'偶')+'数月第 '+(j+1)+' 个交易日，'+fmt(x)+' 元')
   b.innerHTML='<span>第 '+(j+1)+' 日</span><span class="bar"><i style="left:'+(50+Math.min(w,0))+'%;width:'+Math.abs(w)+'%;background:'+(x<0?'#ab4d17':'#087169')+'"></i></span><b>'+fmt(x)+'</b>'
   row.append(b)
  }
  el('slots').append(row)
 }
 selectSlot(slot)
}
el('year').onchange=show;show()
</script></html>
