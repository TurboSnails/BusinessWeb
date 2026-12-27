<!doctype html>
<html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>政府补助与阴缩阳放 · L-323</title>
<style>
*{box-sizing:border-box}body{font:16px/1.65 system-ui,sans-serif;font-variant-numeric:tabular-nums;margin:auto;padding:24px 5% 60px;max-width:900px;background:#f6f7f5;color:#183a40}header{display:flex;justify-content:space-between}a{color:#146482}h1 span{display:inline-block}h1{font-size:clamp(22px,4.4vw,34px);line-height:1.35;margin-bottom:6px}p{margin:8px 0 18px}#grid{display:grid;grid-template-columns:auto repeat(2,minmax(0,1fr));align-items:center;gap:9px;text-align:center;font-size:15px}#grid span{text-align:left}button,select{font:inherit;color:inherit;background:white;padding:9px 5px;border:1px solid #b7cbc8;border-radius:6px;cursor:pointer}button[aria-pressed=true]{outline:2px solid #076450;background:#dbf1e7}button small{display:block}small,footer{color:#486267;font-size:14px}section{margin:22px 0;background:white;border-top:3px solid #15645a;padding:18px}h2{font-size:20px;margin:0 0 9px}#stats{display:flex;justify-content:space-between;gap:6px;margin:14px 0;flex-wrap:wrap}#stats b{display:block;font-size:19px}svg{display:block;width:100%;background:#f6f7f5}#caption{display:flex;justify-content:space-between}#timing{font-size:15px;padding:10px 12px;background:#eef5ef;border-left:3px solid #15645a}#cash{border-top:1px solid #ccdbd9;padding-top:10px;margin-bottom:0}select{max-width:100%;font-size:14px}#note{margin:8px 0;display:block}label{font-size:14px}button:focus-visible,select:focus-visible{outline:3px solid #b26324}
@media(max-width:580px){#grid{gap:6px;font-size:13px}#grid span{max-width:7em}button{padding:9px 0}button small{font-size:12px}section{padding:12px}#stats{display:grid;grid-template-columns:1fr 1fr}body{padding:18px 4% 50px}}
</style>
<header><a href="RESULTS.md">← 回测报告</a><small>L-323 · A 股</small></header>
<h1>政府补助公告后，<span>次日买入有优势吗？</span></h1>
<p>选一组查看十日扣费后平均收益。同日多只先取平均，再按信号日等权计算。</p>
<div id="grid"><span>公告分组</span><b>全部</b><b>阴缩阳放</b></div>
<section>
<h2 id="name"></h2>
<label>日期范围 <select id="mode"><option value="all">全部信号日</option><option value="noDec">去掉十二月</option><option value="one">去最佳一天</option><option value="five">去最佳五天</option><option value="pre">2021 年以前</option><option value="post">2021 年起</option></select></label>
<small id="note">仅下方事件统计随日期变化，矩阵与账户始终使用全期。去极值属于事后核查。</small>
<p id="timing"></p>
<div id="stats" aria-live="polite"></div>
<svg role="img" aria-label="各信号日十日净均，从左至右按日期排序，零线上方为正，下方为负" viewBox="0 0 720 210"></svg>
<small id="caption"></small>
<p id="range"></p><p id="cash"></p>
</section>
<footer>披露日或其后的首个交易日收盘确认信号。“少见”指过去 365 天未检索到同股合格公告。“收到”和“获得”按标题区分，无法确定实际到账日。阴缩阳放按近十日阴阳数量、量增减比例及均量计算。行业差取目标净收益减同行毛收益。子组有重合，模拟成交无法验证竞价深度。</footer>
<script>
const all=__ROWS__, $=id=>document.getElementById(id), pct=v=>(v>0?'+':'')+(100*v).toFixed(3)+'%', yuan=v=>Math.round(v).toLocaleString('zh-CN')+' 元'
const kinds={A:'收到 · 少见',B:'收到 · 重复',C:'获得 · 少见',D:'获得 · 重复'}, filters={'':'全部',V:'阴缩阳放'}
let chosen='A'
for(const [k,label] of Object.entries(kinds)){
 const span=document.createElement('span');span.textContent=label;$('grid').append(span)
 for(const f of Object.keys(filters)){
  const id=k+f,d=all[id].daily,button=document.createElement('button')
  button.id=id
  button.setAttribute('aria-label',label+filters[f]+' '+pct(mean(d,1)))
  button.innerHTML=pct(mean(d,1))+'<small>'+d.length+' 天</small>'
  button.onclick=()=>{chosen=id;draw()}
  $('grid').append(button)
 }
}
function mean(d,i){return d.reduce((a,r)=>a+r[i],0)/d.length}
function draw(){
 const r=all[chosen], m=$('mode').value
 document.querySelectorAll('button').forEach(b=>b.setAttribute('aria-pressed',b.id===chosen?'true':'false'))
 $('name').textContent=kinds[chosen[0]]+' · '+filters[chosen.slice(1)]
 const sorted=[...r.daily].sort((a,b)=>b[1]-a[1])
 const skip=sorted.slice(0,m==='one'?1:m==='five'?5:0)
 const d=r.daily.filter(x=>!skip.includes(x)&&(m!=='noDec'||x[0].slice(5,7)!=='12')&&(m!=='pre'||x[0]<'2021')&&(m!=='post'||x[0]>='2021'))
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
 $('cash').textContent='全期百万元账户成交 '+r.buys+' 笔，累计盈亏 '+yuan(r.profit)+'。'+(r.best?'其中最大一单赚 '+yuan(r.best)+'，扣去该笔剩 '+yuan(r.exBest)+'。':'')
}
$('mode').onchange=draw
draw()
</script></html>
