<!doctype html>
<html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>金银夜盘与日盘尾段 · L-328</title>
<style>
*{box-sizing:border-box}body{font:16px/1.6 system-ui,sans-serif;color:#1d353c;font-variant-numeric:tabular-nums;max-width:880px;background:#f5f6f4;margin:auto;padding:24px 4% 52px}
header,.controls{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap}a{color:#146482}h1{font-size:clamp(23px,4vw,34px);line-height:1.35;margin:26px 0 8px}p{margin:8px 0 18px}
label,small,footer{font-size:14px;color:#47636a}select{display:block;padding:9px 6px;font:inherit;width:100%;border:1px solid #a4bdb8;border-radius:5px;color:#183942;background:white}
label{flex:1 1 147px}.controls label:last-child{flex-basis:194px}
section{background:white;margin:20px 0;padding:20px}
.duo,.pair{display:grid;grid-template-columns:1fr 1fr;gap:14px}
.duo>div{padding:10px 0;border-top:3px solid var(--ink);color:var(--ink)}
b{display:block;font-size:clamp(23px,4vw,32px);line-height:1.3}
.au{--ink:#895313}.ag{--ink:#205d85}
h2{font-size:17px;margin:22px 0 6px}
.row{display:grid;grid-template-columns:85px 1fr 72px;gap:10px;align-items:center;padding:7px 0;border-bottom:1px solid #e4ebe8;font-size:14px}
.pair{gap:0;grid-template-columns:1fr}.pair span{font-size:14px;line-height:1.35;text-align:right;color:var(--ink)}
.chart{position:relative;padding:2px 0;background:linear-gradient(to right,transparent calc(50% - 1px),#93a29f calc(50% - 1px) 50%,transparent 50%)}
i{display:block;margin:3px 0;height:10px;position:relative;background:var(--ink);left:var(--x);width:var(--w)}
#detail{background:#eef4f1;margin:10px 0 0;padding:12px;font-size:14px}
select:focus-visible{outline:3px solid #93451d}
@media(max-width:560px){body{padding-top:14px}section{padding:12px}.row{grid-template-columns:72px 1fr 60px;gap:5px}.duo{gap:8px}.duo>div{font-size:14px}small{font-size:13px}}
</style>
<header><a href="RESULTS.md">← 回测报告</a><small>L-328 · 上期所</small></header>
<h1>日盘做一手，看金还是看银？</h1>
<p>对比黄金和白银从夜盘 21:00 到 21:30 的涨跌，模拟下一交易日日盘 14:30 开仓、14:50 平仓。只改变信号来源，交易品种由你选择。</p>
<div class="controls">
<label>交易品种<select id="market"><option value="AU">沪金 · AU</option><option value="AG">沪银 · AG</option></select></label>
<label>下单方向<select id="rule"><option value="T">跟随夜盘</option><option value="R">反向交易</option></select></label>
<label>样本范围<select id="period"><option value="all">全期</option><option value="pre">2016 至 2020 年</option><option value="post">2021 年起</option><option value="strict">日档严格吻合</option><option value="monday">周五夜盘到周一</option><option value="rest">其余星期</option><option value="different">金银夜盘反向</option></select></label>
</div>
<section>
<div id="metrics" class="duo" aria-live="polite"></div>
<small>每行上方为黄金信号，下方为白银信号。中线为零，向左亏损，向右盈利。单位为基点，1 基点等于 0.01%。</small>
<h2>从毛收益到扣费后</h2>
<div id="chart"></div>
<p id="detail"></p>
<h2>按年查看净均值</h2>
<div id="years"></div>
</section>
<footer>2016 年初至 2025 年 6 月底。信号日按入场名义金额计算，平盘和不满足成交量条件时跳过，两列样本可能不同。各图单独缩放。晚五分钟指进出都推迟，最差价按五分钟段内对交易方向最不利的价格估算。夜盘和日盘之间没有持仓。</footer>
<script>
const data=__DATA__,el=id=>document.getElementById(id),fmt=v=>v==null?'—':(v>0?'+':'')+v.toFixed(3)
function chart(id,rows){
 const scale=48/Math.max(.001,...rows.flatMap(row=>row.slice(1).map(x=>Math.abs(x??0))))
 el(id).innerHTML=rows.map(([title,a,b])=>'<div class="row"><span>'+title+'</span><div class="chart">'+[a,b].map((v,i)=>'<i class="'+(i?'ag':'au')+'" style="--x:'+(50+Math.min(0,v??0)*scale)+'%;--w:'+Math.abs(v??0)*scale+'%"></i>').join('')+'</div><div class="pair"><span class="au" aria-label="黄金信号 '+fmt(a)+'">'+fmt(a)+'</span><span class="ag" aria-label="白银信号 '+fmt(b)+'">'+fmt(b)+'</span></div></div>').join('')
}
function render(){
 const m=el('market').value,period=el('period').value
 const rows=['AU','AG'].map(src=>data[m+'_'+(src===m?'S':'X')+el('rule').value][period])
 el('metrics').innerHTML=rows.map((r,i)=>'<div class="'+(i?'ag':'au')+'">'+(i?'白银':'黄金')+'信号 · 净均<b>'+fmt(r.means.net)+'</b><small>'+r.n.toLocaleString('zh-CN')+' 个信号日</small></div>').join('')
 const names={gross:'毛收益',feeOnly:'仅手续费',net:'再扣滑点',double:'双倍成本',late:'晚五分钟',worst:'最差价'}
 chart('chart',Object.entries(names).map(([k,t])=>[t,...rows.map(r=>r.means[k])]))
 const years=[...new Set(rows.flatMap(r=>Object.keys(r.years)))].sort()
 chart('years',years.map(y=>[y,...rows.map(r=>r.years[y]?.[1])]))
 el('detail').textContent='各去掉最赚钱的十天，黄金信号净均 '+fmt(rows[0].trim)+'，白银信号净均 '+fmt(rows[1].trim)+' 基点。'+(m==='AU'?'黄金每跳按历史规定从 0.05 元调至 0.02 元。':'白银每跳按每千克 1 元计算。')+(rows.some(r=>r.blocked)?'有疑似封板时段，无法确认成交。':'')
}
for(const s of document.querySelectorAll('select'))s.onchange=render
render()
</script>
</html>
