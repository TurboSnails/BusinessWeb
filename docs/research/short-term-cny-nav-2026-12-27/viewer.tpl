<!doctype html>
<html lang="zh-CN">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>春节换仓的收益来自哪里？ · L-312</title>
<style>
*{box-sizing:border-box}
body{margin:0;background:#f6f6f1;color:#183736;font:15px/1.55 system-ui,"PingFang SC",sans-serif;font-variant-numeric:tabular-nums}
main{max-width:970px;margin:auto;padding:25px clamp(12px,4vw,34px)}
nav,.head,.foot,.line{display:flex;align-items:center;justify-content:space-between;gap:8px}
nav,footer,small,#period,.desc{color:#4c6360;font-size:14px}
nav{border-bottom:1px solid #b7c5c1;padding-bottom:13px}
a{color:#066456;text-underline-offset:4px}
h1,h2,p{margin:0}
h1{font-size:clamp(24px,4vw,36px);letter-spacing:-.04em;margin:22px 0 4px}
h2{font-size:18px}
button,select{cursor:pointer;font:inherit;color:inherit;border:1px solid #a0b4b0;border-radius:5px;background:#fff;padding:7px 11px}
button:hover,select:hover{border-color:#007566}
button:focus-visible,select:focus-visible{outline:3px solid #cf7026;outline-offset:2px}
#tabs{display:flex;gap:5px;margin:20px 0 12px}
#tabs button{flex:1}
#tabs [aria-pressed=true]{background:#123f40;color:#fff;border-color:#123f40}
.panel{background:white;border:1px solid #cedbd7;border-radius:10px;display:grid;grid-template-columns:39% 61%;overflow:hidden}
aside,article{padding:22px}
aside{border-right:1px solid #e1e8e5}
.head{margin-bottom:10px}
#years{display:grid;gap:2px}
#years button{border:1px solid transparent;display:grid;grid-template-columns:40px 1fr 66px;align-items:center;gap:6px;font-size:14px;min-height:32px;padding:4px 7px}
#years [aria-pressed=true]{background:#e3f4ee;border:1px solid #79ad9f}
#years button:hover{background:#ecf4f1}
#years button:disabled{background:#fafafa;color:#667673;cursor:default}
b{text-align:right}
.bar{background:#f0f3f2;position:relative;height:10px;border-radius:2px}
.bar:before{content:"";position:absolute;left:50%;height:150%;top:-25%;width:1px;background:#99acab}
.bar i{position:absolute;top:0;height:100%;border-radius:2px;background:#08796a}
.bar .neg{background:#be632b}
#avg{font-size:14px;padding:6px 10px}
#avg[aria-pressed=true]{color:#006654;background:#e3f4ee;border-color:#79ad9f}
#total{font-size:clamp(33px,4.5vw,48px);line-height:1.35;letter-spacing:-.04em}
#total:after{content:" 个百分点";font-size:14px;letter-spacing:0;font-weight:400}
#period{margin-bottom:12px}
#parts{padding:12px 0;margin-top:12px;border-top:1px solid #d2dfda}
.component{display:grid;grid-template-columns:7em 1fr 4.6em;gap:10px;align-items:center;min-height:34px;font-size:14px}
#detail{padding:14px;background:#f1f6f3;border-radius:7px;font-size:14px}
#detail .line{margin-top:6px}
#detail p{margin-top:10px}
#note{font-size:14px;margin:14px 0 0}
footer{margin:15px 0}
@media(max-width:720px){
.panel{display:flex;flex-direction:column}
aside,article{padding:14px}
aside{border-right:none;border-top:1px solid #cfdbd8;order:2}
#years button{min-height:40px}
#tabs button{font-size:14px;min-height:42px;padding:6px 2px}
.component{grid-template-columns:6.6em 1fr 4em;gap:6px}
#detail{padding:10px;font-size:13px}
#detail .line{flex-wrap:wrap}
.head{flex-wrap:wrap}
}
@media(min-width:721px){#pick{display:none}}
</style>
<main>
<nav><span>L-312　/　基金与指数</span><a href="RESULTS.md">阅读报告 ↗</a></nav>
<h1>春节换仓的收益来自哪里？</h1>
<p class="desc">从沪深 300 ETF 换到中证 500 ETF，六个交易日后换回。图中数字均为相对持有底仓的收益差，单位为百分点。</p>
<div id="tabs" role="group" aria-label="对比口径"><button data-mode="event">收盘换仓</button><button data-mode="delta">较普通窗口</button><button data-mode="minute">分批成交</button></div>
<div class="panel">
<aside>
<div class="head"><h2>历年净差</h2><button id="avg">全部年份</button></div>
<div id="years"></div>
</aside>
<article>
<div class="head"><h2 id="caption"></h2><select id="pick" aria-label="选择年份"></select></div>
<div aria-live="polite"><strong id="total"></strong><p id="period"></p></div>
<div id="parts"></div>
<div id="detail"></div>
<p id="note"></p>
</article>
</div>
<footer>日终净值只用于事后归因。百万元模拟按每分钟成交量的 5% 限制下单，2014 年无分钟样本。历史结果无法保证未来收益或成交。</footer>
</main>
<script>
const rows=__ROWS__
const $=id=>document.getElementById(id)
const configs={
event:['收盘换仓净差','假设四笔交易均按收盘价成交，每笔计 10 基点费用。'],
delta:['春节净差减普通净差','每年与同季度与春节窗口错开的普通六日窗口均值相减，再按年份等权。普通窗口未匹配长假风险。'],
minute:['百万元先卖后买净差','保留原模拟的仓位、费用和延迟退出。净值与折溢价只分解实际买入的中盘份额相对底仓的贡献。']}
let mode='event',year=0
const fmt=(v,d=3)=>(v<0?'−':'+')+Math.abs(v*100).toFixed(d)
const mean=(a,f)=>a.reduce((s,r)=>s+f(r),0)/a.length
const bar=(v,max)=>'<span class="bar" aria-hidden="true"><i class="'+(v<0?'neg':'')+'" style="width:'+Math.abs(v/max)*50+'%;'+(v<0?'right':'left')+':50%"></i></span>'
const line=(k,v)=>'<div class="line"><span>'+k+'</span><b>'+v+'</b></div>'
function select(y){year=Number(y);render()}
function render(){
 const valid=rows.filter(r=>r[mode])
 const a=year?valid.filter(r=>r.year===year):valid
 const avg=k=>mean(a,r=>r[mode][k])
 const max=Math.max(...valid.map(r=>Math.abs(r[mode].net)))
 document.querySelectorAll('[data-mode]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.mode===mode))
 $('avg').setAttribute('aria-pressed',!year)
 $('pick').innerHTML='<option value="0">全部年份</option>'+valid.map(r=>'<option>'+r.year+'</option>').join('')
 $('pick').value=year
 const bars=$('years').children
 rows.forEach((r,i)=>{
  const b=bars[i],s=r[mode]
  b.disabled=!s
  b.setAttribute('aria-pressed',year===r.year)
  b.innerHTML='<span>'+r.year+'</span>'+(s?bar(s.net,max)+'<b>'+fmt(s.net)+'</b>':'<span></span><span>无数据</span>')
 })
 $('caption').textContent=(year?year+' 年':'历年平均')+' · '+configs[mode][0]
 $('total').textContent=fmt(avg('net'))
 const ds=a[0].days
 $('period').textContent=year?ds[0]+' 至 '+ds[6]+' · 原定窗口':a[0].year+'–2026 年 · '+a.length+' 次中 '+a.filter(r=>r[mode].net>0).length+' 次领先'
 const keys=mode==='minute'?{nav:'净值贡献',effect:'折溢价贡献',flat:'闲置资金',timing:'成交时点',cost:'交易费用',tail:'延后退出'}:{index:'全收益指数差',tracking:'基金跟踪差',midEffect:'中盘折溢价',baseEffect:'底仓折溢价¹',cost:'交易费用'}
 const scale=Math.max(...Object.keys(keys).map(k=>Math.abs(avg(k))))
 $('parts').innerHTML=Object.entries(keys).map(([k,n])=>'<div class="component"><span>'+n+'</span>'+bar(avg(k),scale)+'<b>'+fmt(avg(k))+'</b></div>').join('')
 let detail=line('折溢价合计',fmt(avg('effect')))+line('扣除这部分后的净差',fmt(avg('without')))
 if(mode==='minute')detail+=line('同期收盘换仓净差',fmt(avg('sync')))+line('中盘仓位', (100*avg('weight')).toFixed(1)+'%')
 else if(mode==='delta')detail+=line('春节净差',fmt(mean(a,r=>r.event.net)))+line('普通窗口净差',fmt(mean(a,r=>r.control.net)))
 else if(year)for(const k of ['mid','base']){const q=a[0][k];detail+=line((k==='mid'?'510500':'510300')+' 折溢价',fmt(q.premiumIn)+'% → '+fmt(q.premiumOut)+'%')}
 else detail+=line('两只基金的净值差',fmt(avg('nav')))
 $('detail').innerHTML=detail
 $('note').textContent=configs[mode][1]+(mode==='minute'?'':' ¹ 底仓作为对照，折溢价影响按反向计入。')
}
rows.forEach(r=>{const b=document.createElement('button');b.dataset.year=r.year;b.onclick=()=>select(r.year);$('years').append(b)})
document.querySelectorAll('[data-mode]').forEach(b=>b.onclick=()=>{mode=b.dataset.mode;if(year===2014&&mode==='minute')year=0;render()})
$('avg').onclick=()=>select(0)
$('pick').onchange=e=>select(e.target.value)
render()
</script>
</html>
