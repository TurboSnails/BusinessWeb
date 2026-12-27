<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>同样的量价形态，机构在买还是卖？ · L-289</title>
<style>
*{box-sizing:border-box}body{background:#f5f4ef;color:#1b323a;font:16px/1.6 system-ui;margin:0;font-variant-numeric:tabular-nums}main{max-width:1080px;margin:auto;padding:clamp(12px,4vw,34px)}a{color:#176052}h1{font-size:clamp(23px,4vw,36px);margin:18px 0 4px}p{margin:.5em 0}h2{font-size:19px;margin:.4em 0}select,button{font:inherit;color:inherit;background:white;border:1px solid #b0c3bd;border-radius:6px;padding:6px 10px;max-width:100%}button{cursor:pointer}button[aria-pressed=true]{background:#164a46;color:white}section,article{background:white;margin:10px 0;padding:clamp(12px,2vw,22px);border-radius:12px}#toolbar{display:flex;gap:8px;flex-wrap:wrap;margin:16px 0}.grid{display:grid;grid-template-columns:1fr 1fr;gap:14px}svg{display:block;width:100%}small,.gray{font-size:14px;color:#546871}b{font-size:19px}.buy{color:#af412b}.sell{color:#147061}#summary{display:grid;gap:9px;margin:16px 0}.row{display:grid;grid-template-columns:4em auto 5em;align-items:center}.row strong{text-align:right}.row span{background:#eff2ef;border-radius:4px;overflow:hidden;height:20px}.row i{display:block;height:100%}input{width:100%;accent-color:#145d58}#subtitle{color:#42555e}#measure{margin-top:12px}.note{border-left:3px solid #c78953;padding-left:12px} @media(max-width:720px){.grid{grid-template-columns:1fr;gap:0}select{display:block;margin-top:6px}#toolbar{gap:5px}button{padding:6px 8px}}
</style>
<main>
<a href="RESULTS.md">← 龙虎榜与后续回测</a>
<h1>同样的量价形态，机构在买还是卖？</h1>
<p>沪深单日龙虎榜 · 2010 年 1 月至 2023 年 8 月 · 仅限同时能核对两张榜方向的股票日</p>
<div id="toolbar"><button id="P0" aria-pressed="true">昨阴量缩，今阳放量</button><button id="P2" aria-pressed="false">十日阴缩阳放</button></div>
<p id="subtitle"></p>
<section><h2>机构席位净买入占比</h2>
<label>对照范围 <select id="group"><option value="main">全部匹配</option><option value="sameBoard">再要求总榜方向相同</option><option value="previous">形态提前一天结束</option><option value="before">2017 年以前</option><option value="after">2017 年起</option><option value="SH">沪市</option><option value="SZ">深市</option></select></label>
<div id="summary"></div><b id="delta"></b><p id="range" class="gray"></p>
<small>每个命中样本配五个走势相近的未命中样本。对照可重复使用，也可能晚于命中日。区间按月份重抽，描述历史差异。</small></section>
<h2>总榜都净买，机构方向却相反</h2>
<p>下方固定展示全部匹配中每个方向最早的实例，同日取代码较小者。红色为阳线，绿色为阴线。第一根用于比较成交量。拖动日期查看每天的价格和成交股数。</p>
<div class="grid" id="cards"></div>
<p class="note">两榜可能包含相同席位，只代表披露范围内的成交。机构专用席位无法识别实际账户、已有仓位和后续持仓变化。图例使用未复权价格。</p></main>
<script>
const data=__DATA__,el=id=>document.getElementById(id),sign=v=>(v>0?'+':'')+v.toFixed(2),fmt=v=>sign(v/1e4)+' 万元'
let rule='P0'
function compare(){
 const r=data.summary[rule][el('group').value]
 el('summary').innerHTML=[['命中',r.hit,'#165951'],['对照',r.other,'#7797a3']].map(([s,n,c])=>'<div class="row">'+s+'<span><i style="background:'+c+';width:'+(n*100)+'%"></i></span><strong>'+(n*100).toFixed(2)+'%</strong></div>').join('')
 el('delta').textContent='相差 '+sign((r.hit-r.other)*100)+' 个百分点'
 el('range').textContent='匹配 '+r.n+' 次。95% 区间为 '+r.ci.map(v=>sign(100*v)).join(' 至 ')+' 个百分点。'
}
function plot(k){
 const a=data.examples[rule][k].bars,i=+el('slider'+k).value,n=a.length,w=424/n,high=Math.max(...a.map(r=>r[2])),low=Math.min(...a.map(r=>r[3])),max=Math.max(...a.map(r=>r[5]))
 const y=p=>18+142*(high-p)/Math.max(.01,high-low),bw=Math.min(w*.58,45)
 let t='<rect x="'+i*w+'" width="'+w+'" height="265" fill="#fff0d8"/><path stroke="#abc" d="M0 176H424"/>'
 a.forEach(([d,o,h,l,c,v],j)=>{
  const x=w*(j+.5),color=c>o?'#c24830':c<o?'#117567':'#758185',height=68*v/max
  t+='<g fill="'+color+'"><path stroke="'+color+'" stroke-width="2" d="M'+x+' '+y(h)+'V'+y(l)+'"/><rect x="'+(x-bw/2)+'" y="'+y(Math.max(o,c))+'" width="'+bw+'" height="'+Math.max(1.8,Math.abs(y(o)-y(c)))+'"/><rect x="'+(x-bw/2)+'" y="'+(260-height)+'" width="'+bw+'" height="'+height+'"/></g>'
 })
 el('plot'+k).innerHTML=t
 const [d,o,h,l,c,v]=a[i]
 el('info'+k).textContent=d+'　开 '+o.toFixed(2)+'　收 '+c.toFixed(2)
 el('vol'+k).textContent=(v/10000).toFixed(1)+' 万股　'+(i?'较前日 '+sign((v/a[i-1][5]-1)*100)+'%':'比较起点')
}
function load(k){
 rule=k
 for(let b of ['P0','P2'])el(b).setAttribute('aria-pressed',b===k)
 el('subtitle').textContent=k==='P0'?'昨日收低于开且成交量小于前日，今日收高于开且成交量大于昨日。':'最近十天阴阳各至少三根，阳线中至少三分之二放量，阴线中至少三分之二缩量，阳线均量至少是阴线均量的 1.3 倍。'
 compare()
 el('cards').innerHTML=Object.entries(data.examples[k]).map(([id,r])=>'<article><small>'+r.code+' · '+r.day+'</small><h2 class="'+(id==='PP'?'buy':'sell')+'">机构净'+(id==='PP'?'买 ':'卖 ')+fmt(r.inst)+'</h2>总榜净买 '+fmt(r.total)+'<br><small>'+r.why+'</small><svg viewBox="0 0 424 265" id="plot'+id+'" role="img" aria-label="日线与成交量"></svg><input aria-label="逐日查看 '+r.code+'" type="range" id="slider'+id+'" min="0" max="'+(r.bars.length-1)+'" value="'+(r.bars.length-1)+'"><div id="info'+id+'"></div><div id="vol'+id+'"></div></article>').join('')
 for(const id of Object.keys(data.examples[k])){el('slider'+id).oninput=()=>plot(id);plot(id)}
}
el('group').onchange=compare;el('P0').onclick=()=>load('P0');el('P2').onclick=()=>load('P2');load('P0')
</script></html>
