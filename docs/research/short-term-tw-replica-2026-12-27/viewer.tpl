<!doctype html>
<html lang="zh-CN">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>阴缩阳放与法人买盘｜两段台股回测</title>
<style>
*{box-sizing:border-box}
:root{color:#173444;background:#fcfbf6;font:16px/1.65 system-ui,sans-serif;font-variant-numeric:tabular-nums;--rule:#cbd4d0;--muted:#536570}
body{max-width:900px;margin:auto;padding:clamp(16px,5vw,50px)}
h1{font:700 clamp(25px,4.2vw,39px)/1.4 "Songti SC","Noto Serif CJK SC",serif;margin:24px 0 10px;text-wrap:balance}
a{color:#02695f;text-underline-offset:4px}
p{margin:.6em 0 1.25em}
nav,footer,#note,.axis,small{font-size:14px;color:var(--muted)}
nav{display:flex;justify-content:space-between;border-bottom:1px solid var(--rule);padding-bottom:14px}
#options{display:flex;flex-wrap:wrap;gap:12px 24px;align-items:center;border-top:2px solid;padding:18px 0 5px}
select{background:white;color:inherit;border:1px solid #899a9e;border-radius:4px;min-height:44px;max-width:100%;font:inherit;padding:6px 10px}
label{display:flex;align-items:center;gap:6px;min-height:44px}
input{width:19px;height:19px;accent-color:#02695f}
:focus-visible{outline:3px solid #994510;outline-offset:3px}
#note{min-height:2em}
.row,.ticks{display:grid;grid-template-columns:145px 1fr 108px;gap:12px;align-items:center}
.axis{grid-column:2;display:flex;justify-content:space-between;position:relative}
.axis span:nth-child(2){position:absolute;left:50%;transform:translateX(-50%)}
.row{--ink:#02695f;border-bottom:1px solid var(--rule);padding:14px 0 18px;row-gap:2px}
.row:last-child{--ink:#994510}
h2{font-size:17px;margin:0}
strong{text-align:right;font-size:23px;color:var(--ink)}
.track{position:relative;min-height:54px;display:flex;align-items:center;background:linear-gradient(transparent calc(50% - .5px),var(--rule) calc(50% - .5px) calc(50% + .5px),transparent calc(50% + .5px))}
.track:before{content:"";position:absolute;inset:0 50% 0 auto;border-left:1px dashed #617782}
.band,.dot{position:absolute;background:var(--ink)}
.band{height:4px}
.dot{width:14px;height:14px;border-radius:50%;box-shadow:0 0 0 2px #fcfbf6;transform:translateX(-50%)}
.row:last-child .dot{border-radius:0;transform:translateX(-50%) rotate(45deg)}
small{grid-column:2/-1}
.detail{grid-column:2/-1}
footer{margin-top:20px}
@media(max-width:680px){
.row,.ticks{grid-template-columns:1fr auto;gap:4px}
.axis,.track,.detail,small{grid-column:1/-1}
.track{grid-row:2;min-height:40px}
#options{gap:2px}
select{width:100%}
strong{font-size:21px}
}
</style>
<main>
<nav><a href="RESULTS.md">← 回测报告</a> <a href="../short-term-tw-flow-2026-12-26/RESULTS.md">原样本 L-266</a></nav>
<h1>阴缩阳放时，法人更常净买吗？</h1>
<p>把同日涨幅、成交额和末根方向相近的台股配成对。点是两组平均值之差，横线是 95% 描述区间。零线右侧表示前一组更高，单位为百分点。</p>
<div id="options">
<select id="metric" aria-label="比较指标">
<optgroup label="三大法人合计">
<option value="A">十日净买比例</option>
<option value="twoA">前后五日都净买的比例</option>
<option value="share">十日净买股数占成交量比重</option>
<option value="nextA">随后五日净买比例</option>
<option value="continue">此前都净买，随后仍净买的比例</option>
</optgroup>
<optgroup label="十日分项">
<option value="F">外资净买比例</option>
<option value="T">投信净买比例</option>
<option value="D">自营商净买比例</option>
<option value="B">外资与投信同时净买比例</option>
</optgroup>
<optgroup label="五日扣费后平均收益">
<option value="P">阴缩阳放对其他走势</option>
<option value="both">外资与投信都买对其余</option>
<option value="PB">形态内两类都买对其余</option>
<option value="PN">形态内两类都未净买对其余</option>
</optgroup>
</select>
<label id="spacing"><input id="gap" type="checkbox">同一形态股至少间隔 15 个交易日</label>
</div>
<div aria-live="polite">
<p id="note"></p>
<div id="plot"></div>
</div>
<footer>两段历史分开统计，先算同日均值，再按日期等权。区间未经多重校正。法人合计无法识别单一账户，也无法确认建仓意图。</footer>
</main>
<script>
const periods=__DATA__
const metric=document.querySelector('#metric'),gap=document.querySelector('#gap')
const money={P:'形态股',both:'两类都买',PB:'两类都买',PN:'两类均未净买'}
function draw(){
 const k=metric.value, trade=Object.hasOwn(money,k)
 document.querySelector('#spacing').style.display=trade?'none':'flex'
 document.querySelector('#note').textContent=trade?'次日开盘买入，持有五个交易日。四项收益检验做 Holm 校正，使用全部匹配对。':
 (k==='continue'?'仅看两股此前十日都获合计净买，且随后五日披露齐全的配对。':k==='share'?'每只股票的十日净买股数除以同期成交股数，负值代表净卖。':'形态股与未出现该形态的股票比较，净买股数须大于零。')
 const rows=periods.map(a=>trade?a.returns[k==='both'?'B':k]:a[gap.checked?'spaced':'all'][k])
 const max=Math.ceil(Math.max(...rows.flatMap(r=>r.ci.map(Math.abs)))*1.1*2)/2
 const pos=v=>50+50*v/max
 const fmt=v=>(v>0?'+':v<0?'−':'')+Math.abs(v).toFixed(trade?3:2)
 const val=v=>(trade||v<0?fmt(v):v.toFixed(2))+'%'
 const dates=['2025 年 7–12 月','2026 年 1–5 月']
 document.querySelector('#plot').innerHTML='<div class="ticks"><div class="axis"><span>−'+max+'</span><span>0</span><span>+'+max+'</span></div></div>'+rows.map((r,i)=>
 '<section class="row"><h2>'+dates[i]+'</h2><div class="track" aria-hidden="true"><i class="band" style="left:'+pos(r.ci[0])+'%;width:'+(pos(r.ci[1])-pos(r.ci[0]))+'%"></i><i class="dot" style="left:'+pos(r.diff)+'%"></i></div><strong>'+fmt(r.diff)+'</strong>'+
 '<div class="detail">'+(trade?money[k]:'形态股')+' '+val(r.treated)+'　对照 '+val(r.control)+'</div>'+
 '<small>区间 '+fmt(r.ci[0])+' 至 '+fmt(r.ci[1])+'　'+r.n.toLocaleString('zh-CN')+' 对 / '+r.days+' 日'+(trade?'　Holm p = '+r.holm.toFixed(4):'')+'</small></section>').join('')
}
metric.onchange=gap.onchange=draw
draw()
</script>
</html>
