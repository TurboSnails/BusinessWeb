<!doctype html>
<html lang="zh-CN">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>阴缩阳放的收益来自哪里？ · L-331</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#fbfaf7;color:#172e3b;font:15px/1.6 system-ui,"PingFang SC",sans-serif;font-variant-numeric:tabular-nums}
main{margin:auto;max-width:940px;padding:21px clamp(14px,4vw,36px) 40px}
nav,.summary{display:flex;justify-content:space-between;align-items:baseline;gap:5px;flex-wrap:wrap}
nav{padding-bottom:10px;border-bottom:2px solid;font-weight:600}
a{color:#005d76;text-underline-offset:4px}
h1{font:700 clamp(22px,4vw,36px)/1.3 "Songti SC",serif;margin:23px 0 10px}
p{margin:6px 0;color:#495e65}
form{display:grid;grid-template-columns:1fr 1fr;gap:14px;margin:18px 0}
label{min-width:0;font-weight:600}
select,button{font:inherit;color:inherit}
select{display:block;width:100%;font-weight:400;border:1px solid #778993;background:white;padding:8px 4px;min-height:44px;border-radius:4px;margin-top:4px}
:focus-visible{outline:3px solid #b04716;outline-offset:2px;position:relative;z-index:1}
.summary{background:#163644;color:white;padding:9px 12px}
strong{font-size:19px}
#explain{min-height:3.2em;margin:10px 0}
.row{display:grid;width:100%;grid-template-columns:175px 65px 1fr 92px;align-items:center;text-align:right;gap:12px;background:none;border:0;border-bottom:1px solid #d7dad7;min-height:44px;padding:0 8px}
.row>span:first-child{text-align:left}
.row small{display:inline-block;width:55px}
.header{font-size:13px;min-height:32px;border-block:1px solid #85959c}
.header span:nth-child(3){text-align:center}
button.row{cursor:pointer}
button.row:hover{background:#e9f0f0}
button.row[aria-pressed=true]{background:#e4edf2;box-shadow:inset 3px 0 #005d76}
.track{height:100%;position:relative}
.track:before{content:"";position:absolute;left:50%;width:1px;top:0;bottom:0;background:#7e898d}
.track i{position:absolute;height:12px;top:calc(50% - 6px);background:#007568}
.track .neg{background:#b74e22}
.row b{font:600 15px ui-monospace,monospace}
#detail{border-top:2px solid;padding-top:8px;margin-top:14px}
#detail b{font-weight:700}
footer{border-top:1px solid #85959c;margin-top:16px;padding-top:10px;font-size:14px}
@media(max-width:580px){
body{font-size:14px}.row{grid-template-columns:90px 33px minmax(0,1fr) 65px;padding:0 4px;gap:5px}
.row small{display:none}.row b{font-size:13px}.header{font-size:12px}
.summary{display:grid}.summary strong{font-size:17px}
form{grid-template-columns:1fr;gap:8px}
}
</style>
<main>
<nav><a href="RESULTS.md">← 回测报告</a><span>L-331　沪深 A 股</span></nav>
<h1>阴缩阳放的收益来自哪里？</h1>
<p>比较同类公告后十日的收益。先看每份研究占相同权重，再切到每笔命中占相同权重，留意只有一笔的举牌组。</p>
<form>
<label>如何配对和汇总<select id="mode">
<option value="main">按研究等权 · 原方案</option>
<option value="weighted">按命中笔数加权 · 补充核查</option>
<option value="exclude">去掉举牌研究 · 其余等权</option>
<option value="daily">限同日同类事件 · 研究等权</option>
<option value="before">2021 年以前 · 研究等权</option>
<option value="after">2021 年起 · 研究等权</option>
<option value="trim">各去两笔最高行业差 · 研究等权</option>
<option value="unique">剔除跨研究重复 · 研究等权</option>
</select></label>
<label>比较指标<select id="metric">
<option value="industry_both">扣除同行表现后的净收益</option>
<option value="net">十日净收益</option>
<option value="style_both">扣除同规模与动量股表现</option>
<option value="tape_both">扣除同日涨幅与量比相近股表现</option>
<option value="stress">双倍滑点净收益</option>
<option value="late_net">晚一天买卖净收益</option>
</select></label>
</form>
<div aria-live="polite">
<div class="summary"><strong id="total"></strong><span id="info"></span></div>
<p id="explain"></p>
</div>
<div class="row header"><span>公告类别</span><span>命中</span><span>贡献分布</span><span>贡献值</span></div>
<div id="rows"></div>
<div id="detail" aria-live="polite"></div>
<footer>贡献值为该研究的收益差乘以当前权重，单位为百分点。绿色向右表示提高汇总值，橙色向左表示降低。条长按当前最大绝对贡献缩放，横线表示没有配对。北向成交榜与公告分开，详见报告。</footer>
</main>
<script>
const {events,names,sensitivity}=__DATA__
const $=id=>document.getElementById(id)
const fmt=v=>(v>0?'+':v<0?'−':'')+Math.abs(v).toFixed(3)
let selected='240'
function show(){
 const m=$('mode').value,k=$('metric').value,weighted=m==='weighted',exclude=m==='exclude'
 const field=weighted||exclude?'main':m
 const v=events.cases[field],summary=weighted?sensitivity.weighted:exclude?sensitivity.exclude:v
 const ids=Object.keys(names).filter(id=>!(exclude&&id==='240'))
 const items=ids.map(id=>({id,r:events.groups[id].cases[field]}))
 const n=items.reduce((a,i)=>a+i.r.n,0),studies=items.filter(i=>i.r.n).length
 for(const i of items){
  i.w=i.r.n?(weighted?i.r.n/n:1/studies):0
  i.val=i.w?i.r.diff[k]*i.w:0
 }
 const max=Math.max(...items.map(i=>Math.abs(i.val)))
 $('total').textContent='命中减未命中 '+fmt(summary.diff[k])+' 个百分点'
 $('info').textContent=studies+' 份有配对 · '+n.toLocaleString('zh-CN')+' 笔命中'
 $('explain').textContent='命中组 '+fmt(summary.hit[k])+'%，未命中组 '+fmt(summary.other[k])+'%。'+(m==='main'?'举牌组两笔都是 002278，两次都亏损。':weighted?'这时举牌组的权重只有 0.043%。其他公告按各自命中笔数分配权重。':m==='daily'?'同一天内配对，放宽阴阳根数完全相同的条件。':'只给能配对的研究分配权重。')+' 选择一行可查看两侧明细。'
 if(!items.some(i=>i.id===selected&&i.w))selected=items.find(i=>i.w).id
 $('rows').replaceChildren()
 for(const i of items){
  const {id,r,val}=i,b=document.createElement('button')
  b.className='row'
  b.disabled=!i.w
  b.setAttribute('aria-pressed',String(id===selected))
  b.innerHTML='<span><small>L-'+id+'</small>'+names[id]+'</span><span>'+r.n+'</span><span class="track"><i class="'+(val<0?'neg':'')+'" style="'+(val<0?'right':'left')+':50%;width:'+(50*Math.abs(val)/max)+'%"></i></span><b>'+(i.w?fmt(val):'—')+'</b>'
  b.onclick=()=>{selected=id;detail()}
  $('rows').append(b)
 }
 function detail(){
  const i=items.find(i=>i.id===selected),r=i.r
  Array.from($('rows').children).forEach((b,j)=>b.setAttribute('aria-pressed',String(items[j]===i)))
  $('detail').innerHTML='<b>L-'+i.id+'　'+names[i.id]+'　权重 '+(i.w*100).toFixed(3)+'%</b><p>命中 '+r.n+' 笔，均值 '+fmt(r.hit[k])+'%。未命中 '+r.controls+' 笔，配对均值 '+fmt(r.other[k])+'%。组内差 '+fmt(r.diff[k])+' 个百分点。</p>'
 }
 detail()
}
$('mode').onchange=show
$('metric').onchange=show
show()
</script>
</html>
