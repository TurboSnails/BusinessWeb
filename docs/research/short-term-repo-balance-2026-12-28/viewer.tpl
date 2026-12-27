<!doctype html>
<html lang="zh-CN">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>把利息从选股收益里分出来 · L-330</title>
<style>
*{box-sizing:border-box}
body{background:#f6f5ee;color:#183638;margin:0;font:16px/1.6 system-ui,"PingFang SC",sans-serif;font-variant-numeric:tabular-nums}
main{max-width:920px;padding:24px clamp(16px,4vw,42px) 40px;margin:auto}
nav,header,.line,.keys{display:flex;justify-content:space-between;align-items:baseline;gap:10px;flex-wrap:wrap}
nav{border-bottom:2px solid;padding-bottom:10px;font-size:14px}
a{color:#075f5b;text-underline-offset:4px}
h1{font:700 clamp(24px,4vw,38px)/1.35 "Songti SC",serif;margin:22px 0 6px}
p{margin:5px 0 15px;color:#485d59;font-size:14px}
label{font-size:14px;display:block}
select{width:100%;color:inherit;background:#fffef8;font:inherit;border:1px solid #849693;border-radius:4px;padding:8px;margin-top:4px;min-height:44px}
:focus-visible{outline:3px solid #ad521e;outline-offset:3px}
#mode{max-width:100%;font-size:16px}
header{margin-top:14px}
#count{font-size:22px}
#strip{display:grid;grid-template-columns:repeat(23,1fr);gap:3px;margin:10px 0}
#strip i{height:16px;background:#ced5cf}
#strip .win{background:#006b62}
#strip .flip{background:repeating-linear-gradient(135deg,#b75629 0 4px,#e99a69 4px 6px)}
.keys{justify-content:flex-start;font-size:14px;gap:5px 18px}
.keys b:first-child{color:#006b62}
.keys b:nth-child(2){color:#a03e12}
section{margin:24px 0 12px;border-block:2px solid;padding:14px 0 8px}
.filters{display:grid;grid-template-columns:3fr 2fr;gap:12px}
.filters>*{min-width:0}
h2{font-size:18px;margin:18px 0 4px}
.line{padding:8px 0;border-top:1px solid #c9d0ca}
.line b{font:600 17px ui-monospace,monospace}
#total{font-size:18px;font-weight:700;border-color:#183638}
#total b{font-size:22px}
#note{color:#824021;margin:4px 0 8px}
@media(max-width:560px){.filters{grid-template-columns:1fr}header{gap:0}#strip{gap:2px}#strip i{height:12px}.keys{font-size:13px;gap:4px 10px}}
</style>
<main>
<nav><a href="RESULTS.md">← 回测报告</a><strong>L-330　沪市 GC001</strong></nav>
<h1>把利息从选股收益里分出来</h1>
<p>2022.11.14 — 2023.09.28　每格代表一个持过股票的账户。换一个现金基准，看看有多少账户还能跑赢。</p>
<label>比较方式<select id="mode">
<option value="mixed">股票闲钱 13 点做，纯现金 15 点做</option>
<option value="early">两边都在 13 点后做</option>
<option value="late">两边都在 15 点后做</option>
<option value="low">两边都取 13 点后首小时最低利率</option>
<option value="zero">股票闲钱 13 点做，纯现金不计息</option>
<option value="stock">两边都不计息</option>
</select></label>
<div aria-live="polite">
<header><strong id="count"></strong><span id="median"></span></header>
<div id="strip" aria-hidden="true"></div>
<div class="keys" id="keys"></div>
<p>橙色条纹表示当前比较跑赢，但双方都在 13 点后做就不再跑赢。按类别排列，未按收益大小排序。</p>
</div>
<section>
<div class="filters">
<label>按研究或结果筛选<select id="group"><option value="flip">仅看跑赢结论翻转的账户</option><option value="all">全部账户（含未持股）</option></select></label>
<label>查看原规则编号<select id="rule"></select></label>
</div>
<div aria-live="polite" id="ledger"></div>
</section>
<p>金额单位为元，按原账户逐日买卖重建现金。单日利息取整到分，累计不复投。利率用分时行情估算，实际成交可能有差异。不同规则有重复持仓。</p>
</main>
<script>
const {rows,titles}=__DATA__
const $=id=>document.getElementById(id)
const active=rows.filter(r=>r.orders)
const money=x=>(x<0?'−':x>0?'+':'')+Math.abs(x).toLocaleString('zh-CN',{minimumFractionDigits:2,maximumFractionDigits:2})
const key=r=>r.id+'-'+r.rule
const flips=r=>r.orders&&r[$('mode').value]>0&&r.early<=0
for(const [i,title] of Object.entries(titles))$('group').add(new Option('L-'+i+'　'+title,i))
function ledger(){
 const r=rows.find(r=>key(r)===$('rule').value),m=$('mode').value
 const a=m==='stock'?0:r['stock_'+(['zero','mixed'].includes(m)?'early':m)]
 const b=['zero','stock'].includes(m)?0:r['cash_'+(m==='mixed'?'late':m)]
 const lines=[['股票盈亏',r.stock],['加上闲钱净息',a],['减去纯现金净息',-b],['比纯现金多赚',r[m]]]
 $('ledger').innerHTML='<h2>'+titles[r.id]+'</h2><p>期初 '+money(r.initial).slice(1)+' 元　·　区间持仓 '+r.orders+' 笔</p>'+lines.map(([s,v],i)=>'<div class="line" '+(i===3?'id="total"':'')+'><span>'+(i===3&&v<0?'比纯现金少赚':s)+'</span><b>'+money(v)+'</b></div>').join('')+'<p id="note">双方都在 13 点后做，相对纯现金为 '+money(r.early)+' 元。</p>'
}
function options(){
 const prev=$('rule').value,g=$('group').value
 const shown=rows.filter(r=>g==='all'||(g==='flip'?flips(r):String(r.id)===g))
 $('rule').replaceChildren(...shown.map(r=>new Option('L-'+r.id+'　'+r.rule+(r.orders?'':'　未持股'),key(r))))
 if(shown.some(r=>key(r)===prev))$('rule').value=prev
 ledger()
}
function render(){
 const m=$('mode').value,values=active.map(r=>r[m]).sort((a,b)=>a-b)
 const n=values.filter(x=>x>0).length,f=active.filter(flips).length
 $('count').textContent=n+' / '+active.length+' 个账户跑赢'
 $('median').textContent='差额中位数 '+money(values[Math.floor(values.length/2)])+' 元'
 $('strip').innerHTML='<i class="win"></i>'.repeat(n-f)+'<i class="flip"></i>'.repeat(f)+'<i></i>'.repeat(active.length-n)
 $('keys').innerHTML='<b>两种都赢 '+(n-f)+'</b><b>翻转 '+f+'</b><span>当前未赢 '+(active.length-n)+'</span>'
 $('group').options[0].disabled=!f
 if(!f&&$('group').value==='flip')$('group').value='all'
 options()
}
$('mode').onchange=render
$('group').onchange=options
$('rule').onchange=ledger
render()
</script>
</html>
