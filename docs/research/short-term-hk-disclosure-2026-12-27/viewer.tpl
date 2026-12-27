<!doctype html>
<html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>港股盈喜与预警 · L-324</title>
<style>
*{box-sizing:border-box}body{font:16px/1.65 system-ui,sans-serif;font-variant-numeric:tabular-nums;margin:auto;padding:24px 5% 60px;max-width:900px;background:#f6f7f5;color:#183a40}header{display:flex;justify-content:space-between}a{color:#146482}h1 span{display:inline-block}h1{font-size:clamp(22px,4.4vw,34px);line-height:1.35;margin-bottom:6px}p{margin:8px 0 18px}#grid{display:grid;grid-template-columns:auto repeat(2,minmax(0,1fr));align-items:center;gap:9px;text-align:center;font-size:15px}#grid span{text-align:left}button,select{font:inherit;color:inherit;background:white;padding:9px 5px;border:1px solid #b7cbc8;border-radius:6px;cursor:pointer}button[aria-pressed=true]{outline:2px solid #076450;background:#dbf1e7}button small{display:block}small,footer{color:#486267;font-size:14px}section{margin:22px 0;background:white;border-top:3px solid #15645a;padding:18px}h2{font-size:20px;margin:0 0 9px}#stats{display:flex;justify-content:space-between;gap:6px;margin:14px 0;flex-wrap:wrap}#stats b{display:block;font-size:19px}svg{display:block;width:100%;background:#f6f7f5}#caption{display:flex;justify-content:space-between}#timing{font-size:15px;padding:10px 12px;background:#eef5ef;border-left:3px solid #15645a}#cash{border-top:1px solid #ccdbd9;padding-top:10px;margin-bottom:0}select{max-width:100%;font-size:14px}#note{margin:8px 0;display:block}label{font-size:14px}button:focus-visible,select:focus-visible{outline:3px solid #b26324}
@media(max-width:580px){#grid{gap:6px;font-size:13px}#grid span{max-width:7em}button{padding:9px 0}button small{font-size:12px}section{padding:12px}#stats{display:grid;grid-template-columns:1fr 1fr}body{padding:18px 4% 50px}}
</style>
<style>
#grid span{max-width:none}#grid small{font-variant-numeric:tabular-nums}.row{display:grid;grid-template-columns:42px 1fr 80px;align-items:center;font-size:14px;text-align:right;gap:8px}.row span:first-child{text-align:left}.track{background:linear-gradient(90deg,#f0f4f4 49.7%,#879c9a 49.7% 50.3%,#f0f4f4 50.3%);height:12px;position:relative}.track i{position:absolute;top:1px;bottom:1px;background:#a34a27}.track i.up{background:#08766d}.row b{font-weight:500}#caption{margin:6px 0;font-size:13px;color:#486267}#cash{margin-top:14px}h2{line-height:1.4}
</style>
<header><a href="RESULTS.md">← 回测报告</a><small>L-324 · 港股</small></header>
<h1>盈喜与预警之后，<span>股价怎么走？</span></h1>
<p>按公告后首个完整交易日的涨跌分组，下一交易日开盘买入，持有十日。按钮显示全期十日净收益均值，每个信号日权重相同。</p>
<div id="grid"><span>首日反应</span><b>盈喜</b><b>盈利预警</b></div>
<section>
<h2 id="name"></h2>
<label>查看 <select id="mode"><option value="net0">全部信号净收益</option><option value="main">净收益减对照毛收益</option><option value="both">双方扣费后收益差</option><option value="double">双倍滑点后减对照毛收益</option><option value="delay">晚一天交易后减对照毛收益</option></select></label>
<div id="stats" aria-live="polite"></div>
<div id="caption"><span>年份</span><span>← 负值　0　正值 →</span><span id="unit"></span></div>
<div id="chart"></div>
<small id="note">每年单独按信号日平均。横条以零为中心，长度按所选组最大绝对值缩放。缺少可比日的年份留空。</small>
<p id="cash"></p>
</section>
<h2>为什么和正式业绩榜首有差别？</h2>
<p>正式业绩组要求利润改善且高开。178 次信号中仅 33 次在此前 120 天检出盈喜。只看预告时，还不知道哪些公司随后能同时满足这两个条件。</p>
<footer>2010 年至 2023 年 8 月 · 历史探索 · 六组均未达到观察门槛</footer>
<script>
const data=__ROWS__, el=id=>document.getElementById(id)
const fmt=(n,d=3)=>(n>0?'+':'')+(100*n).toFixed(d)
const labels={P:'盈喜',W:'盈利预警'},moves={'':'全部',U:'涨 ≥ 3%',D:'跌 ≥ 3%'}
let key='P'
for(const [k,name] of Object.entries(moves)){
 const span=document.createElement('span')
 span.textContent=name
 el('grid').append(span)
 for(const [letter,type] of Object.entries(labels)){
  const id=letter+k, b=document.createElement('button')
  b.id=id
  b.innerHTML=fmt(data[id].net0.avg)+'%<small>'+data[id].net0.days+' 天</small>'
  b.setAttribute('aria-label',type+' · '+name+' '+b.innerText)
  b.onclick=()=>{key=id;render()}
  el('grid').append(b)
 }
}
function render(){
 const m=el('mode').value,s=data[key][m],unit=m==='net0'?'%':' 个百分点'
 for(const id of Object.keys(data))el(id).setAttribute('aria-pressed',String(key===id))
 el('name').textContent=labels[key[0]]+' · '+moves[key.slice(1)]
 el('stats').innerHTML='<span>信号日<b>'+s.days+' 天</b></span><span>全期均值<b>'+fmt(s.avg)+unit+'</b></span>'
 el('unit').textContent=m==='net0'?'净均 %':'差值 / 百分点'
 const max=Math.max(...Object.values(s.years).map(Math.abs))
 el('chart').replaceChildren()
 for(let y=2010;y<=2023;y++){
  const row=document.createElement('div'),v=s.years[y],w=v==null?0:Math.abs(v)/max*50
  row.className='row'
  row.innerHTML='<span>'+y+'</span><div class="track"><i class="'+(v>0?'up':'')+'" style="width:'+w+'%;left:'+(v>0?50:50-w)+'%"></i></div><b>'+(v==null?'—':fmt(v,2))+'</b>'
  el('chart').append(row)
 }
 el('cash').textContent='按原规则从 100 万港元起步，模拟买入 '+data[key].fills+' 笔，期末 '+data[key].nav.toLocaleString('zh-CN')+' 港元。账户始终按正常滑点计算。'
}
el('mode').onchange=render
render()
</script></html>
