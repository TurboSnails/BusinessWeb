<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>消息公布后，还能赚多少？ · L-288</title>
<style>
*{box-sizing:border-box}body{font:16px/1.6 system-ui;background:#f2f5f6;color:#162f40;margin:0;font-variant-numeric:tabular-nums}main{max-width:940px;margin:auto;padding:22px 4%}a{color:#046562}h1{font-size:clamp(23px,4vw,36px);margin:14px 0 0}h2{font-size:18px;margin:.5em 0}p{margin:.5em 0}select,button{font:inherit;background:white;padding:6px 10px;color:inherit;border:1px solid #abc1c4;border-radius:6px;max-width:100%}section{margin:16px 0;background:white;border-radius:12px;padding:16px}#controls{display:flex;gap:12px;flex-wrap:wrap;align-items:center}small,#sample{color:#496071;font-size:14px}input{accent-color:#056861;vertical-align:middle}#cost{width:120px}.row{display:grid;grid-template-columns:6em 1fr 5em;align-items:center;margin:10px 0}.line{height:22px;background:#f6f7f7;position:relative}.line:after{content:'';position:absolute;left:50%;height:100%;border-left:1px solid #597284}.line i{position:absolute;height:100%}.row b{text-align:right}#em{color:#165760;font-size:18px}#plot{width:100%;display:block}#pick{width:100%}#actions{display:flex;justify-content:space-between;gap:8px;align-items:center}button{font-size:14px;cursor:pointer}#dates{overflow-wrap:anywhere}#detail{margin-top:.75em}#pick:focus{outline:2px solid #0b6266} @media(max-width:450px){main{padding:14px 3%}section{padding:12px}.row{font-size:14px}#actions{flex-wrap:wrap}}
</style>
<main><a href="RESULTS.md">← 研究报告</a><h1>消息公布后，还能赚多少？</h1>
<p>2003 至 2026 年 · 美股与美债 ETF · 单位为基点，100 基点等于 1%。</p>
<section><div id="controls">
<select id="rule" aria-label="报告、资产和时段"></select>
<label>单边成本 <input type="range" id="cost" min="0" max="10" step="0.5" value="5"> <b id="fee"></b></label>
<label><input type="checkbox" id="cut"> 去掉差值最高五笔</label>
</div>
<p id="intro"></p><div id="sample"></div><div id="bars"></div>
<b id="em"></b><p><small>比较对象为前后 13 周同星期的非报告日，延续交易还匹配两只基金的跳空方向。每次对照按毛收益计算。滑块和剔除仅用于查看敏感性。</small></p></section>
<section><h2>逐次净收益减对照毛均</h2><small>从左到右按交易顺序排列。蓝绿色为正，橙色为负。</small><svg id="plot" viewBox="0 0 800 190" role="img" aria-label="各次交易相对对照的差值"></svg>
<input id="pick" type="range" min="0" aria-label="事件序号">
<div id="actions"><button id="worst">最低差值</button><b id="day"></b><button id="best">最高差值</button></div>
<p id="detail"></p><details><summary>查看这笔交易的对照日</summary><small id="dates"></small></details>
</section><p>14 条探索均未进入观察。盘前跳空只帮助解释价格变化，未当作开盘后的利润。每条规则持有期独立计算，样本不能合并当作独立交易。</p></main>
<script>
const data=__DATA__,get=id=>document.getElementById(id),rule=get('rule'),pick=get('pick'),fmt=x=>(x>0?'+':'')+x.toFixed(2),col=x=>x>=0?'#06716a':'#bf562e'
for(let k of Object.keys(data)){
 const [e,s,m]=k.split('-')
 rule.add(new Option((e==='jobs'?'就业':'CPI')+' · '+s+' · '+({day:'开盘至收盘',both:'股债同高后延续',solo:'仅自身高开后延续'})[m],k))
}
let rows,base
function refresh(){
 const key=rule.value,isDay=key.endsWith('day'),c=+get('cost').value,all=data[key],matched=all.filter(r=>r[4]!=null)
 get('intro').textContent=isDay?'开盘买，收盘卖。前收至开盘的含息跳空已发生。':'股债指 SPY 与 TLT。当日收盘买，次日收盘卖。含息跳空只作筛选。'
 get('fee').textContent=c+' 基点'
 rows=matched.map(([d,s,g,r,b,dates])=>{const n=(r*(1-c/1e4)-2*c)/(1+c/1e4);return {d,s,g,r,n,b,v:n-b,dates}})
 if(get('cut').checked)rows=rows.sort((a,b)=>b.v-a.v).slice(5).sort((a,b)=>a.d.localeCompare(b.d))
 get('sample').textContent='共 '+all.length+' 笔，有对照 '+matched.length+' 笔，当前展示 '+rows.length+' 笔'
 const avg=k=>rows.reduce((s,r)=>s+r[k],0)/rows.length
 const items=[['已发生跳空','g'],['持有期毛均','r'],['持有期净均','n'],['对照毛均','b'],['净均减对照','v']],scale=Math.max(1,...items.map(([_,k])=>Math.abs(avg(k))))
 get('bars').innerHTML=items.map(([label,k])=>{const v=avg(k),w=50*Math.abs(v)/scale;return '<div class="row"><span>'+label+'</span><div class="line"><i style="background:'+(k==='g'?'#8b9da7':col(v))+';width:'+w+'%;left:'+(v>0?50:50-w)+'%"></i></div><b>'+fmt(v)+'</b></div>'}).join('')
 get('em').textContent='每笔平均相差 '+fmt(avg('v'))+' 基点'
 pick.max=rows.length-1;pick.value=pick.max
 const lim=Math.max(...rows.map(r=>Math.abs(r.v))),dx=800/rows.length
 base='<path d="M0 95H800" stroke="#789"/>'+rows.map((r,i)=>'<path stroke="'+col(r.v)+'" stroke-width="'+Math.min(dx*.8,7)+'" d="M'+dx*(i+.5)+' 95v'+(-r.v*90/lim)+'"/>').join('')
 draw()
}
function draw(){
 const i=+pick.value,r=rows[i]
 get('plot').innerHTML=base+'<path stroke="#162f40" stroke-width="2" d="M'+800*(i+.5)/rows.length+' 0v190"/>'
 get('day').textContent=r.d
 get('detail').textContent=(r.d===r.s?'当日收盘卖出':r.s+' 收盘卖出')+'。跳空 '+fmt(r.g)+'，持有期毛收益 '+fmt(r.r)+'，扣费后 '+fmt(r.n)+'，对照 '+fmt(r.b)+'，差值 '+fmt(r.v)+' 基点。'
 get('dates').textContent=r.dates.join('、')
}
for(const [id,sign] of [['worst',-1],['best',1]])get(id).onclick=()=>{pick.value=rows.reduce((a,r,i)=>sign*r.v>sign*rows[a].v?i:a,0);draw()}
rule.onchange=refresh;get('cost').oninput=refresh;get('cut').onchange=refresh;pick.oninput=draw;refresh()
</script></html>
