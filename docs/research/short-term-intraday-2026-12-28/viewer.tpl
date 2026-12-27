<!doctype html>
<html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>早盘与尾盘 · L-327</title>
<style>
*{box-sizing:border-box}body{font:16px/1.6 system-ui,sans-serif;color:#1d353c;font-variant-numeric:tabular-nums;max-width:890px;background:#f5f6f4;margin:auto;padding:24px 4% 52px}
header,.heading{display:flex;justify-content:space-between;align-items:center}a{color:#146482}h1{font-size:clamp(22px,4vw,33px);line-height:1.35;margin:28px 0 8px}p{margin:8px 0 18px}
#controls{display:flex;flex-wrap:wrap;gap:14px}label,small,footer,.heading{font-size:14px;color:#47636a}select{display:block;padding:9px 6px;font:inherit;width:100%;border:1px solid #a4bdb8;border-radius:5px;color:#183942;background:white}
label{flex:1 1 220px}section{background:white;border-top:3px solid #086b60;margin:22px 0;padding:18px}
#metrics{display:grid;grid-template-columns:repeat(4,1fr);gap:10px;margin-bottom:17px}b{display:block;font-size:20px}
.row{display:grid;align-items:center;width:100%;grid-template-columns:48px 1fr 81px;gap:8px;font:inherit;font-size:15px;color:inherit;border:0;border-bottom:1px solid #e2eae7;background:transparent;text-align:right;cursor:pointer;padding:7px 3px}
.row span:first-child{text-align:left}.row:hover,.row[aria-pressed=true]{background:#edf6f3}.band{height:16px;position:relative;background:linear-gradient(to right,transparent 34.7%,#b9c9c6 34.7% 35%,transparent 35%)}
.band i{position:absolute;left:var(--x);width:var(--w);height:11px;top:3px;background:#08766d}.band i.neg{background:#ac4e2c}.band em{position:absolute;height:16px;border-left:2px solid #2c3a55;left:var(--base)}
#detail{padding:12px 14px;background:#edf6f3;margin:18px 0 0;font-size:15px}button:focus-visible,select:focus-visible{outline:3px solid #a95029}
@media(max-width:600px){section{padding:12px}#metrics{grid-template-columns:1fr 1fr}body{padding-top:15px}.row{grid-template-columns:39px 1fr 65px;font-size:14px}.heading{font-size:12px}}
#controls label{flex-basis:165px}
.row,.heading{display:grid;grid-template-columns:86px 1fr 72px;gap:8px;cursor:default}
.heading{padding:0 3px}.heading span:nth-child(2){text-align:center}.heading span:last-child{text-align:right}
.band{background:linear-gradient(to right,transparent calc(50% - 1px),#afbfbb calc(50% - 1px) 50%,transparent 50%)}
h2{font-size:17px;margin:24px 0 6px}
#warning{color:#8c381a;border-left:3px solid;padding-left:12px}
</style>
<header><a href="RESULTS.md">← 回测报告</a><small>L-327 · 股指期货</small></header>
<h1>早盘走强，尾盘还会涨吗？</h1>
<p>从昨收到上午十点判断方向，模拟 14:30 开仓、14:50 平仓。每次一手，收益按入场名义金额折算。图中 1 基点为 0.01%。</p>
<div id="controls">
<label>合约<select id="market"><option value="IF">沪深 300 · IF</option><option value="IC">中证 500 · IC</option></select></label>
<label>交易方向与早盘幅度<select id="rule"><option value="T">顺势 · 全部</option><option value="TS">顺势 · 至少 1%</option><option value="R">反转 · 全部</option><option value="RS">反转 · 至少 1%</option></select></label>
<label>平今手续费调整<select id="period"><option value="all">全期</option><option value="pre">降费前</option><option value="post">降费后</option></select></label>
</div>
<section aria-label="二十分钟交易回测">
<div id="metrics" aria-live="polite"></div>
<div class="heading"><span>每个信号日均值</span><span>零线</span><span>基点</span></div>
<div id="chart"></div>
<p id="detail" aria-live="polite"></p>
<p id="warning"></p>
<h2>每年净均值</h2>
<div class="heading"><span>年份与天数</span><span>零线</span><span>基点</span></div>
<div id="years"></div>
</section>
<footer>样本期为 2019 年 4 月 22 日至 2025 年 6 月 30 日，2023 年 3 月 20 日起降费。两图分别按各自最大绝对值缩放。段均价按成交额与手数估算，最差价假设两次都在各自五分钟内按最不利价格成交。各时段均含未开仓的零收益信号，分段结果仅用于核查稳定性。</footer>
<script>
const data=__DATA__,el=id=>document.getElementById(id),fmt=v=>(v>0?'+':'')+v.toFixed(3)
function plot(id,rows){
 const scale=48/Math.max(...rows.map(r=>Math.abs(r[1])),0.001)
 el(id).innerHTML=rows.map(([name,v])=>'<div class="row"><span>'+name+'</span><span class="band" style="--x:'+(50+Math.min(v,0)*scale)+'%;--w:'+Math.abs(v)*scale+'%"><i class="'+(v<0?'neg':'')+'"></i></span><span>'+fmt(v)+'</span></div>').join('')
}
function render(){
 const r=data[el('market').value+'_'+el('rule').value][el('period').value],m=r.means
 el('metrics').innerHTML=[['开仓 / 信号日',r.fills+' / '+r.n],['净均 · 基点',fmt(m.net)],['去最佳日 · 基点',fmt(r.trim)],['总净利 · 元',Math.round(r.pnl).toLocaleString('zh-CN')]].map(([k,v])=>'<div><small>'+k+'</small><b>'+v+'</b></div>').join('')
 plot('chart',[['毛收益',m.gross],['仅扣手续费',m.feeOnly],['再扣滑点',m.net],['双倍成本',m.double],['晚五分钟',m.late],['段均价',m.avg],['最差价',m.worst]])
 plot('years',Object.entries(r.years).map(([year,[n,v]])=>[year+' · '+n,v]))
 el('detail').textContent='按基点计，最佳日为 '+r.top.replace(/(\d{4})(\d{2})(\d{2})/,'$1-$2-$3')+'，'+r.code+' 净收益 '+fmt(r.best)+' 基点。去掉这一天后，均值从 '+fmt(m.net)+' 变为 '+fmt(r.trim)+' 基点。'
 el('warning').hidden=!(r.blocked+r.lateBlocked)
 el('warning').textContent='平仓接近涨跌停，原时段有 '+r.blocked+' 天、延后有 '+r.lateBlocked+' 天无法确认能否退出。图中保留报价模拟。'
}
for(const s of document.querySelectorAll('select'))s.onchange=render
render()
</script>
</html>
