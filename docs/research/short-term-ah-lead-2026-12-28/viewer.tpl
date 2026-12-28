<!doctype html>
<html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>沪港涨幅分歧 · L-341</title>
<style>
*{box-sizing:border-box}body{font:16px/1.65 system-ui,sans-serif;font-variant-numeric:tabular-nums;margin:auto;padding:24px 5% 60px;max-width:900px;background:#f6f7f5;color:#183a40}header{display:flex;justify-content:space-between}a{color:#146482}h1 span{display:inline-block}h1{font-size:clamp(22px,4.4vw,34px);line-height:1.35;margin-bottom:6px}p{margin:8px 0 18px}#grid{display:grid;grid-template-columns:auto repeat(2,minmax(0,1fr));align-items:center;gap:9px;text-align:center;font-size:15px}#grid span{text-align:left}button,select{font:inherit;color:inherit;background:white;padding:9px 5px;border:1px solid #b7cbc8;border-radius:6px;cursor:pointer}button[aria-pressed=true]{outline:2px solid #076450;background:#dbf1e7}button small{display:block}small,footer{color:#486267;font-size:14px}section{margin:22px 0;background:white;border-top:3px solid #15645a;padding:18px}h2{font-size:20px;margin:0 0 9px}#stats{display:flex;justify-content:space-between;gap:6px;margin:14px 0;flex-wrap:wrap}#stats b{display:block;font-size:19px}svg{display:block;width:100%;background:#f6f7f5}#caption{display:flex;justify-content:space-between}#timing{font-size:15px;padding:10px 12px;background:#eef5ef;border-left:3px solid #15645a}#cash{border-top:1px solid #ccdbd9;padding-top:10px;margin-bottom:0}select{max-width:100%;font-size:14px}#note{margin:8px 0;display:block}label{font-size:14px}button:focus-visible,select:focus-visible{outline:3px solid #b26324}
@media(max-width:580px){#grid{gap:6px;font-size:13px}#grid span{max-width:7em}button{padding:9px 0}button small{font-size:12px}section{padding:12px}#stats{display:grid;grid-template-columns:1fr 1fr}body{padding:18px 4% 50px}}
#grid{grid-template-columns:repeat(2,minmax(0,1fr));margin:18px 0}
#grid button{font-variant-numeric:tabular-nums;padding:8px 1px}
#grid button[aria-pressed=true]{background:#144e49;color:white;border-color:#144e49}
#grid button[aria-pressed=true] small{color:#d4f4eb}
#evidence{font-size:15px;background:#e6eeee;padding:12px 14px;border-radius:6px;margin-top:16px}
@media(max-width:365px){#grid{font-size:12px;gap:4px}#grid small{font-size:12px}}
#flow{margin:12px 0 0}
#flow div{display:flex;justify-content:space-between;gap:12px;padding:7px 0;border-bottom:1px solid #d1dcd9}
#flow span{font-size:14px}
#flow b{white-space:nowrap}
@media(max-width:580px){#grid button b{font-size:15px}}
#compare{margin:24px 0 0;border-top:1px solid #ced9d6;padding-top:10px}
.pair{display:grid;grid-template-columns:10.5ch 1fr 7.5ch;white-space:nowrap;gap:8px;align-items:center;font:13px/2 ui-monospace,monospace}
.pair b{text-align:right}
.track{background:linear-gradient(90deg,transparent 49.5%,#738681 49.5% 50.5%,transparent 50.5%)}
.track i{height:10px;display:block}
table{width:100%;font-size:14px;border-collapse:collapse;margin:10px auto}
td,th{padding:8px 2px;border-bottom:1px solid #d1dcd9;text-align:right}
td:first-child,th:first-child{text-align:left}
td .track{height:7px;margin-top:3px}
td .track i{height:7px}
@media(max-width:520px){td,th{font-size:12px;padding:6px 1px}th:last-child{width:30%}#flow span{font-size:13px}}
#timing{display:grid;grid-template-columns:repeat(4,1fr);gap:12px;font-size:17px}
#timing small{display:block;font-size:13px}
#timing span:nth-child(3) b{color:#97501a}
#compare{margin-bottom:22px}
.pair{grid-template-columns:8.5em 1fr 6ch}
#flow{margin-bottom:22px}
@media(max-width:650px){#timing{grid-template-columns:1fr 1fr}.pair{grid-template-columns:7.2em 1fr 6ch}}
</style>
<header><a href="RESULTS.md">← 回测报告</a><small>L-341 · A 股</small></header>
<h1>H 股先涨，A 股次日会跟上吗？</h1>
<p>同一公司两地涨幅相差至少 3 个百分点，领涨一方收涨。等两地收盘后确认，次日开盘只买 A 股，持有十个交易日。</p>
<div id="grid"></div>
<small>左列看 H 股领涨，右列看 A 股领涨。放量指领涨方成交量至少达前 20 日中位数的两倍。阴缩阳放仅看 A 股。</small>
<section>
<h2 id="name"></h2>
<label>筛选样本 <select id="mode"><option value="all">全部信号日</option><option value="clean">两地复权影响均小</option><option value="other">剔除信号最多的公司</option><option value="one">去最佳一天</option><option value="two">去最佳两天</option><option value="five">去最佳十天</option><option value="early">2020 年以前</option><option value="recent">2020 年起</option><option value="pre">2021 年以前</option><option value="post">2021 年起</option></select></label>
<small id="note">筛选只改变事件收益和柱图。账户、延迟复核和同日配对使用全期。去极值属于事后核查。</small>
<p id="cluster"></p>
<p id="timing"></p>
<div id="stats" aria-live="polite"></div>
<svg role="img" aria-label="各信号日十日净均，从左至右按日期排序，零线上方为正，下方为负" viewBox="0 0 720 210"></svg>
<small id="caption"></small>
<p id="range"></p><p id="evidence"></p><p id="cash"></p>
<div id="compare"><h2>同日配对，优势在哪个时段？</h2>
<small>全期选另一家 A 股涨幅最接近且相差不超过 1 个百分点的沪港公司。下列为目标减对照，单位是百分点，向右为领先。</small>
<p id="contrast"></p><div id="pairs"></div></div>
<h2>从信号到成交</h2>
<small>全期按最初规则模拟，每天最多五只。账户盈亏取决于实际模拟开仓和投入金额。</small>
<p id="missed"></p><div id="flow"></div>
<h2>收益来自哪一年？</h2>
<small>全期按信号年分组，净均按可比日计算，盈亏按模拟账户计算。横条以零为中心，左右分别表示亏损和盈利。</small>
<table><thead><tr><th>年度</th><th>可比日</th><th>十日净均</th><th>成交</th><th>账户盈亏（元）</th></tr></thead><tbody id="years"></tbody></table>
</section>
<footer>2016 年至 2023 年 7 月。行业差为扣费后收益减同行毛收益。账户按初始 100 万元、每日最多五只、一笔最多 2% 资金模拟。复权影响小指两地原始与复权涨幅之差各小于 0.1 个百分点。只有历史模拟，未验证真实竞价成交。</footer>
<script>
const all=__ROWS__, $=id=>document.getElementById(id), pct=v=>(v>0?'+':'')+(100*v).toFixed(3)+'%', yuan=v=>Math.round(v).toLocaleString('zh-CN')+' 元'
const kinds={H:'左列 · H 股领涨',F:'右列 · A 股领涨',HQ:'左列 · H 股领涨且放量',FQ:'右列 · A 股领涨且放量',HV:'左列 · H 领涨＋阴缩阳放',FV:'右列 · A 领涨＋阴缩阳放'}
let chosen='H'
for(const [id,text] of Object.entries(kinds)){
 const d=all[id].daily,button=document.createElement('button')
 button.id=id
 button.innerHTML='<small>'+text.split(' · ')[1]+'</small><b>'+pct(mean(d,1))+'</b>　'+d.length+' 天'
 button.setAttribute('aria-label',text+' '+pct(mean(d,1))+'，'+d.length+' 天')
 button.onclick=()=>{chosen=id;draw()}
 $('grid').append(button)
}
function mean(d,i){return d.reduce((a,r)=>a+r[i],0)/d.length}
function draw(){
 const r=all[chosen], m=$('mode').value
 document.querySelectorAll('button').forEach(b=>b.setAttribute('aria-pressed',b.id===chosen?'true':'false'))
 $('name').textContent=kinds[chosen].split(' · ')[1]
 $('evidence').textContent='全期晚一天交易净均 '+pct(r.late)+'，六条规则合并校正后的 p 值为 '+r.holm.toFixed(3)+'。'
 const a=r.audit, z=a.flow
 $('cluster').textContent='全期 '+r.n.toLocaleString('zh-CN')+' 次信号来自 '+r.firms+' 家公司。'+a.topCode+' 出现最多，共 '+a.topCount+' 次。'
 $('missed').textContent='受每日上限影响跳过 '+z.skips.crowded.n+' 笔，已有持仓或无法买入 '+z.skips.unfilled.n+' 笔，超限价或预算不足 '+(z.skips.above_limit.n+z.skips.too_small.n)+' 笔。'
 $('flow').innerHTML=[['按信号日等权',pct(z.daily)],['按每笔等权',pct(z.all)],['只计模拟成交的信号',pct(z.skips.too_small.remainingNet)],['成交笔数',r.buys.toLocaleString('zh-CN')],['全期净盈亏',yuan(r.profit)],['扣去 '+a.bestYear+' 年信号对应订单',yuan(a.withoutYear)],['扣去最赚钱的 '+a.bestStock,yuan(a.withoutStock)]].map(([label,v])=>'<div><span>'+label+'</span><b>'+v+'</b></div>').join('')
 const bound=Math.max(1,...r.years.map(row=>Math.abs(row[4])))
 $('years').innerHTML=r.years.map(([year,days,net,count,pnl])=>{
  const w=Math.abs(pnl)*50/bound
  return '<tr><td>'+year+'</td><td>'+days+'</td><td>'+(net===null?'—':pct(net))+'</td><td>'+count+'</td><td>'+Math.round(pnl).toLocaleString('zh-CN')+'<div class="track"><i style="width:'+w+'%;margin-left:'+(pnl<0?50-w:50)+'%;background:'+(pnl<0?'#b45832':'#146759')+'"></i></div></td></tr>'
 }).join('')
 const sorted=[...r.daily].sort((a,b)=>b[1]-a[1])
 $('contrast').textContent=a.matchN.toLocaleString('zh-CN')+' 对，分布在 '+a.matchDays+' 天，其中 '+a.gap.n_days+' 天可比较跳空。开盘前的涨幅无法由次日买入获得。'
 $('pairs').innerHTML=[['隔夜跳空',a.gap.mean],['次日开盘至收盘',a.match.intra_diff],['十日净减毛',a.match.vs_gross],['十日双方扣费',a.match.vs_net]].map(([label,v])=>{
  const w=Math.min(50,Math.abs(v)*5000)
  return '<div class="pair"><span>'+label+'</span><span class="track"><i style="width:'+w+'%;margin-left:'+(v<0?50-w:50)+'%;background:'+(v<0?'#b45832':'#146759')+'"></i></span><b>'+(v>0?'+':'')+(v*100).toFixed(3)+'</b></div>'
 }).join('')
 const skip=sorted.slice(0,m==='one'?1:m==='two'?2:m==='five'?10:0)
 const d=(r.slices[m]||r.daily).filter(x=>!skip.includes(x)&&(m!=='early'||x[0]<'2020')&&(m!=='recent'||x[0]>='2020')&&(m!=='pre'||x[0]<'2021')&&(m!=='post'||x[0]>='2021'))
 if(!d.length){
  for(const id of ['stats','range','timing','cash'])$(id).textContent=''
  document.querySelector('svg').innerHTML=''
  $('caption').textContent='这段时间没有可比较的信号日。'
  return
 }
 const g=d.filter(x=>x[6]!==null)
 $('timing').innerHTML=[['信号日 H 股',pct(mean(d,3))],['信号日 A 股',pct(mean(d,5))],['买入前跳空',g.length?pct(mean(g,6)):'缺报价'],['买入后十日毛均',pct(mean(d,7))]].map(([label,v])=>'<span><small>'+label+'</small><b>'+v+'</b></span>').join('')
 const v=d.map(t=>t[1]).sort((a,b)=>a-b), median=(v[Math.floor(v.length/2)]+v[Math.floor((v.length-1)/2)])/2
 $('stats').innerHTML=[['信号日',d.length+' 天'],['十日净均',pct(mean(d,1))],['净收益中位数',pct(median)],['行业差（百分点）',(mean(d,2)*100).toFixed(3)]].map(([s,n])=>'<div><small>'+s+'</small><b>'+n+'</b></div>').join('')
 const step=712/d.length,scale=97/Math.max(...d.map(t=>Math.abs(t[1])))
 document.querySelector('svg').innerHTML='<path d="M4 105H716" stroke="#849699"/>'+d.map(([day,y],i)=>'<rect x="'+(4+i*step)+'" y="'+(105-Math.max(0,y*scale))+'" height="'+Math.abs(y*scale)+'" width="'+step*.84+'" fill="'+(y>=0?'#146759':'#b45832')+'"><title>'+day+'　'+pct(y)+'</title></rect>').join('')
 $('caption').innerHTML='<span>'+d[0][0]+'</span><span>逐日净均</span><span>'+d.at(-1)[0]+'</span>'
 const best=d.reduce((a,b)=>a[1]>b[1]?a:b)
 $('range').textContent='最高日 '+best[0]+'，十日净均 '+pct(best[1])+'。所选日期中有 '+v.filter(x=>x>0).length+' 天盈利。'
 $('cash').textContent='全期百万元账户成交 '+r.buys+' 笔，累计盈亏 '+yuan(r.profit)+'，晚一天交易盈亏 '+yuan(r.lateProfit)+'。'+(r.best?'最好一单盈亏 '+yuan(r.best)+'，扣去该笔剩 '+yuan(r.exBest)+'。':'')
}
$('mode').onchange=draw
draw()
</script></html>
