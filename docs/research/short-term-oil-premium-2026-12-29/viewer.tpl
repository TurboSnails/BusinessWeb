<!doctype html>
<html lang="zh-CN">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>原油 LOF · 成交量对暂卖的影响</title>
<style>
:root{--ink:#153446;--muted:#466175;--rule:#becdc9;--pine:#075c50;--rust:#963620;--soft:#e4eee8}
*{box-sizing:border-box}
body{margin:0;font:16px/1.58 system-ui,"PingFang SC","Microsoft YaHei",sans-serif;color:var(--ink);background:#f6f7f3}
main{max-width:930px;margin:auto;padding:26px 28px 52px}
a{color:var(--pine);text-underline-offset:4px}
nav,.between{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap}
nav,label,p,small{color:var(--muted);font-size:14px}
h1{text-wrap:balance;font:700 clamp(24px,4vw,36px)/1.4 "Songti SC","Noto Serif CJK SC",serif;margin:23px 0 5px}
h1 span{display:inline-block}
h2{font-size:19px;margin:0}
p{margin:7px 0 14px}
select,label{display:block}
select{width:100%;font:inherit;font-size:15px;color:var(--ink);background:white;min-height:44px;border:1px solid #647e83;border-radius:4px;padding:7px;margin-top:5px}
:focus-visible{outline:3px solid #8c410c;outline-offset:3px}
section{border-top:1px solid var(--rule);padding-top:18px;margin-top:22px}
output,b,strong{font-variant-numeric:tabular-nums}
.tools,.stats{display:grid;grid-template-columns:1fr 1fr;gap:14px}
.stats{grid-template-columns:repeat(3,1fr);margin:12px 0 6px}
.stats b{display:block;font-size:clamp(18px,3vw,27px)}
.pine{color:var(--pine)}.rust{color:var(--rust)}
#chart{width:100%;height:205px;display:block;cursor:crosshair}
#plot{position:relative;margin:26px 0 8px 47px}
#plot span{position:absolute;right:calc(100% + 7px);font:12px system-ui;color:var(--muted);transform:translateY(-50%);white-space:nowrap}
input{width:100%;height:32px;margin:0;accent-color:var(--pine);cursor:pointer}
button{color:var(--pine);font:inherit;font-size:14px;padding:6px 12px;min-height:42px;border:1px solid var(--pine);border-radius:4px;background:white;cursor:pointer}
button:hover{background:var(--soft)}
#note{margin-top:18px;background:#f6e9df;border-left:3px solid var(--rust);padding:12px 16px;font-size:15px}
#risk{margin-bottom:10px;color:var(--ink)}
#date{font-size:16px;font-weight:650}
svg path{vector-effect:non-scaling-stroke;fill:none}
@media(max-width:540px){main{padding:17px 14px 34px}.tools{grid-template-columns:1fr;gap:8px}.stats{gap:5px}.stats b{font-size:17px}.stats small{font-size:12px}h2{font-size:17px}#note{padding:12px}}
</style>
<main>
<nav><a href="RESULTS.md">← 查看报告</a><span>L-380　原油 LOF</span></nav>
<h1><span>高溢价时暂卖，</span><span>订单能成交吗？</span></h1>
<p>从 10 万元底仓开始。三天前溢价达到 3%，次日收盘卖出，信号消失后买回。切换成交量上限，比较模拟账户和一直持有。</p>
<div class="tools">
<label>原油基金<select id="fund"><option value="160723">嘉实原油 · 160723</option><option value="501018">南方原油 · 501018</option><option value="161129">易方达原油 · 161129</option></select></label>
<label>单日最多占全天成交量<select id="cap"><option value="1">1% · 分批成交</option><option value="10">10% · 分批成交</option><option value="100">100% · 仅作上限对照</option></select></label>
</div>
<div id="note"><strong id="headline"></strong><p id="risk"></p><button id="stress">查看这一天</button></div>
<section>
<div class="between"><h2>账户市值（万元）</h2><button id="reset">回到期末</button></div>
<p>拖动滑块查看每日收盘。原模拟假定订单能按收盘价全部成交。</p>
<output id="date"></output>
<div class="stats" aria-live="polite"><div class="pine"><small id="label"></small><b id="limited"></b></div><div class="rust"><small>原模拟 · 虚线</small><b id="raw"></b></div><div><small>一直持有</small><b id="hold"></b></div></div>
<div id="plot">
<svg id="chart" viewBox="0 0 1000 205" preserveAspectRatio="none" role="img" aria-label="按交易日绘制的三条账户市值曲线">
<path stroke="#c6d4d0" d="M0 0H1000 M0 102.5H1000 M0 205H1000"/>
<path id="original" stroke="#963620" stroke-dasharray="5 3" stroke-width="1.6"/>
<path id="base" stroke="#153446" stroke-width="1.4"/>
<path id="line" stroke="#075c50" stroke-width="1.9"/>
<path id="marker" stroke="#466175" stroke-width="1.6"/></svg>
<span style="top:0"></span><span style="top:102.5px"></span><span style="top:205px">0</span>
<input id="index" type="range" min="0" step="1" aria-label="查看交易日">
<div class="between"><small>2018-01-02</small><small>2026-11-27</small></div>
</div>
<p id="partial"></p><p>全天成交量只在事后可知，可能远高于收盘可成交量。限量模拟也不能证明可以成交。</p>
</section>
<section>
<h2>换一种决策，只跳过新买单</h2>
<p id="skip"></p>
<h2>六项均未过观察线</h2><p id="late"></p>
<p>每边成本 10 基点，现金零息。历史净值发布时间和实际竞价未逐日验证。图中金额按元取整后换算为万元。</p>
</section>
</main>
<script>
const data=__DATA__, $=key=>document.getElementById(key), last=data.dates.length-1
const number=v=>v.toLocaleString('zh-CN'), signed=v=>(v<0?'−':'+')+Math.abs(v).toFixed(3)+'%'
let f,cap
function inspect(i){
  $('index').value=i
  $('date').textContent=data.dates[i]
  $('index').setAttribute('aria-valuetext',data.dates[i])
  for(const id of ['limited','raw','hold'])$(id).textContent=(f[id==='limited'?cap:id][i]/10000).toFixed(2)
  $('marker').setAttribute('d','M'+(1000*i/last)+' 0V205')
}
function show(){
  f=data[$('fund').value];cap=$('cap').value
  const a=f.audit,m=a.max
  $('headline').textContent='原模拟有 '+a.overTotal+' 笔订单超过全天成交量'
  $('risk').textContent='占比最大的一笔在 '+m.day+'，要'+(m.side==='buy'?'买入':'卖出')+' '+number(m.amount)+' 份，全天成交 '+number(m.volume)+' 份，'+(m.ratio>1?'订单是全天成交量的 '+Number(m.ratio.toFixed(2))+' 倍。':'占比 '+(m.ratio*100).toFixed(1)+'%。')
  $('label').textContent='限量 '+cap+'%'
  $('partial').textContent='按 '+cap+'% 上限，累计有 '+a.caps[cap].partial+' 天因量不足未能一次完成。次日按最新持仓目标处理。'
  $('skip').textContent=f.a.n+' 个触发日跳过下一笔五日交易，平均避损 '+signed(f.a.gain)+'，2023 年起为 '+signed(f.after)+'。负值表示错过盈利。'
  $('late').textContent='暂卖原模拟的校正 p 为 '+f.p.toFixed(4)+'。如果再晚两天取得信号，期末比一直持有'+(f.late>0?'多 ':'少 ')+number(Math.round(Math.abs(f.late)))+' 元。此处只改变信号滞后，不限制成交量。'
  const max=Math.ceil(Math.max(...f.raw,...f.hold,...f['1'],...f['10'],...f['100'])/200000)*200000
  document.querySelectorAll('#plot span').forEach((e,i)=>e.textContent=max*(2-i)/20000)
  for(const [id,key] of [['original','raw'],['base','hold'],['line',cap]]){
    $(id).setAttribute('d','M'+f[key].map((v,i)=>(i*1000/last).toFixed(2)+' '+(205*(1-v/max)).toFixed(2)).join('L'))
  }
  inspect(+$('index').value)
}
$('index').max=last;$('index').value=last
$('fund').onchange=$('cap').onchange=show
$('reset').onclick=()=>inspect(last)
$('stress').onclick=()=>inspect(data.dates.indexOf(f.audit.max.day))
$('index').oninput=e=>inspect(+e.target.value)
$('chart').onclick=e=>{const rect=$('chart').getBoundingClientRect();inspect(Math.max(0,Math.min(last,Math.round((e.clientX-rect.left)/rect.width*last))))}
show()
</script></html>
