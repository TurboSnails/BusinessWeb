<!doctype html>
<html lang="zh-CN">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>休市前的交易成本 · L-349</title>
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
.fee{margin:17px 0 4px;display:grid;grid-template-columns:auto 1fr auto;align-items:center;gap:12px}
input{accent-color:#115e59;width:100%;min-width:0}output{color:#0c6860;font-weight:650}
#reset{font-size:13px;font-weight:500;padding:6px 10px}
@media(max-width:480px){.fee{gap:7px}.row{grid-template-columns:94px minmax(18px,1fr) 64px}#slice{min-width:0}}
</style>
<main>
<nav><a href="RESULTS.md">← 回测报告</a><span>L-349　/　海外市场</span></nav>
<h1>美股休市前，收益够付交易成本吗？</h1>
<p>节前倒数第二个交易日收盘买入，最后一个交易日收盘卖出。用前后相同星期几的普通交易日作对照。</p>
<div id="options"><button id="SPY">SPY<small>标普 500</small></button><button id="QQQ">QQQ<small>纳指 100</small></button><button id="IWM">IWM<small>罗素 2000</small></button><button id="OEF">OEF<small>标普 100</small></button></div>
<div class="head">
<label>样本<select id="slice"><option value="all">全部节前日</option><option value="full">正常收市</option><option value="short">提前收市</option><option value="before">2014 年前</option><option value="post">2014 年起</option><option value="modern">2020 年起</option><option value="plain">排除跨月及月末三日</option><option value="trim">去掉主差最高的十次</option></select></label>
<small>2002.02 – 2026.10　·　100 基点 = 1%</small>
</div>
<section>
<div class="head"><h2 id="heading"></h2><small id="count"></small></div>
<div class="fee"><label for="cost">单边成本</label><input id="cost" type="range" min="0" max="15" value="5" step="0.5"><output for="cost" id="fee"></output></div>
<div class="head"><small>两次交易均计费，分红免交易费</small><button id="reset">恢复 5 基点</button></div>
<div class="metrics" aria-live="polite">
<div><small>节前净均</small><strong id="net"></strong></div>
<div><small>对照毛均</small><strong id="ref"></strong></div>
<div><small>净均减对照</small><strong id="diff"></strong></div>
</div>
<div id="plot"></div><p id="note"></p>
</section>
<section><h2>休市前后，差异出在哪一段？</h2>
<p class="keys">节前日减对照日的分段毛收益，单位为基点。复市跳空发生在卖出之后。</p>
<div id="split"></div><p id="pay"></p></section>
<footer><p>去掉十次的样本按原定单边 5 基点固定。模拟账户使用全部日期和原定成本。四只基金均未达到观察门槛，未验证实际成交。</p><a href="RESULTS.md">查看逐年核查与账户回撤 →</a></footer>
</main>
<script>
const data=__DATA__, $=id=>document.getElementById(id)
let active='SPY'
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
 const d=data[active],r=d.parts[$('slice').value],fee=Number($('cost').value)/10000
 const net=(r.gross-fee*(1+r.tradedRatio))/(1+fee),diff=net-r.ref
 const limit=(r.gross-r.ref)/(1+r.ref+r.tradedRatio)*10000
 $('heading').textContent=active+' · 节前与普通交易日'
 $('count').textContent=r.n+' 次 · 基点'
 $('fee').textContent=(fee*10000).toFixed(1)+' 基点'
 $('net').textContent=bp(net)
 $('ref').textContent=bp(r.ref)
 $('diff').textContent=bp(diff)
 $('diff').style.color=diff<0?'#99421f':'#0a5c54'
 bars('plot',[['节前毛均',r.gross,'muted'],['扣费后',net,'accent'],['普通日毛均',r.ref,'muted'],['净均减对照',diff]])
 $('note').textContent=limit<0?'即便不计成本，节前平均收益依然低于对照。':'单边成本约为 '+limit.toFixed(2)+' 基点时，节前净均与普通日毛均持平。'
 bars('split',[['前收到开盘',r.gapDiff],['开盘到收盘',r.dayDiff],['复市跳空',r.backDiff,'muted']])
 $('pay').textContent='按原定成本，10 万美元整股模拟账户期末为 '+d.end.toLocaleString('zh-CN',{maximumFractionDigits:0})+' 美元，最大回撤 '+fmt(d.dd*100)+'%。'
}
for(const b of $('options').children)b.onclick=()=>{active=b.id;draw()}
$('slice').onchange=draw
$('cost').oninput=draw
$('reset').onclick=()=>{$('cost').value='5';draw()}
draw()
</script>
</html>
