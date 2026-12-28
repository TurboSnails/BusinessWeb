<!doctype html>
<html lang="zh-CN">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>日经 ETF · 删除一段行情后</title>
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
.tools,.stats{display:grid;gap:16px;grid-template-columns:1.4fr 1fr}
.stats{grid-template-columns:repeat(3,1fr);margin:14px 0}
.stats b{display:block;font-size:clamp(18px,3vw,26px);color:var(--pine)}
#date{display:block;font-size:16px;font-weight:650}
#chart{width:100%;display:block;height:180px;cursor:crosshair}
#plot{position:relative;margin:18px 0 5px 44px}
#plot span{font-variant-numeric:tabular-nums;position:absolute;color:var(--muted);font-size:12px;right:calc(100% + 6px);transform:translateY(-50%)}
input{width:100%;accent-color:var(--pine);height:32px;margin:0;cursor:pointer}
button{font:inherit;font-size:14px;padding:7px 12px;min-height:42px;background:white;border:1px solid var(--pine);color:var(--pine);cursor:pointer;border-radius:4px}
button:hover{background:var(--soft)}
.insight{background:var(--soft);padding:13px 16px;color:var(--ink);font-size:15px}
@media(max-width:540px){main{padding:17px 14px 32px}.tools{grid-template-columns:1fr}.stats{gap:6px}.stats small{font-size:12px}.stats b{font-size:16px}.tools{gap:8px}h2{font-size:17px}}
</style>
<main>
<nav><a href="RESULTS.md">← 查看报告</a><span>L-379　日经 225</span></nav>
<h1><span>少了这段行情，</span><span>还能避开多少损失？</span></h1>
<p>三天前溢价达到 3% 就跳过下一笔五日交易。试着删除一段行情，看剩余触发日平均少亏多少。正值表示跳过更好。</p>
<div class="tools">
<label>日经 225 ETF<select id="fund"><option value="513880">华安 · 513880</option><option value="159866">工银大和 · 159866</option><option value="513520">华夏野村 · 513520</option><option value="513000">易方达 · 513000</option></select></label>
<label>删除区间<select id="width"><option value="20">连续 20 个交易日</option><option value="1">单个交易日</option></select></label>
</div>
<section>
<div class="between"><h2>剩余交易的平均避损</h2><button id="reset">定位最低点</button></div>
<div class="stats"><div><small>完整样本</small><b id="all"></b></div><div><small>删除后</small><b id="left"></b></div><div><small>删除后免成本</small><b id="free"></b></div></div>
<div id="plot"><svg id="chart" viewBox="0 0 1000 180" preserveAspectRatio="none" role="img" aria-label="不同删除起点下的剩余平均避损，横轴为交易日，虚线为完整样本">
<path stroke="#c6d4d0" fill="none" d="M0 0H1000 M0 90H1000 M0 180H1000"/>
<path id="ref" stroke="#526679" stroke-dasharray="6 6"/>
<path id="line" stroke="#075c50" stroke-width="1.7" fill="none" vector-effect="non-scaling-stroke"/>
<path id="mark" stroke="#963620" stroke-width="1.6" vector-effect="non-scaling-stroke"/></svg>
<span style="top:0"></span><span style="top:90px"></span><span style="top:180px"></span>
<input type="range" min="0" step="1" id="index" aria-label="删除区间起始日">
<div class="between"><small id="first"></small><small id="last"></small></div></div>
<p>横轴为删除起点。拖动滑块查看，虚线为完整样本。</p>
<div class="insight" aria-live="polite"><output id="date"></output><div id="summary"></div></div>
</section>
<section>
<h2>同一时段，另外三只也跌了吗？</h2>
<p id="matched"></p>
<div class="stats"><div><small>本只避损</small><b id="own"></b></div><div><small>另三只平均</small><b id="other"></b></div><div><small>本只减同类</small><b id="relative"></b></div></div>
<h2>换六个起点比较</h2><p id="compare"></p>
<p>数据截至 2026-11-27。重叠交易的均值不能相加。删除区间用于事后复核，实盘无法预知。四只共用同一行情，均待独立验证。</p>
</section>
</main>
<script>
const data=__DATA__, $=id=>document.getElementById(id), fmt=v=>(v<0?'−':'+')+Math.abs(v).toFixed(3)+'%'
let series,f,width,y
function inspect(i){
  const [n,gain,free,diff]=series.curve[i],x=1000*i/(series.curve.length-1)
  $('index').value=i
  $('left').textContent=fmt(gain)
  $('free').textContent=fmt(free)
  $('mark').setAttribute('d','M'+x+' 0V180')
  const range=data.dates[i]+(width===1?'':' 至 '+data.dates[i+width-1])
  $('index').setAttribute('aria-valuetext',range+'，剩余平均避损 '+fmt(gain))
  $('date').textContent='删除 '+range
  $('summary').textContent=(i===series.minimum?'这是剩余平均避损最低的区间。':'')+'去掉 '+(f.n-n)+' 个触发日，剩 '+n+' 个。与未触发日的避损相差 '+diff.toFixed(3)+' 个百分点。'
}
function init(){
  f=data[$('fund').value];width=Number($('width').value);series=f[width]
  const rows=series.curve,last=rows.length-1,values=rows.map(v=>v[1])
  $('all').textContent=fmt(f.gain)
  const top=Math.ceil(Math.max(...values)*10)/10,bottom=Math.floor(Math.min(...values)*10)/10
  y=v=>180*(top-v)/(top-bottom)
  document.querySelectorAll('#plot span').forEach((e,i)=>e.textContent=(top-i*(top-bottom)/2).toFixed(2)+'%')
  $('ref').setAttribute('d','M0 '+y(f.gain)+'H1000')
  $('line').setAttribute('d','M'+values.map((v,i)=>(1000*i/last).toFixed(2)+' '+y(v).toFixed(2)).join('L'))
  $('index').max=last
  $('first').textContent=data.dates[0];$('last').textContent=data.dates[last]
  $('matched').textContent='完整样本中，取本只触发且四只都按期成交的 '+f.peers.n+' 个计划日。以下均免交易成本。'
  for(const k of ['own','other','relative'])$(k).textContent=fmt(f.peers[k])
  $('compare').textContent='剔除影响最大的区间后，过滤账户有 '+series.wins+' 个起点胜过每次照买。完整样本中，有 '+f.notice+' 个胜过按公告过滤，'+f.hold+' 个胜过一直持有。'
  inspect(series.minimum)
}
$('fund').onchange=$('width').onchange=init
$('reset').onclick=()=>inspect(series.minimum)
$('index').oninput=e=>inspect(+e.target.value)
$('chart').onclick=e=>{const box=$('chart').getBoundingClientRect();inspect(Math.round((e.clientX-box.left)/box.width*(series.curve.length-1)))}
init()
</script></html>
