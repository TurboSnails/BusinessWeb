<!doctype html>
<html lang="zh-CN">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>回售窗口与五日交易｜L-292</title>
<style>
*{box-sizing:border-box}
body{background:#faf9f5;color:#152f35;font:15px/1.6 "PingFang SC","Microsoft YaHei",sans-serif;font-variant-numeric:tabular-nums;margin:0}
main{max-width:960px;margin:auto;padding:28px clamp(14px,4vw,40px)}
header,nav,.flex{display:flex;gap:12px;align-items:center;justify-content:space-between;flex-wrap:wrap}
header{border-top:4px solid;padding-top:8px;font-size:13px}
a{color:#00675f;text-underline-offset:4px}
h1{font:700 clamp(26px,4.2vw,42px)/1.3 "Songti SC",serif;text-wrap:balance;margin:24px 0 10px}
p,small,footer{color:#526469}
p{margin:8px 0 18px}
button,input,select{background:transparent;border-radius:5px;cursor:pointer;color:inherit;border:1px solid #a4b5b4;font:inherit;padding:8px 10px}
button[aria-pressed=true]{color:white;background:#163f43;border-color:#163f43}
input{cursor:text;width:185px}
nav>div{display:flex;gap:6px}
figure{margin:20px 0;border-block:1px solid #cbd4cd;padding:18px 0}
h2{font-size:17px;margin:0}
#contrib{padding:18px 0 8px}
.bar{display:grid;grid-template-columns:105px 1fr 110px;gap:8px;align-items:center;font-size:14px;min-height:38px}
.bar strong{text-align:right}
.track{height:28px;background:linear-gradient(to right,transparent calc(50% - .5px),#8e9b96 calc(50% - .5px),#8e9b96 calc(50% + .5px),transparent calc(50% + .5px));position:relative}
i{height:12px;position:absolute;top:8px;background:currentColor}
.pos{color:#ad3f22}.neg{color:#006e63}
.grid{display:grid;grid-template-columns:124px 1fr 1fr 1fr 1fr;gap:8px;text-align:right;align-items:center;padding:10px}
.grid>:first-child,.grid>:nth-child(2){text-align:left}
.head{background:#163f43;color:white;font-size:13px}
summary{list-style:none;cursor:pointer;min-height:45px}
summary::-webkit-details-marker{display:none}
summary span:first-child:before{content:'＋';margin-right:3px}
details[open] summary span:first-child:before{content:'−'}
details{border-bottom:1px solid #d6dcd6}
details div{font-size:14px;color:#42565d;padding:4px 12px 14px;line-height:2;overflow-wrap:anywhere}
details[open],summary:hover{background:#eff2ec}
#result{font-weight:650;font-size:16px;margin-bottom:8px}
#result em{font-style:normal;color:#a3371c}
#note,footer{font-size:13px;margin:8px 0}
footer{margin-top:18px}
@media(max-width:680px){
nav>div,nav select{width:100%}
button{flex:1}
.bar{grid-template-columns:86px 1fr 86px;gap:4px;font-size:13px}
.grid{grid-template-columns:74px 1fr 62px 61px;gap:4px;padding:8px 2px;font-size:12px}
.grid>:nth-child(5){display:none}
summary span:first-child:before{display:none}
input{width:140px;font-size:14px}
#result{font-size:15px}
}
@media(max-width:365px){.grid{font-size:11px;grid-template-columns:64px 1fr 56px 54px;gap:2px}}
</style>
<main>
<header><span>L-292　/　可转债</span><a href="RESULTS.md">阅读回测报告 ↗</a></header>
<h1>回售结束后，<wbr><span style="white-space:nowrap">收益来自哪一笔？</span></h1>
<p>2018 年至 2026 年 10 月的 426 个回售窗口。模拟买入转债并持有五个交易日，只在二级市场买卖。</p>
<nav aria-label="研究组合">
<div><button id="IN" aria-pressed="false">申报首日买</button><button id="OUT" aria-pressed="true">结束后买</button></div>
<select id="near" aria-label="回售价格条件"><option value="near">前收不超过回售价的 105%</option><option value="">全部合格券</option></select>
</nav>
<figure>
<div class="flex"><h2>百万元账户 · 利润贡献</h2><small>扣交易与占款成本，单位为元</small></div>
<div id="contrib"></div>
<figcaption id="result" aria-live="polite"></figcaption>
<small>只去掉天创转债 2024 年 8 月这轮交易的贡献，其他订单不变。净均按机会等权，账户按原模拟张数计。正值向右，负值向左。</small>
</figure>
<div class="flex"><h2>交易明细</h2><input type="search" id="query" aria-label="查转债" placeholder="代码、名称、年月"></div>
<p id="note" aria-live="polite"></p>
<div class="grid head"><span>买入日</span><span>转债</span><span>净收益</span><span>相对差</span><span>贡献（元）</span></div>
<section id="rows"></section>
<footer>相对差为目标券净收益减同所五只可比券的平均毛收益，单位为百分点。展开可查回售公告、成交价和对照代码。日线报价不能保证实际成交。</footer>
</main>
<script>
const {data,cash}=__DATA__
const get=id=>document.getElementById(id)
const fmt=(v,p=0)=>v.toLocaleString('zh-CN',{signDisplay:'exceptZero',minimumFractionDigits:p,maximumFractionDigits:p}).replace('-','−')
const sum=a=>a.reduce((v,w)=>v+w,0)
const pct=(rows,i,p=3)=>fmt(100*sum(rows.map(r=>r[i]))/rows.length,p)
let phase='OUT', group, money
function render(){
 for(const x of ['IN','OUT'])get(x).setAttribute('aria-pressed',String(x===phase))
 const filter=get('near').value
 money=cash[phase+filter]
 group=data.filter(r=>r[3]===phase&&(!filter||r[5])).sort((a,b)=>Math.abs(money[b[0]]||0)-Math.abs(money[a[0]]||0))
 const total=sum(Object.values(money)), focus=money['1220791423'],rest=total-focus,scale=Math.max(Math.abs(total),Math.abs(focus),Math.abs(rest))
 get('contrib').innerHTML=[['全部订单',total],['天创该轮',focus],['其余订单',rest]].map(([s,v])=>'<div class="bar"><span>'+s+'</span><span class="track"><i class="'+(v>=0?'pos':'neg')+'" style="'+(v>=0?'left':'right')+':50%;width:'+Math.abs(v)*48/scale+'%"></i></span><strong>'+fmt(v)+'</strong></div>').join('')
 const left=group.filter(r=>r[0]!=='1220791423')
 get('result').innerHTML=group.length+' 笔净均 '+pct(group,6)+'%，去掉天创该轮后剩 '+left.length+' 笔，净均 <em>'+pct(left,6,4)+'%</em>。'
 list()
}
function list(){
 const q=get('query').value.trim()
 const rows=group.filter(r=>[r[1],r[2],r[4]].some(s=>s.includes(q)))
 get('note').textContent=rows.length?rows.length+' 笔　按贡献绝对值排序，展开可查原公告与报价。':'没有匹配的转债或日期。'
 get('rows').innerHTML=rows.map(r=>{
  const [id,name,code,tag,day,near,net,gap,start,end,price,close,available,peers,path,revision,buy,sell,exit,status]=r
  const pnl=money[id]==null?'未成交':fmt(money[id])
  const text=buy?day+' 开盘 '+buy+' 元买入，'+exit+' 开盘 '+sell+' 元卖出。':(status==='limit'?'价格超过限制':'当日无有效报价')+'，未买入。'
  return '<details><summary class="grid"><span>'+day+'</span><b>'+name+'</b><span>'+fmt(100*net,2)+'%</span><span>'+fmt(100*gap,2)+'</span><span>'+pnl+'</span></summary><div>'+code+'　申报期 '+start+' 至 '+end+'，回售价 '+price+' 元，买入前收 '+close+' 元。<br>'+text+' 账户贡献 '+(buy?pnl+' 元':pnl)+'<br>同所对照　'+peers+'<br><a target="_blank" rel="noopener" href="https://static.cninfo.com.cn/'+path+'">查看回售公告</a>'+(revision?'　<a target="_blank" rel="noopener" href="https://static.cninfo.com.cn/finalpage/'+available+'/'+revision+'.PDF">查看更正</a>':'')+'</div></details>'
 }).join('')
}
for(const key of ['IN','OUT'])get(key).onclick=()=>{phase=key;render()}
get('near').onchange=render
get('query').oninput=list
render()
</script>
</html>
