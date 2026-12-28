<!doctype html>
<html lang="zh-CN">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>美股宽基 · 收盘限价隔夜交易</title>
<style>
:root{--ink:#153446;--muted:#466175;--rule:#becdc9;--pine:#075c50;--rust:#963620;--soft:#e4eee8}
*{box-sizing:border-box}
body{margin:0;font:16px/1.58 system-ui,"PingFang SC","Microsoft YaHei",sans-serif;color:var(--ink);background:#f6f7f3}
main{max-width:930px;margin:auto;padding:26px 28px 52px}
a{color:var(--pine);text-underline-offset:4px}
nav,.between{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap}
nav,label,p,small{color:var(--muted);font-size:14px}
h1{font:700 clamp(24px,4vw,36px)/1.4 "Songti SC","Noto Serif CJK SC",serif;margin:23px 0 5px}
h1 span{display:inline-block}
h2{font-size:19px;margin:0}
p{margin:7px 0 14px}
select,label{display:block}
select{width:100%;font:inherit;font-size:15px;color:var(--ink);background:white;min-height:44px;border:1px solid #647e83;border-radius:4px;padding:7px;margin-top:5px}
:focus-visible{outline:3px solid #8c410c;outline-offset:3px}
section{border-top:1px solid var(--rule);padding-top:18px;margin-top:22px}
output,b,strong{font-variant-numeric:tabular-nums}
.controls{display:grid;grid-template-columns:1fr 1fr;gap:14px}
#summary{padding:14px 0;border-block:1px solid var(--rule);margin-top:18px}
#summary p{margin-bottom:0}
#mean{font-size:1.4rem;font-weight:700}
.loss{color:var(--rust)}
.gain{color:var(--pine)}
.row{display:grid;grid-template-columns:50px 48px 78px 1fr 78px;text-align:right;gap:12px;align-items:center;min-height:36px;font-size:15px;font-variant-numeric:tabular-nums}
.row>:first-child{text-align:left}
.row:nth-child(odd){background:#e8eeed}
.track{position:relative;height:100%;background:linear-gradient(to right,transparent calc(50% - .5px),#6d848f calc(50% - .5px) calc(50% + .5px),transparent calc(50% + .5px))}
.track i{position:absolute;top:calc(50% - 2px);height:4px;background:#85989d}
.track i:before,.track i:after{content:"";position:absolute;top:-3px;width:10px;height:10px;border-radius:50%}
.track i:before{top:2px;left:-5px;background:currentColor}
.track i:after{top:-8px;right:-5px;background:white;border:2px solid var(--ink)}
#scale{text-align:center;color:var(--muted)}
@media(max-width:580px){
 main{padding:18px 14px 30px}
 .row{grid-template-columns:34px 28px 55px 1fr 55px;gap:4px;font-size:13px}
 .controls{grid-template-columns:1fr;gap:6px}
}
</style>
<main>
<nav><a href="RESULTS.md">← 查看报告</a><span>L-373 · 海外市场</span></nav>
<h1>盘中跌了 1%，隔夜反弹够付交易费吗？</h1>
<p>开盘后以开盘价的 99% 挂收盘限价单，收盘价严格低于限价才买入，次日开盘卖出。四只基金在基础费用下都没能回本。</p>
<div class="controls">
<label>美股宽基 ETF<select id="fund">
<option value="SPY">SPY · 标普 500</option><option value="QQQ">QQQ · 纳斯达克 100</option>
<option value="IWM">IWM · 罗素 2000</option><option value="OEF">OEF · 标普 100</option>
</select></label>
<label>成交与费用假设<select id="mode">
<option value="net">收盘价买入 · 单边 5 基点</option><option value="double">收盘价买入 · 单边 10 基点</option><option value="atLimit">按限价买入 · 单边 5 基点</option>
</select></label>
</div>
<div id="summary" aria-live="polite">
<div class="between"><span id="gross"></span><output id="mean"></output></div>
<p id="basis"></p>
</div>
<h2 style="margin-top:20px">每个成交夜平均赚亏多少？</h2>
<p>空心点为收盘买入的毛收益，实心点为所选情景的净收益。中线为零，单位为基点，100 基点等于 1%。2026 年统计至 10 月。</p>
<div class="row"><span>年份</span><span>夜数</span><span>毛均</span><span id="scale">0</span><span>净均</span></div>
<div id="bars"></div>
<section><h2>10 万美元现金账户</h2><p id="account"></p>
<small>账户固定按收盘价买入，每边 5 基点，卖款等 3 个交易日再用。日线模拟无法验证实际竞价成交，历史结果仅供研究。</small></section>
</main>
<script>
const data=__DATA__
const el=id=>document.getElementById(id)
const fmt=x=>(x<0?'−':'+')+Math.abs(x).toFixed(2)
const color=x=>x<0?'loss':'gain'
function render(){
 const s=data[el('fund').value], mode=el('mode').value
 const f=s.periods.full, a=s.account, v=f[mode]
 el('gross').textContent='毛均 '+fmt(f.gross)+' 基点'
 el('mean').textContent='净均 '+fmt(v)+' 基点'
 el('mean').className=color(v)
 el('basis').textContent=f.days.toLocaleString('zh-CN')+' 个计划夜中，'+f.n.toLocaleString('zh-CN')+' 夜触发。未触发按零计算，每个计划夜净均 '+fmt(v*f.n/f.days)+' 基点。'
 const years=Object.entries(s.annual).reverse()
 const scale=Math.max(...years.flatMap(([,r])=>[Math.abs(r[mode]),Math.abs(r.gross)]))
 const pos=x=>50+40*x/scale
 el('bars').innerHTML=years.map(([y,r])=>{
   const x=r[mode]
   return '<div class="row"><span>'+y+'</span><span>'+r.n+'</span><span>'+fmt(r.gross)+'</span><div aria-hidden="true" class="track '+color(x)+'"><i style="left:'+pos(x)+'%;width:'+(pos(r.gross)-pos(x))+'%"></i></div><b class="'+color(x)+'">'+fmt(x)+'</b></div>'
 }).join('')
 el('account').textContent='共成交 '+a.trades+' 笔，因可用资金不足跳过 '+(f.n-a.trades)+' 笔。期末 '+Math.round(a.end).toLocaleString('zh-CN')+' 美元，年化 '+fmt(a.cagr)+'%，最大回撤 '+fmt(a.drawdown)+'%。'
}
el('fund').onchange=el('mode').onchange=render
render()
</script>
</html>
