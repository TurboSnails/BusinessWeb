<!doctype html>
<html lang="zh-CN">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>除息后再买，填息有用吗？ · L-294</title>
<style>
*{box-sizing:border-box}
:root{color:#182739;background:#fff;font:16px/1.62 'PingFang SC','Microsoft YaHei',sans-serif;font-variant-numeric:tabular-nums;--line:#dce3e6;--ink:#123e56;--muted:#536673}
main{max-width:940px;margin:auto;padding:20px clamp(14px,4vw,40px) 60px}
nav,.row,.legend,.switch,header{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px}
nav,small,.legend,.muted{font-size:14px;color:var(--muted)}
a{text-underline-offset:4px;color:var(--ink)}
h1{font-size:clamp(24px,5vw,38px);letter-spacing:-.035em;line-height:1.25;margin:26px 0 12px}
h2{font-size:20px;margin:0}
p{max-width:47em;margin:8px 0 18px}
.switch{justify-content:flex-start;gap:0;border-bottom:1px solid var(--line)}
button{font:inherit;cursor:pointer;min-height:46px;border:0;background:transparent;padding:7px 16px;color:var(--muted)}
button:hover{background:#e7f2f6}
button[aria-pressed=true]{color:#07476d;font-weight:650;box-shadow:inset 0 -3px #126890}
button:focus-visible{outline:3px solid #be741b;outline-offset:-3px}
table{width:100%;border-collapse:collapse;text-align:right;margin:14px 0 8px}
td,th{padding:10px 8px;border-bottom:1px solid var(--line)}
thead th{font-size:14px;font-weight:450;color:var(--muted);vertical-align:bottom}
th:first-child{text-align:left}
#matrix td:nth-child(4){font-weight:700}
tbody th{font-weight:500}
.up{color:#b82536}.down{color:#00705e}
section{margin-top:30px}
article{background:#f0f5f7;border-radius:12px;padding:22px;margin-top:30px}
.pick{display:flex;gap:4px;flex-wrap:wrap;margin:12px 0}
.pick button{padding:6px 13px;border-radius:6px}
.pick [aria-pressed=true]{background:var(--ink);color:white;box-shadow:none}
.legend{margin:8px 0}
.bar{display:grid;grid-template-columns:3em 1fr 6em;gap:8px;align-items:center;line-height:2.05;font-size:15px}
.bar b{text-align:right}
.track{position:relative;height:13px}
.track:before{content:"";position:absolute;left:50%;width:1px;inset-block:-9px;background:#95a5af}
.bar i{position:absolute;height:100%;top:0;background:currentColor}
.row{padding:9px 0;border-bottom:1px solid #ccdade;gap:6px}
.grid{display:grid;grid-template-columns:1fr 1fr;gap:42px;margin-top:12px}
.grid p{font-size:14px;color:var(--muted)}
#detail{min-height:3em}
@media(max-width:680px){
 .grid{grid-template-columns:1fr;gap:18px}
 article{padding:16px 12px}
 td,th{padding:9px 3px;font-size:14px}
 thead th{font-size:13px}
 .pick{justify-content:space-between;gap:0}
 .pick button{font-size:14px;padding:5px 8px}
 .switch button{font-size:15px;padding:6px 10px}
}
@media(max-width:400px){
 td,th{font-size:12px;padding-inline:1px}
 .pick button{padding-inline:6px;font-size:13px}
 .switch button{font-size:14px}
}
</style>
<main>
<nav><span>L-294 · 沪深 A 股</span><a href="RESULTS.md">回到研究报告 ↗</a></nav>
<h1>除息后再买，填息有用吗？</h1>
<p>假设登记日收盘 10 元，每股派 0.30 元，除息参考价为 9.70 元。观察除息日收盘落在哪一档，下一交易日开盘才买，持有五个交易日。买方领不到这次分红。</p>
<div class="switch" role="group" aria-label="派息率范围">
<button data-filter="" aria-pressed="true">全部纯现金分红</button>
<button data-filter="H" aria-pressed="false">单次派息率 ≥ 3%</button>
</div>
<table aria-label="可比事件及五日回测收益">
<thead><tr><th>收盘状态</th><th>可比笔数</th><th>毛均</th><th>净均</th><th>滑点加倍</th></tr></thead>
<tbody id="matrix"></tbody></table>
<p class="muted">完全填息指收盘 ≥ 10 元，部分填息在 9.70 元和 10 元之间，持平或弱指收盘 ≤ 9.70 元。先按同日等权，再按信号日等权。未买到计零。</p>
<article>
<h2>按填息状态查看逐年收益</h2>
<div class="pick" role="group" aria-label="填息状态">
<button data-state="A" aria-pressed="true">合计</button>
<button data-state="F" aria-pressed="false">完全填息</button>
<button data-state="M" aria-pressed="false">部分填息</button>
<button data-state="W" aria-pressed="false">持平或弱</button>
</div>
<div id="detail" aria-live="polite"></div>
<div class="grid">
<div>
<div class="legend"><span>按除息日归年</span><span>五日净均</span></div>
<div id="bars"></div>
<p>2015 年 9 月至 2023 年 8 月。各组共用刻度，左侧为负。没有可比日的年份留空。</p>
</div>
<div>
<div class="legend"><span>减去同日对照毛收益</span><span>百分点</span></div>
<div id="edges"></div>
<div class="legend" style="margin-top:22px"><span>百万账户累计损益</span><span>元</span></div>
<div id="book"></div>
<p id="risk"></p>
</div>
</div>
</article>
<section aria-label="高派息且完全填息的敏感性">
<h2>少了华阳股份这一天呢？</h2>
<p>单次派息率至少 3% 且完全填息的组合仅有 27 个信号日。华阳股份这笔五日净收益达 29.07%。下面按该组五日净收益从高到低剔除信号日。</p>
<table aria-label="高派息完全填息组集中度对照"><thead><tr><th>样本</th><th>净均</th><th>比风格</th><th>比同行</th><th>比量价</th></tr></thead>
<tbody id="cuts"></tbody></table>
<p class="muted">后三列为相对同日对照的差值，单位为百分点。去掉最佳三天后，净收益仍为正，但三项差值都转负。事后剔除只用来检查结果是否集中。</p>
</section>
<p class="muted">账户按前期流动性每天最多买五只，单只不超过净值 2%，现金零息。账户包含全部合格信号，事件表只保留三类对照都齐全的记录。校正 p 只覆盖本轮八项探索。</p>
</main>
<script>
const data=__DATA__,names={A:'合计',F:'完全填息',M:'部分填息',W:'持平或弱'};
const $=id=>document.getElementById(id),tone=x=>x<0?'down':x>0?'up':'';
function val(x,money=false,unit='%'){
 const amount=money?Math.round(Math.abs(x)).toLocaleString('zh-CN'):(Math.abs(x)*100).toFixed(3);
 return '<span class="'+tone(x)+'">'+(x<0?'−':x>0?'+':'')+amount+(money?'':unit)+'</span>';
}
let state='A',filter='';
const range=Math.max(...Object.values(data).flatMap(x=>Object.values(x.years).map(Math.abs)));
const hf=data.HF;
$('cuts').innerHTML=[[hf.net,...hf.edge],...hf.cuts.map(x=>[x.net,x.style,x.industry,x.tape])].map(([net,...edges],i)=>
 '<tr><th scope="row">'+['全部 27 天','去最佳一天','去最佳三天'][i]+'</th><td>'+val(net)+'</td>'+edges.map(x=>'<td>'+val(x,false,'')+'</td>').join('')+'</tr>').join('');
function draw(){
 $('matrix').innerHTML=Object.entries(names).map(([id,name])=>{
 const x=data[filter+id];
 return '<tr><th scope="row">'+name+'</th><td>'+x.n.toLocaleString('zh-CN')+'</td><td>'+val(x.gross)+'</td><td>'+val(x.net)+'</td><td>'+val(x.double)+'</td></tr>';
 }).join('');
 const x=data[filter+state];
 $('detail').innerHTML='<b>'+(filter?'单次派息率 ≥ 3%':'全部纯现金分红')+' · '+names[state]+'</b>　'+x.days+' 个信号日，五日净均 '+val(x.net)+'，校正 p 为 '+x.holm.toFixed(4)+'。';
 $('bars').innerHTML=Array.from({length:9},(_,j)=>{
 const y=j+2015,v=x.years[y],size=v==null?0:Math.abs(v)/range*50;
 return '<div class="bar"><span>'+y+'</span><div class="track" aria-hidden="true"><i class="'+tone(v)+'" style="left:'+(v<0?50-size:50)+'%;width:'+size+'%"></i></div><b>'+(v==null?'—':val(v))+'</b></div>';
 }).join('');
 const rows=(labels,arr,money)=>labels.map((label,j)=>'<div class="row"><span>'+label+'</span><b>'+val(arr[j],money,'')+'</b></div>').join('');
 $('edges').innerHTML=rows(['市值和动量','同行业','当日量价'],x.edge,false);
 $('book').innerHTML=rows(['原模拟','进出都晚一天','滑点加倍'],x.profit,true);
 $('risk').textContent='原模拟平均仓位 '+(x.exposure*100).toFixed(2)+'%，最大回撤 '+(-100*x.dd).toFixed(2)+'%。';
}
for(const b of document.querySelectorAll('button'))b.onclick=()=>{
 if(b.hasAttribute('data-state'))state=b.dataset.state;
 else filter=b.dataset.filter;
 for(const s of b.parentElement.children)s.setAttribute('aria-pressed',String(s===b));
 draw();
};
draw();
</script>
</html>
