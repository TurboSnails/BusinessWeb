<!doctype html>
<html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>不减持承诺与主动锁定 · L-334</title>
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
</style>
<header><a href="RESULTS.md">← 回测报告</a><small>L-334 · A 股</small></header>
<h1>股东承诺不卖，跟进有用吗？</h1>
<p>选一格查看公告后次日开盘买入、持有十日的模拟净收益。同日多股先取平均，再按信号日等权。</p>
<div id="grid"><b>承诺不减持</b><b>主动锁定</b></div>
<small>每列都从全部事件中分别筛选。标题提及控股股东或实控人与阴缩阳放两组可能重合。</small>
<section>
<h2 id="name"></h2>
<label>日期范围 <select id="mode"><option value="all">全部信号日</option><option value="one">去最佳一天</option><option value="two">去最佳两天</option><option value="five">去最佳十天</option><option value="july">剔除 2015 年 7 月</option><option value="recent">剔除 2015、2016 年</option><option value="pre">2021 年以前</option><option value="post">2021 年起</option></select></label>
<small id="note">日期只改变事件收益和柱图。账户、延迟复核和同日量价比较使用全期。去极值属于事后核查。</small>
<p id="cluster"></p>
<p id="timing"></p>
<div id="stats" aria-live="polite"></div>
<svg role="img" aria-label="各信号日十日净均，从左至右按日期排序，零线上方为正，下方为负" viewBox="0 0 720 210"></svg>
<small id="caption"></small>
<p id="range"></p><p id="evidence"></p><p id="cash"></p>
<h2>从信号到成交</h2>
<small>全期模拟 · 首行限三组对照齐全，第二行起包含对照缺失的信号。前四行用事件表净收益，最后一行用账户实际模拟盈亏除以累计买入支出。</small>
<div id="flow"></div>
<div id="compare"><h2>同日出现两种量价形态时</h2>
<small>使用所选列的可比公告，比较同一天命中阴缩阳放与未命中的十日净均差，单位为百分点。每行一天，横轴范围为 ±30 个百分点。</small>
<p id="contrast"></p><div id="pairs"></div></div>
</section>
<footer>2015 年至 2023 年 7 月。行业差为扣费后收益减同行毛收益。账户按初始 100 万元、每日最多五只、一笔最多 2% 资金模拟。公告仅说明约束意向，不能由此确认持仓变化。</footer>
<script>
const all=__ROWS__, $=id=>document.getElementById(id), pct=v=>(v>0?'+':'')+(100*v).toFixed(3)+'%', yuan=v=>Math.round(v).toLocaleString('zh-CN')+' 元'
const kinds={P:'不减持 · 全部',L:'主动锁定 · 全部',PC:'不减持 · 提及控股方',LC:'主动锁定 · 提及控股方',PV:'不减持 · 阴缩阳放',LV:'主动锁定 · 阴缩阳放'}
let chosen='P'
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
 $('name').textContent=kinds[chosen]
 $('evidence').textContent='全期晚一天交易净均 '+pct(r.late)+'，六条规则合并校正后的 p 值为 '+r.holm.toFixed(3)+'。'
 const july=r.daily.filter(x=>!x[0].startsWith('2015-07'))
 $('cluster').textContent=july.length<r.daily.length?'全期 '+r.daily.length+' 天中有 '+(r.daily.length-july.length)+' 天在 2015 年 7 月，剔除该月后净均为 '+pct(mean(july,1))+'。':'全期没有 2015 年 7 月的信号。'
 const z=r.bridge
 $('flow').innerHTML=[['按信号日平均',z.daily],['按信号笔数平均',z.all],['只计模拟成交的信号',z.skips.too_small.remainingNet],['再按买入金额加权',z.estimate],['按账户卖出日与费用结算',z.realized]].map(([label,v])=>'<div><span>'+label+'</span><b>'+pct(v)+'</b></div>').join('')
 const sorted=[...r.daily].sort((a,b)=>b[1]-a[1])
 const paired=all[chosen[0]].bridge.common
 const gap=paired.reduce((s,r)=>s+r.diff,0)*100/paired.length
 $('contrast').textContent=kinds[chosen[0]].split(' · ')[0]+'组只有 '+paired.length+' 天可比，命中组在其中 '+paired.filter(r=>r.diff<0).length+' 天落后。平均相差 '+gap.toFixed(3)+' 个百分点，样本不足以判断方向。'
 $('pairs').innerHTML=paired.map(({day,diff})=>{
  const w=Math.min(50,Math.abs(diff)*100/0.6)
  return '<div class="pair"><span>'+day+'</span><span class="track"><i style="width:'+w+'%;margin-left:'+(diff<0?50-w:50)+'%;background:'+(diff<0?'#b45832':'#146759')+'"></i></span><b>'+(diff>0?'+':'')+(diff*100).toFixed(3)+'</b></div>'
 }).join('')
 const skip=sorted.slice(0,m==='one'?1:m==='two'?2:m==='five'?10:0)
 const d=r.daily.filter(x=>!skip.includes(x)&&(m!=='july'||!x[0].startsWith('2015-07'))&&(m!=='recent'||x[0]>='2017')&&(m!=='pre'||x[0]<'2021')&&(m!=='post'||x[0]>='2021'))
 if(!d.length){
  for(const id of ['stats','range','timing','cash'])$(id).textContent=''
  document.querySelector('svg').innerHTML=''
  $('caption').textContent='这段时间没有可比较的信号日。'
  return
 }
 const g=d.filter(x=>x[6]!==null)
 $('timing').textContent='买入前，信号日平均涨跌 '+pct(mean(d,5))+'，次日开盘相对前收 '+(g.length?pct(mean(g,6)):'缺报价')+'。买入后十日毛均 '+pct(mean(d,7))+'。'
 const v=d.map(t=>t[1]).sort((a,b)=>a-b), median=(v[Math.floor(v.length/2)]+v[Math.floor((v.length-1)/2)])/2
 $('stats').innerHTML=[['信号日',d.length+' 天'],['十日净均',pct(mean(d,1))],['日期中位数',pct(median)],['行业差（百分点）',(mean(d,2)*100).toFixed(3)]].map(([s,n])=>'<div><small>'+s+'</small><b>'+n+'</b></div>').join('')
 const step=712/d.length,scale=97/Math.max(...r.daily.map(t=>Math.abs(t[1])))
 document.querySelector('svg').innerHTML='<path d="M4 105H716" stroke="#849699"/>'+d.map(([day,y],i)=>'<rect x="'+(4+i*step)+'" y="'+(105-Math.max(0,y*scale))+'" height="'+Math.abs(y*scale)+'" width="'+step*.84+'" fill="'+(y>=0?'#146759':'#b45832')+'"><title>'+day+'　'+pct(y)+'</title></rect>').join('')
 $('caption').innerHTML='<span>'+d[0][0]+'</span><span>逐日净均</span><span>'+d.at(-1)[0]+'</span>'
 const best=d.reduce((a,b)=>a[1]>b[1]?a:b)
 $('range').textContent='最高日 '+best[0]+'，十日净均 '+pct(best[1])+'。所选日期中有 '+v.filter(x=>x>0).length+' 天盈利。'
 $('cash').textContent='全期百万元账户成交 '+r.buys+' 笔，累计盈亏 '+yuan(r.profit)+'，晚一天交易盈亏 '+yuan(r.lateProfit)+'。'+(r.best?'最好一单盈亏 '+yuan(r.best)+'，扣去该笔剩 '+yuan(r.exBest)+'。':'')
}
$('mode').onchange=draw
draw()
</script></html>
