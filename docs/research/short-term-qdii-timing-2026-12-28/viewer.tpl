<!doctype html>
<html lang="zh-CN">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>跨境 ETF · 仓位与择时</title>
<style>
:root{--ink:#153446;--muted:#466175;--rule:#becdc9;--pine:#075c50;--rust:#963620;--soft:#e4eee8}
*{box-sizing:border-box}
body{margin:0;font:16px/1.58 system-ui,"PingFang SC","Microsoft YaHei",sans-serif;color:var(--ink);background:#f6f7f3}
main{max-width:930px;margin:auto;padding:26px 28px 52px}
a{color:var(--pine);text-underline-offset:4px}
nav,.between{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap}
nav,label,p,small{color:var(--muted);font-size:14px}
h1{font:700 clamp(24px,4vw,36px)/1.4 "Songti SC","Noto Serif CJK SC",serif;margin:23px 0 5px}
h1 span{display:inline-block}
h2{font-size:19px;margin:0}
p{margin:7px 0 14px}
select,label{display:block}
select{width:100%;font:inherit;font-size:15px;color:var(--ink);background:white;min-height:44px;border:1px solid #647e83;border-radius:4px;padding:7px;margin-top:5px}
:focus-visible{outline:3px solid #8c410c;outline-offset:3px}
section{border-top:1px solid var(--rule);padding-top:18px;margin-top:22px}
output,b,strong{font-variant-numeric:tabular-nums}
.filters{display:grid;grid-template-columns:1fr 1fr;gap:18px}
table{width:100%;border-collapse:collapse;margin-top:14px;font-variant-numeric:tabular-nums}
th,td{padding:8px 4px;border-bottom:1px solid var(--rule);text-align:right;font-size:15px}
th{color:var(--muted);font-weight:500}
td:first-child,th:first-child{text-align:left}
tbody tr:last-child{background:var(--soft);font-weight:700;color:var(--pine)}
#plot{display:block;width:100%;height:clamp(264px,38vw,368px);background:#fff}
#both{font-size:25px;color:var(--pine);font-weight:700}
#note{color:var(--ink);background:var(--soft);padding:12px}
@media(max-width:590px){main{padding:16px}.filters{grid-template-columns:1fr;gap:9px}td,th{font-size:14px;padding:7px 2px}.between{gap:4px}}
</style>
<main>
<nav><a href="RESULTS.md">← 查看报告</a><small>跨境 ETF · L-370</small></nav>
<h1><span>回撤减小，</span><span>是因为仓位低吗？</span></h1>
<p>2022 年 6 月至 2026 年 11 月，初始十万元。对比溢价提示后暂卖五日、持有不动和保持平均仓位的账户。</p>
<div class="filters">
<label>已有持仓<select id="fund">
<option value="513520">513520 · 华夏野村日经 225</option>
<option value="513000" selected>513000 · 易方达日经 225</option>
<option value="513500">513500 · 博时标普 500</option>
<option value="159612">159612 · 国泰标普 500</option>
</select></label>
<label>随机重排交易日期<select id="mode">
<option value="random">保持每年笔数与空仓天数</option>
<option value="grouped">同时保留连续交易段</option>
</select></label></div>
<section>
<div class="between"><h2>原账户与仓位对照</h2><small id="weight"></small></div>
<table><thead><tr><th>账户</th><th>期末（元）</th><th>最大回撤</th></tr></thead><tbody id="rows"></tbody></table>
<p id="note"></p>
<p>全期固定按实际平均仓位每天调回，年内固定按当年平均仓位调回。两种对照均事后计算，调仓不计费用。</p>
</section>
<section>
<div class="between"><h2>期末和回撤都不差于暂卖</h2><output id="both" for="fund mode"></output></div>
<p id="rank"></p>
<canvas id="plot" role="img" aria-label="随机账户期末金额及最大回撤分布。右上方代表期末更高、回撤更浅。"></canvas>
<p>每个蓝点代表一条重排路径，深色区域更密集。红圈标出原暂卖账户，右上方阴影内的路径同时达到两项表现。</p>
<p id="sample"></p>
</section>
<section><h2>如果少了最有利的一段</h2><p id="omit"></p>
<p>连续段按买回后下一交易日又卖出划分。保留连续段和剔除最佳段均为事后分析。重排比例无法代替独立验证，四只均维持原分级。</p></section>
</main>
<script>
const data=__DATA__;
const el=id=>document.getElementById(id);
const fmt=x=>Math.round(x).toLocaleString('zh-CN');
const pct=x=>Math.abs(x).toFixed(2)+'%';
const labels={hold:'持有不动',constant:'全期固定',annual:'年内固定',active:'提示后暂卖'};
function plot(){
 const c=el('plot'),d=data[el('fund').value],s=d[el('mode').value],a=d.accounts.active;
 const w=c.clientWidth,h=c.clientHeight,scale=window.devicePixelRatio||1;
 c.width=Math.round(w*scale);c.height=Math.round(h*scale);
 const g=c.getContext('2d');
 g.scale(scale,scale);
 const L=46,R=w-14,T=39,B=h-39;
 const vmax=Math.ceil(Math.max(...s.x,a.end/1000)/40)*40;
 const dmax=Math.ceil(Math.max(...s.y,-a.dd*10)/200)*200;
 const X=v=>L+(R-L)*v/vmax,Y=v=>T+(B-T)*v/dmax;
 const x=X(a.end/1000),y=Y(-a.dd*10);
 g.fillStyle='#e0eee6';g.fillRect(x,T,R-x,y-T);
 g.font='13px system-ui';g.fillStyle='#365469';g.strokeStyle='#dae3e6';
 g.fillText('最大回撤',7,19);
 g.textAlign='right';g.fillText('期末金额（万元）',R,19);
 for(let i=0;i<=4;i++){
   const t=Y(dmax*i/4),v=X(vmax*i/4);
   g.beginPath();g.moveTo(L,t);g.lineTo(R,t);g.stroke();
   g.textAlign='right';g.fillText((i?'−':'')+(dmax*i/40)+'%',L-5,t+4);
   g.textAlign='center';g.fillText(String(vmax*i/40),v,B+22);
 }
 g.fillStyle='rgba(22,83,137,.19)';
 s.x.forEach((v,i)=>g.fillRect(X(v)-1,Y(s.y[i])-1,2,2));
 g.strokeStyle='#9b3319';g.lineWidth=1.3;g.setLineDash([4,3]);
 g.beginPath();g.moveTo(x,T);g.lineTo(x,B);g.moveTo(L,y);g.lineTo(R,y);g.stroke();
 g.setLineDash([]);g.lineWidth=2.6;g.beginPath();g.arc(x,y,5,0,Math.PI*2);g.fillStyle='#fff';g.fill();g.stroke();
}
function draw(){
 const d=data[el('fund').value],s=d[el('mode').value],a=d.accounts.active;
 el('weight').textContent='全期平均仓位 '+pct(d.weight);
 el('rows').replaceChildren();
 for(const [k,v] of Object.entries(d.accounts)){
   const row=el('rows').insertRow();
   for(const text of [labels[k],fmt(v.end),'−'+pct(v.dd)]) row.insertCell().textContent=text;
 }
 const dd=a.dd-d.accounts.annual.dd;
 el('note').textContent='比年内固定仓位多 '+fmt(a.end-d.accounts.annual.end)+' 元，最大回撤'+(dd>0?'浅了':'深了')+Math.abs(dd).toFixed(2)+' 个百分点。';
 el('both').textContent=fmt(s.both)+' / 9,999';
 el('rank').textContent='仅看期末，'+fmt(s.win)+' 条路径达到或超过原账户。仅看回撤，'+fmt(s.safer)+' 条路径的回撤不比原账户深。';
 el('sample').textContent='共 '+d.trades+' 笔，分为 '+d.runs+' 段，空仓 '+d.cashDays+' 天。此对照组的期末中位数为 '+fmt(s.terminal[1])+' 元，最大回撤中位数为 '+pct(s.drawdown[1])+'。';
 const t=d.best;
 el('omit').textContent=t.start+' 至 '+t.end+' 共 '+t.size+' 笔。扣除该段对数增益，原账户相对持有'+(t.excluding>0?'仍领先 ':'落后 ')+pct(t.excluding)+'。';
 plot();
}
for(const id of ['fund','mode']) el(id).addEventListener('change',draw);
window.addEventListener('resize',plot);
draw();
</script>
</html>
