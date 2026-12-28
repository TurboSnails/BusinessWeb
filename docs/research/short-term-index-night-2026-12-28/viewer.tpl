<!doctype html>
<html lang="zh-CN">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>隔夜买单成本与风险 · L-344</title>
<style>
:root{--ink:#172f3c;--muted:#536472;--teal:#007363;--blue:#415e9a;--line:#d5dddf}
*{box-sizing:border-box}body{margin:0;color:var(--ink);background:#f5f6f3;font:16px/1.65 "PingFang SC","Microsoft YaHei",sans-serif;font-variant-numeric:tabular-nums}main{max-width:880px;margin:auto;padding:26px 20px 50px}
nav,.controls,.legend,.foot{display:flex;gap:16px;justify-content:space-between;flex-wrap:wrap;align-items:center}nav{font-size:14px}a{color:var(--teal)}h1{font-size:clamp(24px,4.5vw,34px);letter-spacing:-.035em;margin:24px 0 4px;line-height:1.4}p{margin:0 0 16px;color:var(--muted)}.controls{margin:22px 0 17px;gap:12px}label{flex:1 1 205px;min-width:0}label:nth-child(2){flex-grow:1.45}label,small,.foot{color:var(--muted);font-size:14px}select,button{font:inherit;color:var(--ink)}select{display:block;font-size:16px;border:1px solid #a7b6b9;border-radius:5px;background:white;padding:9px 6px;width:100%;margin-top:4px}
section{background:white;padding:20px 24px;border-top:3px solid var(--ink);box-shadow:0 2px 5px #19334a0c}.metrics{display:grid;grid-template-columns:1fr 1fr 1fr;gap:12px;margin:8px 0 18px}strong{display:block;font-size:clamp(20px,3.3vw,32px);letter-spacing:-.035em;line-height:1.4}.blue{color:var(--blue)}.green{color:var(--teal)}.legend{justify-content:start;gap:20px;font-size:14px;margin:8px 0 12px}.legend i{display:inline-block;width:16px;height:8px;margin-right:6px;background:currentColor}
.row{display:grid;width:100%;grid-template-columns:65px 1fr 76px 76px;gap:10px;align-items:center;text-align:right;border:none;border-top:1px solid #e5e9ec;padding:10px 5px;background:none}.row span:first-child{text-align:left}.row small{display:block;font-size:12px;line-height:1.2}.head{font-size:13px;color:var(--muted)}button{cursor:pointer}button:hover,button[aria-pressed=true]{background:#edf6f4}.bars{height:27px;position:relative}.bars:before{content:"";position:absolute;left:var(--zero);height:100%;border-left:1px solid #799197}.bars i{display:block;position:absolute;top:4px;height:8px;background:var(--blue)}.bars i+i{top:15px;background:var(--teal)}:focus-visible{outline:3px solid #cc650d;outline-offset:1px}
#detail{margin:12px 0;background:#eef4f3;padding:12px 15px;color:#254443;font-size:15px}.note{font-size:14px;margin-top:18px}#delta{font-weight:600;color:var(--ink);margin-bottom:13px}.foot{align-items:start}
@media(max-width:580px){main{padding:15px 12px}section{padding:12px 10px}.row{grid-template-columns:40px 1fr 59px 59px;gap:4px;font-size:13px;padding:9px 1px}.controls{display:grid;grid-template-columns:1fr 1fr;gap:6px}label:nth-child(2){grid-row:2;grid-column:1/-1}select{font-size:14px}.metrics{gap:4px}small,.legend{font-size:12px}.metrics strong{font-size:clamp(16px,5vw,22px)}#detail{padding:9px;font-size:14px}.head{font-size:12px}}
</style>
<main>
<nav><a href="RESULTS.md">← 回测报告</a><span>L-344　/　买单执行</span></nav>
<h1>明早买 ETF，今晚要不要买期指？</h1>
<p>用今天收盘买入作基准，比较直接等到明早和先用一手期指过夜。1 基点相当于每 100 万元少付或多付 100 元。</p>
<div class="controls">
<label>计划买入<select id="fund"><option value="IC">中证 500</option><option value="IM">中证 1000</option><option value="IF">沪深 300</option><option value="IH">上证 50</option></select></label>
<label>成交假设<select id="mode"></select></label>
<label>比较口径<select id="metric"><option>平均节省</option><option>平均绝对偏差</option><option>最差 5% 多付</option></select></label>
</div>
<section>
<div class="foot"><span id="sample"></span><span>单位　基点</span></div>
<div class="metrics" aria-live="polite"><div><small>直接等待</small><strong class="blue" id="wait"></strong></div><div><small>期指过夜</small><strong class="green" id="hedge"></strong></div><div><small>加期指的改善</small><strong id="diff"></strong></div></div>
<p id="delta"></p>
<div class="legend"><span class="blue"><i></i>直接等待</span><span class="green"><i></i>期指过夜</span><span id="better"></span></div>
<div class="row head"><span>决策年</span><span>竖线为零</span><span>等待</span><span>期指</span></div>
<div id="rows"></div>
<p id="detail" aria-live="polite"></p>
<small>选择年份可查看该年的成本和风险。各年样本量不同，最差 5% 分别按两种方案取样。</small>
</section>
<p class="note" id="timing"></p>
<p class="note">每笔订单都独立模拟。四组都曾触及涨跌幅限制的筛查阈值，未通过观察门槛。排除受限订单只供事后诊断。报价无法证明当时能按同一时点、同等数量成交。</p>
</main>
<script>
const data=__DATA__;
const $=id=>document.getElementById(id), fund=$('fund'), mode=$('mode'), metric=$('metric');
const codes={IC:'510500',IF:'510300',IH:'510050',IM:'512100'};
function fmt(n){return (n>=0?'+':'−')+Math.abs(n).toFixed(2)}
function setup(){
 mode.replaceChildren(...Object.keys(data[fund.value]).map(k=>new Option(k,k)));
 render()
}
function render(){
 const series=data[fund.value][mode.value], agg=series.all, i=metric.selectedIndex+1, direction=i===1?1:-1;
 const diff=direction*(agg[i+3]-agg[i]);
 $('sample').textContent=codes[fund.value]+' × '+fund.value+'　'+agg[0].toLocaleString('en-US')+' 笔';
 $('wait').textContent=fmt(agg[i]);$('hedge').textContent=fmt(agg[i+3]);$('diff').textContent=fmt(diff);
 $('delta').textContent=['平均节省为正，表示比收盘买便宜。','偏差按绝对值计算，买贵和买便宜都计入。','正数表示多花的钱，取各自最不利的 5% 订单。'][i-1]+'按每百万元折算，加期指后这项指标'+(diff>=0?'改善':'变差')+'约 '+Math.abs(diff*100).toFixed(0)+' 元。';
 $('better').textContent=i===1?'越高越省':'越低越好';
 const entries=Object.entries(series).filter(([y])=>y!=='all').reverse();
 const points=entries.flatMap(([,v])=>[v[i],v[i+3]]),min=Math.min(0,...points),max=Math.max(0,...points),scale=100/(max-min||1);
 const rows=$('rows');rows.replaceChildren();
 for(const [year,v] of entries){
   const b=document.createElement('button');b.className='row';b.setAttribute('aria-pressed','false');
   const bar=x=>'<i style="left:'+((Math.min(x,0)-min)*scale)+'%;width:'+Math.abs(x)*scale+'%"></i>';
   b.innerHTML='<span>'+year+'<small>'+v[0]+' 笔</small></span><span class="bars" style="--zero:'+(-min*scale)+'%">'+bar(v[i])+bar(v[i+3])+'</span><span class="blue">'+fmt(v[i])+'</span><span class="green">'+fmt(v[i+3])+'</span>';
   b.onclick=()=>{for(const el of rows.children)el.setAttribute('aria-pressed',String(el===b));
    $('detail').textContent=year+' 年有 '+v[0]+' 笔，原报价触及限制 '+v[7]+' 笔。加期指后，平均节省从 '+fmt(v[1])+' 变为 '+fmt(v[4])+' 基点，最差 5% 平均多付从 '+v[3].toFixed(2)+' 变为 '+v[6].toFixed(2)+' 基点。';
   };
   rows.append(b)
 }
 rows.firstChild.click();
 $('timing').textContent=(fund.value==='IM'?'中证 1000 缺少 ETF 分钟记录，只核对首小时。':'09:35 用 ETF 分钟和期指五分钟记录。')+'带时点的选项都可用同批开盘核对。10:30 只取 2022 年 9 月 6 日起的订单。直接等待与期指方案按同一时点买 ETF。';
}
fund.onchange=setup;mode.onchange=metric.onchange=render;setup()
</script>
</html>
