<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>开盘卖出的差额能留住多少 · L-284</title>
<style>
*{box-sizing:border-box}body{margin:auto;max-width:870px;padding:20px 14px 40px;font:16px/1.65 system-ui;color:#20364b;background:#f1f5f6;font-variant-numeric:tabular-nums}header,nav{display:flex;align-items:center;gap:10px;flex-wrap:wrap}header{justify-content:space-between}section{margin-top:18px;padding:18px;background:white;border-radius:14px}h1,h2,p{margin:4px 0 10px}h1{font-size:clamp(24px,4vw,32px)}h2{font-size:19px}select,button{font:inherit;color:inherit;background:white;border:1px solid #9bb1bf;border-radius:8px;padding:6px 8px;max-width:100%}input,svg{display:block;width:100%;accent-color:#086b68}input{margin:12px 0}a{color:#08666c}#money{font-size:24px;display:block;margin-top:12px}small{color:#496275}summary{cursor:pointer;color:#006764}#witness{overflow-wrap:anywhere}table{width:100%;border-collapse:collapse;margin:12px 0}td,th{text-align:right;border-bottom:1px solid #dfe8eb;padding:6px 0}td:first-child,th:first-child{text-align:left}@media(max-width:440px){table{font-size:14px}section{padding:13px}}
</style>
<header><small>低溢价转债 · 成交审计 L-284</small><a href="RESULTS.md">返回报告</a></header>
<h1>开盘卖出，差额能留住多少？</h1>
<p>固定月本金 100 万元。以下是暂时卖出比继续持有多赚或少赚的钱，已扣单边 0.15% 费用。</p>
<section><h2>成交价偏离开收盘价</h2>
<nav><select id="stage" aria-label="时期"><option value="all">全期 · 280 笔</option><option value="new">新规后 · 24 笔</option></select><select id="side" aria-label="额外滑点"><option value="both">卖低且买高</option><option value="sell">仅卖低</option></select></nav>
<b id="money"></b><div id="hint"></div>
<svg id="plot" viewBox="0 0 620 205" role="img" aria-label="滑点与累计差额的关系"></svg>
<input id="cost" type="range" min="0" max="200" value="50" aria-label="每侧额外基点">
<p id="status"></p><small>滑动查看额外价格偏差。1 基点等于 0.01%。一旦买不回，该券空仓到下月结算，曲线可能跳升。</small>
<h2 style="margin-top:18px">漏单的最坏组合</h2>
<div id="risks"></div><details><summary>查看使差额首次转负的漏单</summary><div id="witness"></div></details><small>按事后最不利顺序选取，两类风险分开计算。实际漏单未必发生在这些日期。</small></section>
<section><h2>逐笔看分时价格</h2><nav><select id="scale" aria-label="分时长度"><option value="60">60 分钟</option><option value="15">15 分钟</option><option value="5">5 分钟</option></select><select id="deal" aria-label="操作券日"></select></nav>
<p id="sample"></p><div id="table"></div><small id="flag"></small><p><small>此处独立显示有分时记录且通过核验的交易。只替换本笔价格，未重算后续持仓。日线和分时均无法证明排队成交。</small></p></section>
<script>
const [P,T]=DATAHERE
const el=id=>document.getElementById(id),fmt=x=>x.toLocaleString('zh-CN',{maximumFractionDigits:2}),lab=x=>x.slice(0,10)+' · '+x.slice(11)
function draw(){
 const p=P[el('stage').value],a=p[el('side').value],b=+el('cost').value,[v,n,m]=a[b],f=a.findIndex(z=>z[0]<=0)
 el('money').textContent=(v<0?'少赚 ':'多赚 ')+fmt(Math.abs(v))+' 元'
 el('money').style.color=v<0?'#a84327':'#086b68'
 el('hint').textContent='每侧偏差 '+b+' 基点，卖出 '+n+' 笔，未补 '+m+' 笔'
 el('status').textContent='首次转负发生在 '+f+' 基点，差额 '+fmt(a[f][0])+' 元。'
 const hi=Math.max(...a.map(z=>z[0])),lo=Math.min(...a.map(z=>z[0])),x=i=>12+596*i/200,y=u=>12+155*(hi-u)/(hi-lo)
 el('plot').innerHTML='<path d="M12 '+y(0)+' H608" stroke="#9baeb9"/><path d="M'+x(f)+' 10V171" stroke-dasharray="5 4" stroke="#ae583a"/><polyline fill="none" stroke-width="3" stroke="#086b68" points="'+a.map(([u],j)=>x(j)+','+y(u)).join(' ')+'"/><circle fill="#b3522b" r="6" cx="'+x(b)+'" cy="'+y(v)+'"/><g fill="#405a70" font-size="18"><text x="12" y="196">0</text><text x="'+(x(f)-12)+'" y="196">'+f+'</text><text x="528" y="196">200 基点</text></g>'
 const tags={skip:'漏卖',miss:'漏补'}
 el('risks').innerHTML=Object.keys(tags).map(k=>tags[k]+' '+p[k][0]+' 笔，差额 '+fmt(p[k][1])+' 元').join('<br>')
 el('witness').innerHTML=Object.keys(tags).map(k=>'<p><b>'+tags[k]+'</b><br>'+p[k][2].map(lab).join('<br>')+'</p>').join('')
}
function fill(){
 const rows=T[el('scale').value]
 el('deal').innerHTML=rows.map(([d],i)=>'<option value="'+i+'">'+lab(d)+'</option>').join('')
 const focus=rows.findIndex(r=>r[0]==='2022-11-18-113649')
 el('deal').selectedIndex=Math.max(0,focus);readDeal()
}
function readDeal(){
 const rows=T[el('scale').value],[d,n,a,b,c,e,v,w,u,t,h,j]=rows[+el('deal').value]
 el('sample').textContent=rows.length+' 笔可比，当前持有 '+n+' 张。'
 el('table').innerHTML='<table><tr><th>情形</th><th>卖价</th><th>补价</th><th>差额（元）</th></tr>'+[['原单',a,e,v,h],['卖晚',b,e,w,h],['补早',a,c,u,j],['两端',b,c,t,j]].map(([label,o,i,z,s])=>'<tr><td>'+label+'</td><td>'+o/1000+'</td><td>'+(s==='blocked'?'未补':i/1000)+'</td><td>'+fmt(z)+'</td></tr>').join('')+'</table>'
 el('flag').textContent='卖晚用第二段首价，补早用最后一段首价。'+(h==='blocked'?'原单收盘未补回，差额计至下次结算。':'')
}
for(const k of ['stage','side','cost'])el(k).oninput=draw
el('scale').oninput=fill;el('deal').oninput=readDeal;fill();draw()
</script></html>
