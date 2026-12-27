<!doctype html>
<html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>逆回购的十分钟差额 · L-315</title>
<style>
*{box-sizing:border-box}body{margin:auto;max-width:940px;background:#faf9f5;color:#193c40;padding:28px 5% 64px;font:16px/1.65 system-ui,sans-serif;font-variant-numeric:tabular-nums}a{color:#105768}h1{font-size:clamp(23px,4vw,36px);line-height:1.3}label{display:inline-grid;font-size:14px;gap:4px;margin:0 10px 12px 0}select{font:inherit;border:1px solid #94a9a5;background:white;color:inherit;border-radius:5px;padding:8px;max-width:100%}strong{font-size:24px}section{background:white;border:1px solid #d2ddd7;padding:16px;margin:14px 0}svg{width:100%;display:block}small{color:#43595a}table{width:100%;border-collapse:collapse;font-size:15px}th,td{text-align:right;padding:6px 2px;border-bottom:1px solid #d2ddd7}th:first-child,td:first-child{text-align:left}h2{font-size:19px}#key{display:flex;justify-content:space-between;font-size:14px}#detail{border-left:4px solid #126659;padding-left:12px}
</style>
<a href="RESULTS.md">← 回测报告</a>　L-315
<h1>早十分钟出借，多拿多少利息？</h1>
<p>每天 10 万元做一天期逆回购。比较 14:55 与 15:05 两次模拟净息，正值表示早做多得。</p>
<label>市场<select id="market"><option value="H">沪市 204001</option><option value="S">深市 131810</option></select></label>
<label>成交情景<select id="mode"><option value="D">五分钟开价</option><option value="delayed">两边都晚五分钟</option><option value="slip">早方少拿 2 个基点</option><option value="low">早方最低对晚方最高</option></select></label>
<section><div id="sum" aria-live="polite"></div>
<svg viewBox="0 0 712 210" role="img" aria-label="按时间排列的逐日净息差，零线上方早做多得，零线下方早做少得"></svg>
<div id="key"><span>8 月 12 日</span><span>净息差（分）</span><span>12 月 22 日</span></div></section>
<label>查看交易日<select id="day"></select></label>
<div id="detail" aria-live="polite"></div>
<h2>当日五分钟开价对照</h2>
<table><thead><tr><th>起始时间</th><th>年利率</th><th>净息（元）</th></tr></thead><tbody></tbody></table>
<p><small>图中每柱为一天，青色多得，棕色少得，黑框标明选中日。点击柱或选择日期查明细。表格始终显示原始开价。按实际计息天数、365 天单利及每次 1 元佣金模拟。历史报价无法保证实际成交。</small></p>
<script>
const data=__DATA__
const el=id=>document.getElementById(id), days=Object.keys(data.H), chart=document.querySelector('svg')
const money=c=>(c>0?'+':'')+(c/100).toFixed(2)
days.forEach(d=>el('day').add(new Option(d,d)))
el('day').selectedIndex=days.length-1
function draw(){
 const group=data[el('market').value], k=el('mode').value, date=el('day').value, r=group[date]
 const xs=days.map(d=>group[d][k]), total=xs.reduce((a,b)=>a+b,0), scale=98/Math.max(1,...xs.map(Math.abs))
 el('sum').innerHTML='<strong>'+money(total)+' 元</strong>　89 天累计<br>早做多得 '+xs.filter(x=>x>0).length+' 天，少得 '+xs.filter(x=>x<0).length+' 天，持平 '+xs.filter(x=>x===0).length+' 天'
 chart.innerHTML='<path d="M0 105H712" stroke="#788983"/>'+xs.map((x,i)=>{
 const h=Math.max(1,Math.abs(x)*scale)
 return '<g data-i="'+i+'"><title>'+days[i]+'　'+x+' 分</title><rect x="'+(i*8+1)+'" y="'+(105-(x>0?h:0))+'" width="6" height="'+h+'" fill="'+(x>0?'#10695e':x<0?'#ac5025':'#788983')+'"/><rect x="'+(i*8)+'" y="1" width="8" height="208" fill="transparent" stroke="'+(date===days[i]?'#182322':'none')+'"/></g>'
 }).join('')
 el('detail').textContent=date+'　计息 '+r.n+' 天，差额 '+money(r[k])+' 元'
 document.querySelector('tbody').innerHTML=r.rates.map((q,i)=>'<tr><td>'+['13:00','14:45','14:55','15:00','15:05','15:15'][i]+'</td><td>'+(q/1000).toFixed(3)+'%</td><td>'+((Math.round(q*100000*r.n/365000)-100)/100).toFixed(2)+'</td></tr>').join('')
}
chart.addEventListener('click',e=>{const g=e.target.closest('g');if(g){el('day').selectedIndex=Number(g.dataset.i);draw()}})
document.querySelectorAll('select').forEach(s=>s.onchange=draw)
draw()
</script></html>
