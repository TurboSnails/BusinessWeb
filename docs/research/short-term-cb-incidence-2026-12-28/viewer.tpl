<!doctype html>
<html lang="zh-CN">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>十仓账户 · 值得为配债留钱吗？</title>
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
.controls{display:grid;grid-template-columns:1fr 1.5fr;gap:12px}
.comparison{padding:14px;margin:16px 0;background:var(--soft)}
.comparison p{margin:3px 0}
#net{font-size:25px;font-weight:700}
.negative{color:var(--rust)}
.positive{color:var(--pine)}
#grid{display:grid;grid-template-columns:repeat(20,1fr);gap:4px;margin:16px 0 14px}
#grid i{background:#c5d1d1;height:17px}
#grid i.hit,.swatch.hit{background:#a66819}
#grid i.paid,.swatch.paid{background:var(--pine)}
.swatch{display:inline-block;width:11px;height:11px;margin-right:8px;background:#c5d1d1}
.line{display:flex;justify-content:space-between;gap:10px;padding:5px 0;font-size:15px;align-items:center}
.line b{white-space:nowrap}
#years{margin-top:12px}
.row{display:grid;grid-template-columns:46px 1fr 6em 5em;gap:10px;align-items:center;text-align:right;font-size:15px;font-variant-numeric:tabular-nums;min-height:40px}
.row.active{background:var(--soft)}
.row>:first-child{text-align:left}
.track{height:24px;position:relative}
.track:before{content:'';position:absolute;inset:0 50% 0 auto;border-right:1px solid var(--ink)}
.track i{position:absolute;height:10px;top:7px;background:currentColor}
@media(max-width:540px){
main{padding:18px 14px 32px}
.controls{grid-template-columns:1fr;gap:6px}
.line,.row{font-size:14px}
.row{grid-template-columns:35px 1fr 4.6em 4.3em;gap:6px}
#grid{gap:3px}
}
</style>
<main>
<nav><a href="RESULTS.md">← 查看报告</a><span>L-375 · 可转债</span></nav>
<h1>持有十个仓位，值得给配债留 1,000 元吗？</h1>
<p>每年从年初股票池抽 10 个仓位，每仓预算 2 万元。股票持仓相同，比较专门留钱配债和让这笔钱计息的差别。</p>
<div class="controls">
<label>申购年份<select id="year"><option value="overall">四年等权</option><option>2019</option><option>2020</option><option>2021</option><option>2022</option></select></label>
<label>卖出及备用金假设<select id="mode"><option value="reserve">开盘卖出 · 15 基点 · 年息 2%</option><option value="cost">费用 65 基点 · 年息 4%</option><option value="discount">开盘价九折 · 15 基点 · 年息 2%</option></select></label>
</div>
<div class="comparison" aria-live="polite"><div class="between"><span>每户年均净差额</span><output id="net"></output></div>
<p id="gap"></p></div>
<section>
<h2>一年里有几户能配上？</h2>
<p>每格约代表 1% 的十仓组合。先看有无持仓遇到发行，再看是否持有至少 1,000 股且这千股能配足 1,000 元。</p>
<div id="grid" aria-hidden="true"></div>
<div class="line"><span><i class="swatch paid"></i>至少行权一次</span><b id="paid"></b></div>
<div class="line"><span><i class="swatch hit"></i>碰上发行，未达到门槛</span><b id="missed"></b></div>
<div class="line"><span><i class="swatch"></i>没有遇到发行</span><b id="none"></b></div>
<p id="note"></p>
</section>
<section>
<h2>每年能否跑赢计息？</h2>
<div class="row"><span>年份</span><span style="text-align:center">零线</span><span>差额（元）</span><span>落后占比</span></div>
<div id="years"></div>
<p>差额和落后占比按组合数加权。错过利息也会落后。每年超过半数的账户没有行权。</p>
</section>
<section>
<h2>如果缴款时恰好有钱</h2>
<p id="flex"></p>
<small>这是历史模拟。未计股票自身涨跌，未验证个人额度、实际成交或临时筹款能力。<a href="../short-term-cb-entitlement-2026-12-28/RESULTS.md">查看已持千股的单次配债研究</a></small>
</section>
</main>
<script>
const {series,bounds}=__DATA__
const el=id=>document.getElementById(id)
const money=v=>(v<0?'−':'+')+Math.abs(v).toFixed(2)
const pct=v=>(v*100).toFixed(2)+'%'
const tone=v=>v<0?'negative':'positive'
const avg=a=>(a[0]+a[1])/2
function update(){
 const y=el('year').value,m=el('mode').value
 const s=series[y],v=bounds[y][m],net=avg(v.net)
 el('net').textContent=money(net)+' 元'
 el('net').className=tone(net)
 el('gap').textContent=pct(avg(v.loss))+' 的组合落后于计息。每户差额中位数为 '+money(s[m].median)+' 元。'
 el('grid').innerHTML=Array.from({length:100},(_,i)=>'<i class="'+(i<Math.round(100*s.qualify)?'paid':i<Math.round(100*s.encounter)?'hit':'')+'"></i>').join('')
 el('paid').textContent=pct(s.qualify)
 el('missed').textContent=pct(s.encounter-s.qualify)
 el('none').textContent=pct(1-s.encounter)
 el('note').textContent='按年初全部股数计算，够配千元的组合占 '+pct(s.actual)+'。此处只核对资格，不计入策略收益。'
 el('years').innerHTML=['2019','2020','2021','2022'].map(k=>{
  const r=bounds[k][m],a=avg(r.net),width=Math.abs(a)*50/30
  return '<div class="row '+(k===y?'active':'')+'"><span>'+k+'</span><div class="track"><i class="'+tone(a)+'" style="left:'+(a<0?50-width:50)+'%;width:'+width+'%"></i></div><b class="'+tone(a)+'">'+money(a)+'</b><span>'+pct(avg(r.loss))+'</span></div>'
 }).join('')
 el('flex').textContent='无须常备现金，每次都能足额缴款，仅按实际占款天数扣息，平均每户每年 '+money(s.flexExact)+' 元。此参照固定按开盘卖出、15 基点费用和 2% 年息计算。'
}
el('year').onchange=el('mode').onchange=update
update()
</script>
</html>
