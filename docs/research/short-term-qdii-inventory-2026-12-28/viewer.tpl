<!doctype html>
<html lang="zh-CN">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>跨境 ETF · 暂卖与持有</title>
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
#edge{font-size:28px;font-weight:700}
select{min-width:0}
figure{margin:18px 0 6px;position:relative;padding-left:47px}
svg{width:100%;height:clamp(172px,28vw,288px);display:block;overflow:visible}
path,line{fill:none;stroke:var(--pine);stroke-width:2;vector-effect:non-scaling-stroke}
#passive{stroke:var(--rust);stroke-dasharray:5 3}
#grid{stroke:var(--rule);stroke-width:1}
#guide{stroke:var(--ink);stroke-width:1}
#axis span{font-size:13px;position:absolute;left:0;transform:translateY(-50%);color:var(--muted)}
#cursor{width:100%;accent-color:var(--pine);margin:0;height:40px;display:block}
#readout{background:var(--soft);padding:10px 12px}
#activeValue{color:var(--pine)}
#holdValue{color:var(--rust)}
summary{cursor:pointer}
@media(max-width:620px){.controls{grid-template-columns:1fr;gap:8px}main{padding:16px}.between{gap:5px}#edge{font-size:25px}}
</style>
<main>
<nav><a href="RESULTS.md">← 查看报告</a><small>跨境 ETF · L-369</small></nav>
<h1><span>提示溢价后，</span><span>暂卖能多赚吗？</span></h1>
<p>已有十万元持仓，收到提示后次日收盘卖出，五个交易日后用余款买回。四只基金均未达到观察门槛。</p>
<div class="controls">
<label>已有持仓<select id="fund">
<option value="513520">513520 · 华夏野村日经 225</option>
<option value="513000">513000 · 易方达日经 225</option>
<option value="513500">513500 · 博时标普 500</option>
<option value="159612">159612 · 国泰标普 500</option>
</select></label>
<label>交易情景<select id="mode">
<option value="main">原规则 · 单边 10 基点</option>
<option value="free">零费用</option>
<option value="double">双倍费用</option>
<option value="delay">卖出与买回都推迟一天</option>
<option value="strict">停复牌公告日不交易</option>
<option value="tick">卖低、买高各 0.001 元</option>
</select></label>
</div>
<section>
<div class="between"><h2>期末比持有多赚或少赚</h2><output id="edge" for="fund mode"></output></div>
<p id="detail"></p>
<div class="between"><small>账户市值（万元）</small><small>实线为暂卖，虚线为持有</small></div>
<figure>
<div id="axis"></div>
<svg viewBox="0 0 800 300" preserveAspectRatio="none" role="img" aria-label="暂卖和持有的逐日市值，拖动下方日期可读数">
<path id="grid" d="M0 0H800M0 100H800M0 200H800M0 300H800"></path>
<path id="passive"></path><path id="active"></path>
<line id="guide" y1="0" y2="300"></line>
</svg>
</figure>
<label class="between" for="cursor">查看交易日 <output for="cursor" id="date"></output></label>
<input type="range" id="cursor" min="0" step="1">
<div id="readout" class="between"><b id="activeValue"></b><b id="holdValue"></b></div>
<p id="risk"></p>
</section>
<section><h2>为什么跳过新买入和暂卖不同？</h2>
<p>跳过新交易省下双边成本，暂卖原持仓则要额外支付这笔钱。每边收 10 基点，忽略整手和尾款时，买回价要比卖价低约 0.20% 才能买回原份额。</p>
<p>每种情景都从 2022-06-01 开始，至 2026-11-27 结束。按整百份买回，不补款，空仓不计息。情景之间仅改变所选条件。使用历史日线，未验证真实成交。</p></section>
</main>
<script>
const data=__DATA__;
const el=id=>document.getElementById(id);
const yuan=n=>Math.round(n).toLocaleString('zh-CN')+' 元';
const slider=el('cursor');
slider.max=data.days.length-1;
slider.value=slider.max;
let fund,mode;
function read(){
 const i=Number(slider.value);
 const x=800*i/Number(slider.max);
 el('date').textContent=data.days[i];
 slider.setAttribute('aria-valuetext',data.days[i]);
 el('guide').setAttribute('x1',x);
 el('guide').setAttribute('x2',x);
 el('activeValue').textContent='暂卖 '+yuan(mode.values[i]);
 el('holdValue').textContent='持有 '+yuan(fund.hold[i]);
}
function draw(){
 fund=data.funds[el('fund').value];
 mode=fund.cases[el('mode').value];
 el('edge').textContent=(mode.edge<0?'−':'+')+yuan(Math.abs(mode.edge));
 el('edge').style.color=mode.edge<0?'var(--rust)':'var(--pine)';
 el('detail').textContent='完成 '+mode.done+' 次暂卖，其中 '+mode.less+' 次买回份额减少，'+mode.late+' 次推迟买回。';
 el('risk').textContent='全期最大回撤为暂卖 '+Math.abs(mode.dd).toFixed(2)+'%，持有 '+Math.abs(mode.holdDD).toFixed(2)+'%。';
 const all=mode.values.concat(fund.hold);
 const lo=Math.floor(Math.min(...all)/10000);
 const step=Math.ceil((Math.max(...all)/10000-lo)/3);
 const line=a=>a.map((v,i)=>(i?'L':'M')+(i*800/(a.length-1)).toFixed(2)+' '+(300-(v/10000-lo)*100/step).toFixed(2)).join('');
 el('active').setAttribute('d',line(mode.values));
 el('passive').setAttribute('d',line(fund.hold));
 el('axis').replaceChildren();
 for(let i=0;i<=3;i++){
   const node=document.createElement('span');
   node.style.top=(100-i*100/3)+'%';
   node.textContent=(lo+i*step)+' 万';
   el('axis').append(node);
 }
 read();
}
for(const id of ['fund','mode']) el(id).addEventListener('change',draw);
slider.addEventListener('input',read);
draw();
</script>
</html>
