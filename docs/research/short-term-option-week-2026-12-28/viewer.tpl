<!doctype html>
<html lang="zh-CN">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>美股期权到期周 · L-347</title>
<style>
*{box-sizing:border-box}body{margin:0;font:16px/1.65 "PingFang SC","Microsoft YaHei",sans-serif;font-variant-numeric:tabular-nums;color:#18354a;background:#f6f6f3}
main{max-width:910px;margin:auto;padding:25px 20px 55px}a{color:#0c6860;text-underline-offset:3px}nav,.head{display:flex;align-items:baseline;justify-content:space-between;gap:10px;flex-wrap:wrap}
nav,small,label,p{color:#536878}small,nav,label{font-size:14px}h1{font-size:clamp(24px,4vw,34px);line-height:1.4;letter-spacing:-.035em;margin:22px 0 5px}h2{font-size:19px;margin:0 0 8px}p{margin:0 0 15px;font-size:15px}
h1{text-wrap:balance}#options{display:grid;grid-template-columns:repeat(4,1fr);gap:9px;margin:22px 0 15px}
button,select{color:inherit;background:white;font:inherit;border:1px solid #b8c8ca;border-radius:5px;padding:9px;cursor:pointer}
button{text-align:left;padding:10px 15px;font-weight:650}button small{display:block;font-weight:400}
button:hover{border-color:#0e655e}button[aria-pressed=true]{color:white;background:#115e59;border-color:#115e59}button[aria-pressed=true] small{color:#e2f6f5}button:focus-visible,select:focus-visible{outline:3px solid #bf611f;outline-offset:1px}
label{display:flex;align-items:center;gap:9px}select{font-size:15px;max-width:100%}
section{background:white;padding:18px 22px;margin-top:18px;border-top:3px solid #193e54}
.metrics{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin:14px 0 15px}strong{display:block;font-size:clamp(19px,4vw,27px);line-height:1.4}
#note,#pay{margin:12px 0 0;background:#f0f5f4;padding:10px 13px;font-size:14px}
.row{display:grid;grid-template-columns:142px minmax(20px,1fr) 76px;align-items:center;gap:10px;padding:7px 0}
.row b{text-align:right}.track{position:relative;height:15px;background:#f3f5f4}.track:before{content:"";position:absolute;left:50%;height:100%;width:1px;background:#99afae}.track i{position:absolute;top:1px;height:13px;background:#087564}.loss i{background:#b04e27}.loss b{color:#99421f}.accent{font-weight:650;color:#0a5c54}.muted i{background:#7188a3}
footer{margin-top:15px}.keys{margin-bottom:5px;color:#516876;font-size:14px}
@media(max-width:600px){main{padding:15px 12px 32px}section{padding:13px 10px}#options{gap:5px;margin-top:13px}button{font-size:15px;padding:7px 2px;text-align:center}.row{grid-template-columns:98px minmax(26px,1fr) 58px;gap:5px;font-size:14px}small,.keys{font-size:12px}button small{font-size:11px}.metrics{gap:4px}.metrics strong{font-size:clamp(18px,4.7vw,21px)}select{flex:1;font-size:14px}label{width:100%}h2{font-size:17px}}
</style>
<main>
<nav><a href="RESULTS.md">← 回测报告</a><span>L-347　/　海外市场</span></nav>
<h1>期权到期周，买美股有优势吗？</h1>
<p>每月第二个周五收盘买，第三个周五收盘卖。休市提前，现金分红计入收益。仅交易基金。</p>
<div id="options"><button id="OEF">OEF<small>标普 100</small></button><button id="SPY">SPY<small>标普 500</small></button><button id="QQQ">QQQ<small>纳指 100</small></button><button id="IWM">IWM<small>罗素 2000</small></button></div>
<div class="head">
<label>月份<select id="slice"><option value="all">全部月份</option><option value="early">2014 年前</option><option value="post">2014 年起</option><option value="modern">2020 年起</option><option value="quarter">季末月</option><option value="regular">非季末月</option><option value="full">三周均为五个交易日</option><option value="trim">去掉主差最高的十个月</option><option value="ex">含除息日</option><option value="plain">没有除息日</option></select></label>
<small>2002.01 – 2026.10　·　单位为基点</small>
</div>
<section aria-live="polite">
<div class="head"><h2 id="heading"></h2><small id="count"></small></div>
<div class="metrics">
<div><small>到期周净均</small><strong id="net"></strong></div>
<div><small>相邻周毛均</small><strong id="ref"></strong></div>
<div><small>扣费后差值</small><strong id="diff"></strong></div>
</div>
<div id="plot"></div>
<p id="note"></p>
</section>
<section>
<h2 id="title"></h2>
<p class="keys">固定分段 · 到期周减其他所有周的毛均，均未扣费</p>
<div id="paper"></div>
<p id="pay"></p>
</section>
<footer><p>100 基点等于 1%。第一幅图只比较同月相邻周。第二幅图的分段参考原论文样本结束与发表时间。四只基金均未达到观察线。</p><a href="RESULTS.md">查看限价跳过的交易和回撤 →</a></footer>
</main>
<script>
const data=__DATA__, $=id=>document.getElementById(id)
let active='OEF'
const fmt=(v,n=2)=>(v>=0?'+':'−')+Math.abs(v).toFixed(n)
const bp=v=>fmt(v*10000)
function bars(id,rows){
 const scale=Math.max(.0001,...rows.map(([,v])=>Math.abs(v)))
 $(id).innerHTML=rows.map(([name,v,kind=''])=>{
 const w=Math.abs(v)/scale*50
 return '<div class="row '+kind+(v<0?' loss':'')+'"><span>'+name+'</span><div class="track"><i style="left:'+(v<0?50-w:50)+'%;width:'+w+'%"></i></div><b>'+bp(v)+'</b></div>'
 }).join('')
}
function draw(){
 for(const b of $('options').children)b.setAttribute('aria-pressed',String(b.id===active))
 const d=data[active],r=d.stats[$('slice').value]
 $('heading').textContent=active+' · 相邻三周'
 $('count').textContent=r.n+' 个月 · 单边 5 基点'
 for(const key of ['net','ref','diff'])$(key).textContent=bp(r[key])
 $('diff').style.color=r.diff<0?'#99421f':'#0a5c54'
 bars('plot',[['前一周毛均',r.prior,'muted'],['到期周毛均',r.gross],['到期周净均',r.net,'accent'],['后一周毛均',r.later,'muted']])
 $('note').textContent='忽略分红，到期周净均为 '+bp(r.priceOnly)+' 基点。若相邻周也扣同样费用，到期周与它们的差值为 '+bp(r.same)+' 基点。'
 $('title').textContent=active+' · 论文发表前后'
 const bridge=d.audit.bridge
 bars('paper',[['2002 – 2010','paperOverlap'],['2011 – 2013','gap'],['2014 年起','published']].map(([l,k])=>[l,bridge[k].target-bridge[k].other]))
 $('pay').textContent='全期每次都买，累计 '+fmt((d.book.fraction-1)*100)+'%。仅去掉整股账户因超价跳过的 2020 年 3 月，累计变为 '+fmt(d.audit.onlyMarchOut*100)+'%。这是事后归因。'
}
for(const b of $('options').children)b.onclick=()=>{active=b.id;draw()}
$('slice').onchange=draw
draw()
</script>
</html>
