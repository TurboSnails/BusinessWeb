<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>北向持股与价格承接 · 四账户拆账</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#f5f6f3;color:#153036;font:16px/1.6 system-ui,sans-serif;font-variant-numeric:tabular-nums}main{max-width:1000px;margin:auto;padding:32px 18px}header,small,footer{color:#486168;font-size:14px}h1{font-size:clamp(24px,4vw,34px);margin:5px 0}p{margin:6px 0 14px}h2{font-size:18px;margin:0 0 12px}section{padding:18px;background:white;border:1px solid #d7dfdf;border-radius:12px;min-width:0}nav,.stats{display:grid;grid-template-columns:repeat(4,1fr);gap:10px;margin:18px 0}button{font:inherit;color:inherit;cursor:pointer;padding:9px 4px;border:1px solid #b9cecd;background:white;border-radius:9px}button[aria-pressed=true]{background:#18574f;color:white;border-color:#18574f}article{display:grid;gap:16px;grid-template-columns:1.2fr 1fr}strong{display:block;font-size:22px}svg{width:100%;display:block}text{fill:#4d6868;font:14px system-ui}.cost{display:flex;justify-content:space-between;gap:8px;border-bottom:1px solid #dae4df;padding:5px 0}label{display:block;margin-top:14px}input{width:100%;accent-color:#18574f;margin:12px 0}output{font-size:23px;font-weight:700}footer{margin-top:16px}a{color:#195b75}@media(max-width:740px){article{grid-template-columns:1fr}main{padding:16px 12px}section{padding:14px}nav,.stats{grid-template-columns:1fr 1fr}button{font-size:15px}}
</style>
<main><header>L-264　/　沪深股通旧制　·　2017—2023</header>
<h1>大额持股变动后，收益够付交易成本吗？</h1>
<p>北向持股单日增减达到成交股数的 10%，按当日能否跑赢同行分成四组。隔一个交易日再开盘买入，计划持有五个交易日。</p>
<nav aria-label="查看账户"><button data-k="S+">减持 · 强于同行</button><button data-k="S-">减持 · 不强于同行</button><button data-k="B+">增持 · 强于同行</button><button data-k="B-">增持 · 不强于同行</button></nav>
<div class="stats" id="stats"></div>
<article><section><h2>基准成本下的账户权益（万元）</h2>
<svg id="chart" viewBox="0 0 480 242" role="img" aria-label="账户每日权益"></svg>
<p id="result"></p><small id="persist"></small></section>
<section><h2>固定成交清单，调整滑点</h2>
<div id="cost"></div>
<label for="rate">滑点为原假设的 <b id="fraction"></b></label>
<input type="range" min="0" max="200" value="100" id="rate">
<div>累计模拟盈亏　<output id="pnl"></output></div>
<small id="breakeven"></small></section></article>
<footer>五日收益按信号日等权。账户起始 100 万元，单股最多 2%，每日最多五只，整手交易，已持有不加仓。滑块只重算模拟盈亏，不改变原成交和权益曲线。方向对照属于事后分析。2024 年 8 月起北向持股改为按季披露。<br><a href="RESULTS.md">完整报告</a> · <a href="PLAN.md">预登记</a> · <a href="CHECK.md">补充核查</a></footer></main>
<script>
const data=DATA264, el=id=>document.getElementById(id), money=x=>Math.round(x).toLocaleString('zh-CN')+' 元', pct=x=>(x*100).toFixed(2)+'%';
let key='S+';
function update(){
 const f=data[key].fill, m=Number(el('rate').value)/100, value=f.gross-f.fee-f.slip*m;
 el('fraction').textContent=Math.round(m*100)+'%';
 el('cost').innerHTML=[['交易毛利',f.gross],['佣金及税费',-f.fee],['估计滑点',-f.slip*m]].map(([k,v])=>'<div class="cost"><span>'+k+'</span><b>'+money(v)+'</b></div>').join('');
 el('pnl').textContent=money(value);el('pnl').style.color=value<0?'#a13e28':'#146151';
 el('breakeven').textContent='盈亏平衡时，滑点为原假设的 '+((f.gross-f.fee)/f.slip*100).toFixed(1)+'%。实际成本能否达到仍需成交记录。'
}
function draw(k){
 key=k;el('rate').value=100;
 document.querySelectorAll('button').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.k===key)));
 const z=data[key],f=z.fill,u=z.flow,lo=90,hi=105,x=i=>39+i*426/(z.nav.length-1),y=v=>12+(hi-v)*193/(hi-lo);
 el('stats').innerHTML=[['五日毛均',pct(z.gross)],['五日净均',pct(z.net)],['账户模拟买入',f.n+' 笔'],['最大回撤',pct(z.dd)]].map(([a,b])=>'<div><small>'+a+'</small><strong>'+b+'</strong></div>').join('');
 let s='';
 for(let i=lo;i<=hi;i+=5)s+='<text x="3" y="'+(y(i)+5)+'">'+i+'</text><path d="M39 '+y(i)+'h426" stroke="'+(i===100?'#839d9c':'#dfe6e3')+'"/>';
 z.day.forEach((d,i)=>{if(!i||d.slice(0,4)!==z.day[i-1].slice(0,4))s+='<text x="'+x(i)+'" y="231" text-anchor="middle">'+d.slice(0,4)+'</text>'});
 el('chart').innerHTML=s+'<polyline fill="none" stroke="#186760" stroke-width="1.6" points="'+z.nav.map((v,i)=>x(i)+','+y(v)).join(' ')+'"/>';
 el('result').textContent='期末权益 '+z.nav.at(-1).toFixed(2)+' 万元。累计盈亏 '+money(f.profit)+'。';
 el('persist').textContent='同股同年、相对强弱相同的比较中，次日持股变化同向占 '+pct(u.hit)+'，小幅同向变动日为 '+pct(u.control)+'。';
 update()
}
document.querySelectorAll('button').forEach(b=>b.onclick=()=>draw(b.dataset.k));el('rate').oninput=update;draw(key)
</script></html>
