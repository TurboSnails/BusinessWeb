<!doctype html>
<html lang="zh-CN">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>转债放量后，暂卖的增益能留下多少？ · L-293</title>
<style>
*{box-sizing:border-box}
body{margin:0;background:#f6f8fc;color:#132842;font:16px/1.65 "PingFang SC","Microsoft YaHei",sans-serif;font-variant-numeric:tabular-nums}
main{max-width:930px;margin:auto;padding:24px clamp(14px,4vw,40px) 60px}
header,.controls,.line,.summary{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px}
header{font-size:14px;color:#52627b}
a{color:#214d96;text-underline-offset:4px}
h1{font-size:clamp(26px,4.6vw,40px);line-height:1.32;margin:28px 0 10px;letter-spacing:-.04em;text-wrap:balance}
p{margin:8px 0 16px;max-width:44em}
h2{font-size:21px;margin:0}
section{margin-top:32px}
button{font:inherit;min-height:44px;padding:6px 17px;color:inherit;background:transparent;border:0;cursor:pointer;border-radius:7px}
button:hover{background:#dee6f4}
button[aria-pressed=true]{background:#163960;color:white}
.buttons{display:flex;gap:2px;background:#e7edf6;border-radius:9px;padding:3px}
label{display:flex;align-items:center;gap:6px;min-height:44px;font-size:15px;cursor:pointer}
input{margin:0;width:18px;height:18px;accent-color:#163960}
:focus-visible{outline:3px solid #a75d00;outline-offset:3px}
.summary{margin:16px 0 6px;font-size:17px}
.summary strong{font:600 clamp(25px,4vw,34px) ui-monospace,monospace}
.line{display:grid;grid-template-columns:3em 3.6em 1fr 6.6em;text-align:right;gap:12px;padding:7px 0;border-bottom:1px solid #dbe3ee}
.line>:first-child{text-align:left}
small,.hint,.legend{font-size:14px;color:#4d617c}
.track{height:16px;position:relative;background:#e6ebf2;border-radius:3px}
.track:before{content:"";width:1px;position:absolute;left:var(--axis);inset-block:-6px;background:#7d90a9}
i{position:absolute;top:0;height:100%;border-radius:2px;background:currentColor}
.up{color:#b33036}.down{color:#00725d}
aside{background:#132e50;color:#f2f7ff;border-radius:16px;padding:clamp(14px,3vw,28px);margin-top:28px}
aside p{color:#d7e3f6;font-size:15px;margin:8px 0}
table{width:100%;border-collapse:collapse;text-align:right;margin:18px 0}
td,th{padding:10px 0;border-bottom:1px solid #38516c}
th:first-child{text-align:left}
thead th,tbody th{font-weight:400;color:#c4d7ef}
aside .down{color:#6fe3c4} aside .up{color:#ffa9aa}
tbody tr:last-child{font-weight:bold}
@media(max-width:520px){
 .line{grid-template-columns:2.6em 3.4em 1fr 5.4em;font-size:14px;gap:6px}
 .legend{font-size:13px}
 .controls{gap:0}
 .summary{display:block;font-size:15px}
 .summary strong{display:block}
 table{font-size:14px}
 button{font-size:15px;padding-inline:14px}
}
</style>
<main>
<header><span>可转债研究 · L-293</span><a href="RESULTS.md">查看完整报告 ↗</a></header>
<h1>转债放量后，暂卖的增益能留下多少？</h1>
<p>当日成交张数达到原发行量，次日开盘卖出已有持仓，收盘尝试买回。三组模拟都没达到观察门槛。低溢价组赚得最多，近六成增益来自 2020 年。</p>
<section aria-label="年度增益">
<div class="controls"><div class="buttons" role="group" aria-label="选择原持仓">
<button data-key="P" aria-pressed="true">低溢价</button><button data-key="D" aria-pressed="false">双低</button><button data-key="B" aria-pressed="false">低价</button>
</div><label><input type="checkbox" id="trim">每年去掉增益最高的五天</label></div>
<div class="summary" aria-live="polite" id="sum"></div>
<div class="line legend"><span>年份</span><span>笔数</span><span>相对持有</span><span>增益（元）</span></div>
<div id="bars"></div>
<p class="hint" id="note"></p>
<p class="hint">2018 年 2 月至 2026 年 10 月。每月重置 100 万元，按卖出日归年。三组共用刻度，竖线左侧为亏损。去掉高收益日时，笔数仍为原卖出笔数。</p>
</section>
<aside>
<h2>低溢价组对成交时点有多敏感？</h2>
<p id="paired"></p>
<table aria-label="低溢价组相同交易的增益，单位元"><thead><tr><th>操作变化</th><th>偏移半小时</th><th>偏移一小时</th></tr></thead><tbody id="stress"></tbody></table>
<p>买回提前一小时，原有增益已消失。这里逐笔沿用原现金和张数，只改当笔成交时点。结果无法证明竞价能成交。</p>
</aside>
</main>
<script>
const {series,pair}=__DATA__;
const $=id=>document.getElementById(id);
const tone=x=>x<0?'down':x>0?'up':'';
const amount=x=>(x<0?'−':x>0?'+':'')+Math.round(Math.abs(x)).toLocaleString('zh-CN');
const range=Object.values(series).flatMap(r=>r.years.flatMap(row=>row.slice(1)));
const min=Math.min(...range), max=Math.max(...range), scale=100/(max-min);
$('bars').style.setProperty('--axis',-min*scale+'%');
let key='P';
function render(){
 const {years,n,t,annual,value}=series[key],trim=$('trim').checked;
 const values=years.map(r=>r[trim?2:1]),total=values.reduce((a,b)=>a+b,0);
 const name=document.querySelector('[data-key="'+key+'"]').textContent;
 $('sum').innerHTML='<b>'+name+' · '+(trim?'剔除后':'原模拟')+'累计增益</b><strong class="'+tone(total)+'">'+amount(total)+' 元</strong>';
 $('bars').innerHTML=values.map((v,j)=>'<div class="line"><span>'+(2018+j)+'</span><span>'+years[j][0]+'</span><div class="track" aria-hidden="true"><i class="'+tone(v)+'" style="left:'+((Math.min(0,v)-min)*scale)+'%;width:'+Math.abs(v)*scale+'%"></i></div><b class="'+tone(v)+'">'+amount(v)+'</b></div>').join('');
 $('note').textContent=trim?'原模拟累计 '+amount(value)+' 元。各年分别扣除最多五个卖出日，不足五日则全部扣除。未调整其余交易。':'原模拟共卖出 '+n+' 笔，相对持有年均增加 '+(100*annual).toFixed(2)+' 个百分点。月度 t 值为 '+t.toFixed(2)+'，观察门槛为 3。';
}
document.querySelectorAll('button').forEach(btn=>btn.onclick=()=>{
 key=btn.dataset.key;
 document.querySelectorAll('button').forEach(b=>b.setAttribute('aria-pressed',String(b===btn)));
 render();
});
$('trim').onchange=render;
render();
$('paired').textContent='2022 年 8 月起，两种分时数据都能核对的 '+pair[30].n+' 笔原本合计增益 '+amount(pair[30].base)+' 元。下表只比较这批交易，单位为元。';
$('stress').innerHTML=[['sell','只推迟卖出'],['buy','只提前买回'],['both','两端都改']].map(([k,label])=>'<tr><th scope="row">'+label+'</th>'+[30,60].map(s=>'<td class="'+tone(pair[s][k])+'">'+amount(pair[s][k])+'</td>').join('')+'</tr>').join('');
</script>
</html>
