<!doctype html>
<html lang="zh-CN">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>石油库存周报后买能源股 · L-313</title>
<style>
*{box-sizing:border-box}
body{background:#f4f6f6;color:#122f39;font:15px/1.55 system-ui,"PingFang SC",sans-serif;font-variant-numeric:tabular-nums;margin:0}
main{max-width:960px;margin:auto;padding:24px clamp(12px,3vw,26px)}
nav,.heading,.row{display:flex;align-items:center;justify-content:space-between;gap:8px}
nav{padding-bottom:12px;border-bottom:1px solid #b3c6cb}
a{color:#066456;text-underline-offset:4px}
h1{font-size:clamp(24px,4vw,36px);line-height:1.25;letter-spacing:-.04em;margin:22px 0 6px}
h2{font-size:18px;line-height:1.4;margin:0}
p{margin:0}
nav,p,footer,small{font-size:14px;color:#49636d}
button,select{border:1px solid #b2c6cc;background:white;cursor:pointer;border-radius:6px;color:inherit;font:inherit;padding:7px}
button:focus-visible,select:focus-visible,input:focus-visible{outline:3px solid #ce7616;outline-offset:2px}
button:hover{border-color:#066456}
#groups{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin:18px 0 12px}
#groups button{padding:12px;text-align:left}
#groups b{display:block;font-size:clamp(20px,3.5vw,26px);line-height:1.3}
#groups [aria-pressed=true]{background:#103e4c;border-color:#103e4c;color:#fff}
#groups [aria-pressed=true] small{color:#c7e8ed}
.panel{border:1px solid #ccdade;border-radius:9px;background:white;display:grid;grid-template-columns:53% 47%}
section,aside{padding:21px}
aside{border-left:1px solid #dbe3e6}
#summary{margin:10px 0;display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap}
label{font-size:14px;display:flex;align-items:center;gap:4px;cursor:pointer}
input{accent-color:#116a65;width:17px;height:17px}
#years{display:grid;gap:3px;margin-top:8px}
#years button{border-color:transparent;display:grid;grid-template-columns:40px 1fr 64px;align-items:center;padding:3px 6px;min-height:29px;gap:7px;font-size:14px}
#years button:hover,#years [aria-pressed=true]{background:#e9f4f3;border-color:#89b3b2}
.bar{height:10px;background:#f0f4f6;position:relative;border-radius:2px}
.bar:before{content:"";position:absolute;left:50%;height:150%;top:-25%;width:1px;background:#85a1ac}
i{position:absolute;top:0;height:100%;border-radius:2px;background:#08786e}
.neg{background:#b55428}
.row{border-bottom:1px solid #e2eaec;padding:8px 0}
.row b,#years b{text-align:right}
#value{font-size:32px;line-height:1.5}
#box{padding:13px;background:#f1f6f6;border-radius:6px;margin:16px 0;font-size:14px}
#box .row{padding:5px 0}
#detail{margin-top:9px;font-size:14px}
#detail p{margin-top:6px}
#pick{width:100%;margin:12px 0 0;font-size:14px}
footer{margin-top:14px}
@media(max-width:745px){
.panel{display:block}
#groups{grid-template-columns:repeat(2,1fr)}
#groups button{padding:8px}
section,aside{padding:14px}
aside{border:0;border-top:1px solid #ccdade}
.heading{flex-wrap:wrap}
#years button{min-height:34px}
}
</style>
<main>
<nav><span>L-313　/　海外市场</span><a href="RESULTS.md">阅读报告 ↗</a></nav>
<h1>石油去库后，能源股还会涨吗？</h1>
<p>按原油、成品油库存的周变化分组。EIA 公告次日开盘买入 XLE，第三个交易日收盘卖出。以下收益和差值均为基点，100 基点等于 1%。</p>
<div id="groups" role="group" aria-label="库存方向与三日净均"></div>
<div class="panel">
<section>
<div class="heading"><h2>逐年表现</h2><select id="metric" aria-label="收益口径"><option value="net">三日净均</option><option value="A">相对标普 500</option><option value="B">再扣同季其他组</option></select></div>
<div id="summary"><span id="base"></span><label><input id="trim" type="checkbox">去掉全期最佳五笔</label></div>
<p>选择年份查看当期报告，柱长按当前口径缩放。</p>
<div id="years"></div>
</section>
<aside>
<div class="heading"><h2 id="period"></h2><button id="all">查看全部年份</button></div>
<div aria-live="polite"><strong id="value"></strong><p id="size"></p></div>
<div id="box"></div>
<h2>逐期拆解</h2><p>按当前指标从高到低排列</p>
<select id="pick" aria-label="选择报告日期"></select>
<div id="detail"></div>
</aside>
</div>
<footer>成品油取汽油和馏分燃料油库存之和。相对标普 500 用 XLE 扣费收益减 SPY 毛收益，再扣同季其他组时减去其他库存情形的平均毛差。去掉最佳五笔按所选指标单独处理，对照沿用全样本。账户与统计检验见报告。四组均未达到观察门槛。</footer>
</main>
<script>
const rows=__ROWS__
const $=s=>document.getElementById(s)
const fmt=v=>(v<0?'−':'+')+Math.abs(v).toFixed(2)
const avg=(a,k)=>a.reduce((n,x)=>n+x[k],0)/a.length
const row=(k,v)=>'<div class="row"><span>'+k+'</span><b>'+v+'</b></div>'
const bar=(n,m)=>'<span class="bar" aria-hidden="true"><i class="'+(n<0?'neg':'')+'" style="width:'+Math.abs(n/m)*50+'%;'+(n<0?'right':'left')+':50%"></i></span>'
const labels={DD:'原油降 · 成品降',DU:'原油降 · 成品增',UD:'原油增 · 成品降',UU:'原油增 · 成品增'}
let group='DD',year='',events=[]
function detail(){
 const x=events[$('pick').selectedIndex]
 $('detail').innerHTML='<p>'+x.start+' 至 '+x.end+'</p>'+row('原油变化 · 千桶',x.oil.toLocaleString('zh-CN'))+row('成品油变化 · 千桶',x.prod.toLocaleString('zh-CN'))+row('三段日内',fmt(x.intra))+row('两次隔夜',fmt(x.gap))+row('交易成本',fmt(x.net-x.intra-x.gap))+row('三日净收益',fmt(x.net))+(x.day==='2020-11-04'?'<p>退出日为 11 月 9 日，恰逢疫苗试验结果公布。</p>':'')
}
function render(){
 const k=$('metric').value
 const a=rows.filter(r=>r.group===group).sort((x,y)=>y[k]-x[k]).slice($('trim').checked?5:0)
 const buckets=Array.from({length:15},(_,i)=>{const y=String(2012+i),d=a.filter(r=>r.day.startsWith(y));return {y,count:d.length,v:avg(d,k)}})
 const scale=Math.max(...buckets.filter(o=>o.count).map(o=>Math.abs(o.v)))
 events=a.filter(r=>r.day.startsWith(year))
 if(!events.length){year='';events=a}
 document.querySelectorAll('[data-group]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.group===group))
 $('base').textContent='全期均值 '+fmt(avg(a,k))
 buckets.forEach(({y,count,v},i)=>{
 const b=$('years').children[i]
 b.disabled=!count
 b.setAttribute('aria-pressed',y===year)
 b.innerHTML='<span>'+y+'</span>'+(count?bar(v,scale)+'<b>'+fmt(v)+'</b>':'<span></span><span>无数据</span>')
 })
 $('period').textContent=year||'2012–2026'
 $('value').textContent=fmt(avg(events,k))+' 基点'
 $('size').textContent=$('metric').selectedOptions[0].text+' · '+events.length+' 笔中 '+events.filter(r=>r[k]>0).length+' 笔为正'
 $('box').innerHTML=row('三日净均',fmt(avg(events,'net')))+row('相对标普 500',fmt(avg(events,'A')))+row('再扣同季其他组',fmt(avg(events,'B')))
 $('pick').innerHTML=events.map(r=>'<option>'+r.day+'　'+fmt(r[k])+'</option>').join('')
 detail()
}
for(const [g,label] of Object.entries(labels)){
 const b=document.createElement('button'),a=rows.filter(x=>x.group===g)
 b.dataset.group=g
 b.innerHTML=label+'<b>'+fmt(avg(a,'net'))+'</b><small>'+a.length+' 笔 · 全期净均</small>'
 b.onclick=()=>{group=g;year='';render()}
 $('groups').append(b)
}
for(let i=2012;i<=2026;i++){
 const b=document.createElement('button')
 b.dataset.year=i
 b.onclick=()=>{year=String(i);render()}
 $('years').append(b)
}
$('trim').onchange=render
$('metric').onchange=render
$('pick').onchange=detail
$('all').onclick=()=>{year='';render()}
render()
</script>
</html>
