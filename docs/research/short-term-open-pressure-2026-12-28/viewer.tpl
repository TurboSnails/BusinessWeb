<!doctype html>
<html lang="zh-CN">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>开盘与盘中 · 限价交易成本</title>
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
#bp{font-size:32px;letter-spacing:-1px;font-weight:700}
#keep{display:block;accent-color:var(--pine);width:100%;height:36px;margin:0}
#share{font-weight:700;font-size:20px}
.track{position:relative;height:16px;background:#e4e9e6;margin:7px 0}
.track:after{content:"";height:22px;width:1px;position:absolute;left:75%;top:-3px;background:var(--ink)}
.track i{position:absolute;top:0;bottom:0}
.row{margin-top:16px}
.row small{display:block}
#breakEven{background:var(--soft);padding:12px 16px;color:var(--ink)}
@media(max-width:560px){main{padding:16px}#bp{font-size:26px}}
</style>
<main>
<nav><a href="RESULTS.md">← 查看报告</a><small>印度 NSE · L-368</small></nav>
<h1><span>开盘没成交，</span><span>继续挂单划算吗？</span></h1>
<p>2020 年 1 月至 2023 年 10 月，共 862 个计划日。四种挂单留到收市，扣费后都亏损。</p>
<label>按成交额排名选择挂单
<select id="rule">
<option value="A买">前 30 名 · 折价买入再卖出</option>
<option selected value="A卖">前 30 名 · 溢价卖出再补回</option>
<option value="B买">第 31–100 名 · 折价买入再卖出</option>
<option value="B卖">第 31–100 名 · 溢价卖出再补回</option>
</select></label>
<p id="basis"></p>
<section>
<div class="between"><h2>每个计划日的净增益</h2><output id="bp" for="rule keep"></output></div>
<p id="base"></p>
<label class="between" for="keep">假设保留的盘中成交比例 <output id="share" for="keep"></output></label>
<input type="range" min="0" max="100" step="1" value="100" id="keep">
<div class="between"><small>仅开盘</small><small>挂到收市</small></div>
<p id="breakEven"></p>
<p>拖动滑块只会等比例缩放盘中盈亏，开盘成交保持不变。真实撤单可能来不及，也可能只留下亏损单。</p>
</section>
<section>
<h2>每一段贡献了多少？</h2>
<small>竖线为零，向左为亏损，向右为盈利。下方笔数和笔均按原始模拟成交统计。</small>
<div class="row"><div class="between">开盘成交 <b id="early"></b></div><div class="track"><i id="openBar"></i></div><small id="openInfo"></small></div>
<div class="row"><div class="between">盘中成交 <b id="later"></b></div><div class="track"><i id="lateBar"></i></div><small id="lateInfo"></small></div>
<p id="total"></p>
</section>
<section><h2>成交假设</h2>
<p>按昨收上下 1.5% 挂限价单。开盘穿过限价按开盘价成交，盘中才穿过按限价成交。均按收盘价反向交易，单边成本 15 基点。1 基点等于 0.01%。日线无法验证排队和成交。</p></section>
</main>
<script>
const data=__DATA__;
const el=id=>document.getElementById(id);
const bp=n=>(n<0?'−':n>0?'+':'')+Math.abs(n).toFixed(2)+' 基点';
const color=n=>n<0?'var(--rust)':'var(--pine)';
function bar(id,n){
  const s=el(id).style;
  s.width=Math.abs(n)*6+'%';
  s.left=(75+Math.min(0,n)*6)+'%';
  s.background=color(n);
}
function draw(){
  const key=el('rule').value,r=data[key],pct=Number(el('keep').value);
  const later=r.afterOpen*pct/100, net=r.atOpen+later;
  el('basis').textContent=key.endsWith('买')?'对照为保留现金，用含费限价预留资金。':'对照为持股不动，只计算卖出和补回的差额，不含原持仓涨跌。';
  el('bp').textContent=bp(net);
  el('bp').style.color=color(net);
  el('base').textContent='原规则挂到收市为 '+bp(r.bp)+'，未成交计零。';
  el('share').textContent=pct+'%';
  el('keep').setAttribute('aria-valuetext',pct+'%');
  el('breakEven').textContent=r.proRata===null?'仅开盘成交已经亏损，盘中成交进一步扩大亏损。':'按历史盈亏等比例估算，保留 '+(100*r.proRata).toFixed(2)+'% 的盘中成交就会抵消开盘收益。';
  el('early').textContent=bp(r.atOpen);
  el('later').textContent=bp(later);
  bar('openBar',r.atOpen);
  bar('lateBar',later);
  const info=(n,rate,m)=>n.toLocaleString('zh-CN')+' 笔，占全部挂单的 '+rate.toFixed(2)+'%，笔均 '+bp(m);
  el('openInfo').textContent=info(r.open,r.openRate,r.openMean);
  el('lateInfo').textContent=info(r.intraday,r.intraRate,r.laterMean);
  el('total').textContent='原有 '+r.verified.toLocaleString('zh-CN')+' 笔计划挂单，其中 '+r.idle.toLocaleString('zh-CN')+' 笔未成交。';
}
el('rule').addEventListener('change',draw);
el('keep').addEventListener('input',draw);
draw();
</script>
</html>
