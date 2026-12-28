<!doctype html>
<html lang="zh-CN">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>跨境 ETF · 八只基金暂卖对照</title>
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
.controls{display:grid;grid-template-columns:1fr 1fr;gap:16px}
#combined{font-weight:700;font-size:24px}
h3{font-size:16px;margin:15px 0 6px}
.row{display:grid;grid-template-columns:minmax(145px,30%) 1fr 115px;align-items:center;gap:12px;margin:9px 0}
.row b{text-align:right}
.track{position:relative;background:#e5ebe9;height:13px}
.track:before{content:'';position:absolute;left:50%;top:-3px;bottom:-3px;width:1px;background:#3f5868}
.track i{position:absolute;top:0;height:100%}
#info{padding:10px 12px;background:var(--soft);color:var(--ink)}
#detail{font-size:16px;color:var(--ink)}
#tip{margin-top:18px}
table{width:100%;border-collapse:collapse;font-variant-numeric:tabular-nums}
td,th{text-align:right;border-bottom:1px solid var(--rule);padding:7px 3px;font-size:14px}
td:first-child,th:first-child{text-align:left}
@media(max-width:650px){main{padding:16px}.controls{grid-template-columns:1fr;gap:10px}.row{grid-template-columns:1fr auto;gap:4px;margin:14px 0;font-size:14px}.track{grid-row:2;grid-column:1/-1;height:10px}.between{gap:4px}th,td{font-size:13px}}
</style>
<main>
<nav><a href="RESULTS.md">← 查看报告</a><small>跨境 ETF · L-371</small></nav>
<h1><span>溢价提示后暂卖，</span><span>换一批基金还有效吗？</span></h1>
<p>每只初始持仓十万元，提示后次日收盘卖出，五个交易日后用账户余额买回。按原规则，八只中三只跑赢持有，均未达到观察门槛。</p>
<div class="controls">
<label>交易情景<select id="mode">
<option value="main">原规则 · 单边 10 基点</option>
<option value="free">零费用</option>
<option value="double">双倍费用</option>
<option value="delay">卖出与买回都推迟一天</option>
<option value="strict">停复牌公告日不交易</option>
<option value="tick">卖低、买高各 0.001 元</option>
</select></label>
<label>查看哪只基金的明细<select id="fund"></select></label>
</div>
<section>
<div class="between"><h2>新四只合计比持有</h2><output id="combined" for="mode"></output></div>
<p id="info"></p>
<small>每行是期末金额差。中线为零，向左少赚，向右多赚。</small>
<h3>本轮 · 纳指与欧洲</h3><div id="new"></div>
<h3>上轮 · 日经与标普</h3><div id="old"></div>
<p id="tip"></p>
</section>
<section>
<h2 id="name"></h2><p id="detail"></p>
<h3>原规则的收益从哪里来？</h3>
<small>下表固定为原规则。逐笔比较卖出日和买回日，数值是对数变化乘 100，可以相加。</small>
<table><thead><tr><th>相对持有的贡献</th><th>数值</th></tr></thead><tbody id="parts"></tbody></table>
<p>净值项为正表示空仓期间避开了净值下跌。价格偏离项还受境内外收盘时差等影响，不能直接解释为溢价回落。</p>
<div id="late"><h3>推迟一天，交易还是同一批吗？</h3><p id="overlap"></p></div>
</section>
<small>2022-06-01 至 2026-11-27。空仓零息。四只原账户与四只新账户共用历史时期，没有独立留出。压力情景只用来检查结果是否稳健。</small>
</main>
<script>
const data=__DATA__;
const el=id=>document.getElementById(id);
const money=v=>Math.round(Math.abs(v)).toLocaleString('zh-CN')+' 元';
const sign=v=>v<0?'−':v>0?'+':'';
const val=v=>sign(v)+Math.abs(v).toFixed(3);
const paint=v=>v>=0?'var(--pine)':'var(--rust)';
const series=[...data.slice(4),...data.slice(0,4)];
for(const d of series) el('fund').add(new Option(d.code+' · '+d.name,d.code));
el('fund').value='159941';
function draw(){
 const key=el('mode').value;
 const all=series.map(r=>r.cases[key].edge);
 const max=Math.max(...all.map(Math.abs));
 const sum=all.slice(0,4).reduce((a,b)=>a+b,0);
 el('combined').textContent=sign(sum)+money(sum);
 el('combined').style.color=paint(sum);
 el('info').textContent='新四只中有 '+all.slice(0,4).filter(x=>x>0).length+' 只跑赢持有。原四只合计'+(all.slice(4).reduce((a,b)=>a+b,0)>=0?'多赚 ':'少赚 ')+money(all.slice(4).reduce((a,b)=>a+b,0))+'。';
 el('new').replaceChildren();el('old').replaceChildren();
 series.forEach((d,i)=>{
   const row=document.createElement('div');
   row.className='row';
   const label=document.createElement('span');
   label.textContent=d.code+' '+d.name;
   const track=document.createElement('div');
   track.className='track';
   const bar=document.createElement('i');
   const n=all[i];
   bar.style.width=50*Math.abs(n)/max+'%';
   bar.style.left=50+50*Math.min(n,0)/max+'%';
   bar.style.background=paint(n);
   track.append(bar);
   const gain=document.createElement('b');
   gain.style.color=paint(n);
   gain.textContent=sign(n)+money(n);
   row.append(label,track,gain);
   el(i<4?'new':'old').append(row);
 });
 el('tip').textContent=key==='delay'?'推迟一天会改变下次能接到的提示，不能据此改选进场日期。':'各情景只改一项假设，每次按整百份买回，不额外补款。';
 const d=series.find(x=>x.code===el('fund').value),a=d.cases[key];
 el('name').textContent=d.code+' · '+d.name;
 el('detail').textContent='当前情景完成 '+a.done+' 笔，暂卖期末 '+money(a.wealth)+'，持有期末 '+money(a.hold)+'。';
 el('parts').replaceChildren();
 for(const [k,title] of [['nav','净值变化'],['other','价格相对净值的偏离'],['fee','双边费用'],['rounding','整手与现金尾款'],['total','相对持有合计']]){
   const tr=el('parts').insertRow();
   tr.insertCell().textContent=title;
   tr.insertCell().textContent=val(d.attr[k]);
 }
 el('late').hidden=!d.shift;
 if(d.shift) el('overlap').textContent='原规则 '+d.cases.main.done+' 笔，推迟后 '+d.cases.delay.done+' 笔，只有 '+d.shift.common.length+' 笔来自相同提示日。按对数变化乘 100 计算，共同提示贡献 '+val(d.shift.sameLog)+'，其余换单贡献 '+val(d.shift.selectionLog)+'，另有余款差异。';
}
el('mode').addEventListener('change',draw);
el('fund').addEventListener('change',draw);
draw();
</script>
</html>
