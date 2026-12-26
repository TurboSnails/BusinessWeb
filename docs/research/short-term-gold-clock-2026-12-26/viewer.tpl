<!doctype html>
<html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>黄金 ETF · 开盘前后拆解</title>
<style>
*{box-sizing:border-box}body{margin:0;color:#282e30;background:#f6f5ef;font:16px/1.6 system-ui;font-variant-numeric:tabular-nums}main{max-width:840px;margin:auto;padding:24px 4%}
a{color:#80570a}header,.controls,.row{display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap}header,small,p{color:#5a6266}h1{font-size:clamp(23px,4vw,34px);line-height:1.25}h2{font-size:17px;margin:0}p{margin:8px 0 15px}
select{max-width:100%;font:inherit;border-radius:7px;padding:7px;border:1px solid #b9b7ad;background:white;color:inherit}
section{background:white;margin:15px 0;border:1px solid #deded7;border-radius:12px;padding:17px}
.b{display:grid;grid-template-columns:114px 1fr 76px;gap:10px;align-items:center;margin:14px 0}
.b strong{text-align:right}.track{position:relative;background:#f2f3ef;height:22px}.track:before{position:absolute;content:"";left:50%;height:100%;background:#9b9a90;width:1px}.track i{height:14px;top:4px;position:absolute}
#focus{font-size:21px;font-weight:bold}input{accent-color:#997423;max-width:100%}label{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin:15px 0 0}table{border-collapse:collapse;text-align:right;width:100%;font-size:14px}td,th{border-bottom:1px solid #e4e4dd;padding:5px}td:first-child,th:first-child{text-align:left}
#ticket{background:#faf8f2;border-radius:8px;padding:10px 12px;margin-top:10px}#ticket span{display:flex;justify-content:space-between;gap:8px}#ticket p{margin:6px 0 0}
@media(max-width:440px){#ticket span{font-size:14px;flex-wrap:wrap;margin:6px 0;gap:0 6px}#ticket span b{white-space:nowrap}section{padding:12px}.b{grid-template-columns:100px 1fr 64px;font-size:14px;gap:5px}th,td{padding:5px 2px;font-size:13px}}
</style>
<main>
<header><a href="RESULTS.md">← 研究报告</a>L-272 · 2019.09 — 2026.11</header>
<h1>金价变化发生在你买入之前吗？</h1>
<p>上海金午盘定价开始时，黄金 ETF 已收盘。用现货收盘与这次定价的差额分组，次日开盘才模拟买入。</p>
<div class="controls"><select id="code" aria-label="黄金 ETF"><option value="518880">华安 518880</option><option value="518800">国泰 518800</option></select>
<select id="signal" aria-label="偏离方向"><option value="U">正偏离 ≥ 10 基点</option><option value="D">负偏离 ≤ −10 基点</option><option value="N">中性 · 对照</option></select></div>
<section><div class="row"><h2 id="count"></h2><span id="focus"></span></div>
<div id="bars"></div><small>每笔平均，单位为基点。隔夜跳空发生在下单之前。按可见开收价计算，未验证收盘能否卖出。</small>
<label>每边成本 <input id="fee" type="range" min="0" max="10" value="3" step="0.5"><b id="cost"></b></label></section>
<section><h2>按买入年份查看</h2><table><thead><tr><th>年份</th><th>笔数</th><th>隔夜</th><th>日内毛</th><th>日内净</th></tr></thead><tbody id="annual"></tbody></table>
<small>2019 和 2026 为部分年份。调整成本仅作敏感性诊断。</small></section>
<section><div class="row"><h2>单日复盘</h2><select id="day" aria-label="信号日"></select></div><div id="ticket"></div></section>
</main>
<script>
const db=RAW_DATA,$=s=>document.getElementById(s),fmt=n=>(n>0?'+':'')+n.toFixed(2);
let rows,cost;
function vals(r){return [r[4]/r[3]-1,r[6]/r[5]-1,r[7]/r[6]-1,r[7]/r[6]*(10000-cost)/(10000+cost)-1].map(z=>10000*z)}
function means(rs){return [0,1,2,3].map(i=>rs.reduce((a,r)=>a+vals(r)[i],0)/rs.length)}
function reset(){
 rows=db[$('code').value].filter(r=>r[2]===$('signal').value);
 const last=$('day').value;
 $('day').replaceChildren(...rows.map(r=>new Option(r[0]+(r[8]==='blocked'?' · 退出警戒':''),r[0])));
 $('day').value=rows.some(r=>r[0]===last)?last:rows.at(-1)[0];draw()
}
function draw(){
 cost=Number($('fee').value);$('cost').textContent=cost+' 基点';
 const m=means(rows),max=Math.max(...m.map(Math.abs),1);
 $('count').textContent=rows.length+' 次 · 日内净均';$('focus').textContent=fmt(m[3])+' 基点';
 $('bars').innerHTML=['现货相对定价','隔夜跳空','日内毛收益','日内净收益'].map((s,i)=>'<div class="b"><span>'+s+'</span><div class="track"><i style="background:'+(i<2?'#b78a31':m[i]<0?'#bf5b3e':'#0c826c')+';width:'+Math.abs(m[i])/max*50+'%;left:'+(50+Math.min(0,m[i])/max*50)+'%"></i></div><strong>'+fmt(m[i])+'</strong></div>').join('');
 $('annual').innerHTML=Array.from({length:8},(_,i)=>2019+i).map(y=>{let rs=rows.filter(r=>r[1].startsWith(y));return '<tr><td>'+y+'</td><td>'+rs.length+'</td>'+means(rs).slice(1).map(x=>'<td>'+fmt(x)+'</td>').join('')+'</tr>'}).join('');detail()
}
function detail(){
 const r=rows[$('day').selectedIndex],v=vals(r);
 $('ticket').innerHTML=[['午盘定价 → 现货收盘',(r[3]/100).toFixed(2)+' → '+(r[4]/100).toFixed(2)],['买卖日',r[1]],['昨收 → 开盘 → 收盘',r.slice(5,8).map(x=>(x/1000).toFixed(3)).join(' → ')],['隔夜跳空',fmt(v[1])+' 基点'],['日内净收益',fmt(v[3])+' 基点']].map(([a,b])=>'<span>'+a+'<b>'+b+'</b></span>').join('')+(r[8]==='blocked'?'<p>收盘跌幅触及 9.5% 警戒线。报告另列退出顺延和全损压力。</p>':'')
}
$('fee').oninput=draw;$('day').onchange=detail;$('signal').onchange=$('code').onchange=reset;reset()
</script></html>
