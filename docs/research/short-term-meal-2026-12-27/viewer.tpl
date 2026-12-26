<!doctype html>
<html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>豆粕 ETF 的开盘跳空与日内收益</title>
<style>
*{box-sizing:border-box}body{margin:auto;max-width:900px;padding:24px 16px;background:#f6f6f0;color:#25362f;font:16px/1.65 system-ui,sans-serif;font-variant-numeric:tabular-nums}header,.row{display:flex;gap:12px;flex-wrap:wrap;justify-content:space-between;align-items:center}a{color:#166455}h1{font-size:clamp(23px,4vw,36px);line-height:1.3;margin:25px 0 6px}h2{font-size:18px;margin:0}small,footer{font-size:14px;color:#506259}section{padding:20px;background:#fff;border:1px solid #d2ddd5;border-radius:12px;margin:20px 0}select{font:inherit;max-width:100%;padding:6px;color:inherit;background:#fff;border:1px solid #789487;border-radius:5px}p{margin:10px 0}svg{display:block;width:100%;margin:16px 0 5px}.item{display:flex;justify-content:space-between;gap:8px;padding:8px 0;border-top:1px solid #e5e8e2}label{display:inline-block}input{accent-color:#176150}#memo{background:#eff4ed;padding:10px;font-size:14px}#net{font-size:22px}#net,#ticket{font-variant-numeric:tabular-nums}@media(max-width:570px){section{padding:13px}body{font-size:14px}small{font-size:13px}}
</style>
<main><header><a href="RESULTS.md">← 研究报告</a><small>L-274　豆粕 ETF · 159985</small></header>
<h1>开盘跳空之后，还剩多少收益？</h1>
<p>2020 年 1 月至 2026 年 11 月。用前一个美盘的方向分组，国内开盘买入、收盘卖出。每边费用 5 基点。</p>
<div class="row"><select id="group" aria-label="美盘方向"><option value="W+">月报日 · 美豆粕涨</option><option value="W-">月报日 · 美豆粕跌</option><option value="++">普通日 · 美豆粕与美豆同涨</option><option value="+-">普通日 · 美豆粕涨、美豆跌</option><option value="-+">普通日 · 美豆粕跌、美豆涨</option><option value="--">普通日 · 美豆粕与美豆同跌</option></select>
<label><input type="checkbox" id="fix" checked> 补回四个零量日</label></div>
<section><div class="row"><h2 id="count"></h2><strong id="net"></strong></div>
<svg viewBox="0 0 580 183" id="chart" role="img"></svg>
<small>单位为基点，100 基点等于 1%。跳空和日内毛收益按可见报价计算。净收益扣费，未成交记零。各组共用刻度。</small>
</section>
<section><div class="row"><h2>逐日核对</h2><select id="day" aria-label="国内交易日"></select></div><p id="memo"></p><div id="ticket"></div></section>
<footer>跳空发生在买入前，不计为策略收益。月报日按美国日期表标记，美盘开盘到收盘的变化包含公告前交易。历史分时无法验证实际成交。</footer></main>
<script>
const db=__DB__, el=id=>document.getElementById(id),fmt=v=>(v>0?'+':'')+v.toFixed(2),price=v=>(v/1000).toFixed(3);
function detail(){
 const [d,t,sm,s,prev,o,c,v]=db[el('group').value][4][el('day').selectedIndex],fix=el('fix').checked;
 el('memo').textContent='美国交易日 '+t+'，美豆粕 '+fmt(sm/100)+'%，美豆 '+fmt(s/100)+'%。'+(v?'':fix?'当日日量已交叉核实。':'原表成交量为零，按未成交。');
 const lines=[['前收 → 开盘 → 收盘', [prev,o,c].map(price).join(' → ')],['开盘前跳空',fmt((o/prev-1)*10000)],['日内毛收益',fmt((c/o-1)*10000)],['日内净收益',fmt(v||fix?(c*9995/(o*10005)-1)*10000:0)]];
 el('ticket').innerHTML=lines.map(([a,b])=>'<div class="item"><span>'+a+'</span><b>'+b+'</b></div>').join('')
}
function draw(){
 const r=db[el('group').value],val=r[+el('fix').checked];
 el('count').textContent=r[4].length+' 次信号';
 el('net').textContent='净均 '+fmt(val)+' 基点';
 const labels=['开盘前跳空','日内毛收益','日内净收益'],values=[r[2],r[3],val];
 el('chart').setAttribute('aria-label',labels.map((l,i)=>l+fmt(values[i])+' 基点').join('，'));
 el('chart').innerHTML='<path stroke="#879691" d="M335 0V180"/>'+values.map((v,i)=>{
 const y=i*60+31,w=Math.abs(v)*2.85,x=v<0?335-w:335;
 return '<text x="0" y="'+(y+8)+'" font-size="22" fill="#25362f">'+labels[i]+'</text><rect x="'+x+'" y="'+(y-13)+'" height="26" width="'+w+'" fill="'+(i===0?'#9aaba1':v<0?'#b94a2c':'#16725b')+'"/><text x="'+(v<0?x-7:x+w+7)+'" y="'+(y+8)+'" font-size="21" text-anchor="'+(v<0?'end':'start')+'">'+fmt(v)+'</text>'
 }).join('');
 detail()
}
function reset(){
 el('day').replaceChildren(...db[el('group').value][4].map(r=>new Option(r[0],r[0])));
 draw()
}
el('group').onchange=reset;el('fix').onchange=draw;el('day').onchange=detail;reset()
</script></html>
