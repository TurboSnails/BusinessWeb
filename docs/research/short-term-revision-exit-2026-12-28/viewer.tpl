<!doctype html>
<html lang="zh-CN">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>持仓遇到预告下调 · L-350</title>
<style>
*{box-sizing:border-box}body{margin:0;font:16px/1.65 "PingFang SC","Microsoft YaHei",sans-serif;font-variant-numeric:tabular-nums;color:#18354a;background:#f6f6f3}
main{max-width:910px;margin:auto;padding:25px 20px 55px}a{color:#0c6860;text-underline-offset:3px}nav,.head{display:flex;align-items:baseline;justify-content:space-between;gap:10px;flex-wrap:wrap}
nav,small,label,p{color:#536878}small,nav,label{font-size:14px}h1{text-wrap:balance;font-size:clamp(24px,4vw,34px);line-height:1.4;letter-spacing:-.035em;margin:22px 0 5px}h2{font-size:19px;margin:0 0 8px}p{margin:0 0 15px;font-size:15px}
#options{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin:22px 0 12px}
button,select{color:inherit;background:white;font:inherit;border:1px solid #b8c8ca;border-radius:5px;padding:9px;cursor:pointer}
button:hover{border-color:#0e655e}button[aria-pressed=true]{color:white;background:#115e59;border-color:#115e59}button:focus-visible,select:focus-visible{outline:3px solid #bf611f;outline-offset:1px}
label{display:flex;align-items:center;gap:9px}select{font-size:15px;max-width:100%}
section{background:white;padding:18px 22px;margin-top:18px;border-top:3px solid #193e54}
.metrics{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin:14px 0 15px}strong{display:block;font-size:clamp(19px,4vw,27px);line-height:1.4}
#note{margin:10px 0 0;background:#f0f5f4;padding:10px 13px;font-size:14px}
.row{display:grid;grid-template-columns:125px 1fr 92px;align-items:center;gap:10px;padding:8px 0;border-bottom:1px solid #eef0f2}
.row b{text-align:right}.track{position:relative;height:15px;background:#f3f5f4}.track:after{z-index:0;content:"";position:absolute;left:50%;height:100%;width:1px;background:#99afae}.track i{z-index:1;position:absolute;top:1px;height:13px;background:#087564}.loss i{background:#b04e27}.loss b{color:#99421f}
footer{margin-top:15px}.keys{margin-bottom:5px;color:#516876;font-size:14px}
@media(max-width:600px){main{padding:15px 12px 32px}section{padding:13px 10px}button{font-size:14px;padding:8px}.row{grid-template-columns:88px minmax(26px,1fr) 70px;gap:5px;font-size:14px}small,.keys{font-size:12px}.metrics{gap:4px}.metrics strong{font-size:clamp(15px,4.3vw,21px)}select{flex:1;font-size:14px}label{width:100%}h2{font-size:17px}}
#plot .row{background:white;color:inherit;text-align:left;border-radius:0;border-width:0 0 1px;width:100%}
#plot .row[aria-pressed=true]{background:#e7f3f0;color:#0b5954}
#plot .row:hover{background:#f1f6f4}
#plot button small{display:inline;color:inherit}
#plot .loss b{color:#99421f}
#details article{display:grid;grid-template-columns:1fr auto;gap:1px 8px;padding:10px 0;border-bottom:1px solid #dee8e6}
#details small{grid-column:1/-1}
#details b{font-size:15px}#details a{font-weight:650}
#details .loss b{color:#99421f}
#details .gain b{color:#0c695e}
#summary{margin:8px 0 2px}
#showMore{margin:15px auto 2px;display:block}#showMore[hidden]{display:none}
@media(max-width:450px){#details article{font-size:14px}#details small{font-size:12px}#plot .row{grid-template-columns:80px 1fr 68px}}
</style>
<main>
<nav><a href="RESULTS.md">← 回测报告</a><span>L-350　/　A 股持仓管理</span></nav>
<h1>预告下调，要暂卖十天吗？</h1>
<p>只看年初已持有的股票。业绩预告下调后，首个交易日收盘决定，次日开盘卖出。换 ETF 时再等一天，使用卖出净款买入。</p>
<div id="options"><button id="C" aria-pressed="true">卖出后持现金</button><button id="E" aria-pressed="false">卖后换 300 ETF</button></div>
<div class="head">
<label>成交假设<select id="mode"><option value="normal">次日开盘卖</option><option value="late">整体晚一天</option><option value="double">双滑点与 ETF 双费用</option></select></label>
<label>统计区间<select id="slice"><option value="all">全部年份</option><option value="no2015">排除 2015 年</option><option value="before">截至 2020 年</option><option value="after">2021 年起</option></select></label>
</div>
<section aria-live="polite">
<div class="head"><h2 id="heading">相对持有</h2><small id="count"></small></div>
<div class="metrics">
<div><small>增量合计 / 元</small><strong id="total"></strong></div>
<div><small>占预算 / 基点</small><strong id="bp"></strong></div>
<div><small>日均差 / 百分点</small><strong id="daily"></strong></div>
</div>
<p id="note"></p>
</section>
<section>
<h2>各年相对继续持股的差额</h2>
<p class="keys">每年独立预算 3,500 万元 · 左侧少得，右侧多得。选择年份查看逐笔记录。</p>
<div id="plot"></div>
</section>
<section>
<h2 id="yearTitle"></h2>
<p class="keys">按金额绝对值排序，点代码查原公告。日期依次为计划卖出日和买回或估值日。</p>
<p id="summary"></p><div id="details"></div>
<button id="showMore">展开全部记录</button>
</section>
<footer><p>金额按各股持仓计算。日均差按每次调整的股票市值计算，先同日等权，再按信号日等权。两者均含未回补估值。2023 年仅含截至 7 月的披露。</p><a href="RESULTS.md">查看回补记录和统计检验 →</a></footer>
</main>
<script>
const data=__DATA__, $=id=>document.getElementById(id)
const trades=__TRADES__
let active='C',year='2019',expanded=false
function detail(){
 const items=trades.filter(x=>x.mode===$('mode').value&&x.year===year).sort((a,b)=>Math.abs(b[active])-Math.abs(a[active]))
 $('yearTitle').textContent=year+' 年 · '+items.length+' 条持仓信号'
 $('summary').textContent='模拟卖出 '+items.filter(x=>x.sold).length+' 笔，合计差额 '+fmt(items.reduce((v,x)=>v+x[active],0))+' 元'
 $('details').innerHTML=items.slice(0,expanded?items.length:5).map(x=>
  '<article class="'+(x[active]<0?'loss':x[active]>0?'gain':'')+'"><span><a href="'+x.url+'">'+x.code+'</a> · '+x.status+'</span><b>'+fmt(x[active])+' 元</b><small>'+x.sellDate+(x.end?' → '+x.end:' · 维持原仓位')+'</small></article>'
 ).join('')
 $('showMore').hidden=items.length<=5
 $('showMore').textContent=expanded?'收起记录':'展开全部 '+items.length+' 条'
}
$('showMore').onclick=()=>{expanded=!expanded;detail()}

const fmt=(v,n=0)=>v.toLocaleString('en-US',{signDisplay:'exceptZero',maximumFractionDigits:n,minimumFractionDigits:n}).replace('-','−')
function draw(){
 for(const b of $('options').children)b.setAttribute('aria-pressed',String(b.id===active))
 const q=data[active][$('mode').value],key=$('slice').value,r=q[key]
 const years=Object.entries(q.annual).filter(([y])=>key==='all'||(key==='no2015'&&y!=='2015')||(key==='before'&&+y<2021)||(key==='after'&&+y>=2021))
 $('heading').textContent='相比继续持股 · '+years.length+' 个年度账户'
 $('count').textContent=r.days+' 个信号日 · '+r.sold+' 次卖出'
 $('total').textContent=fmt(r.pnl)
 $('bp').textContent=fmt(r.pnl/(years.length*3500),2)
 $('daily').textContent=fmt(r.direct*100,3)
 $('note').textContent='按期回补 '+(r.sold-r.delayed-r.pending)+' 笔，顺延买回 '+r.delayed+' 笔，未回补 '+r.pending+' 笔。扣除同行做同样操作的效果，日均差为 '+fmt(r.relative*100,3)+' 个百分点。'
 if(!years.some(([y])=>y===year))year=years[0][0]
 const max=Math.max(1,...years.map(([,v])=>Math.abs(v.pnl)))
 $('plot').innerHTML=years.map(([y,v])=>{
 const w=Math.abs(v.pnl)/max*50
 return '<button data-year="'+y+'" aria-pressed="'+(y===year)+'" class="row '+(v.pnl<0?'loss':'')+'"><span>'+y+' <small>· '+v.n+' 笔</small></span><div class="track"><i style="left:'+(v.pnl<0?50-w:50)+'%;width:'+w+'%"></i></div><b>'+fmt(v.pnl)+'</b></button>'
 }).join('')
 for(const b of $('plot').children)b.onclick=()=>{
  year=b.dataset.year;expanded=false
  for(const el of $('plot').children)el.setAttribute('aria-pressed',String(el===b))
  detail()
 }
 detail()
}
for(const b of $('options').children)b.onclick=()=>{active=b.id;draw()}
$('slice').onchange=$('mode').onchange=draw
draw()
</script>
</html>
