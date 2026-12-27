<!doctype html>
<html lang="zh-CN">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>一月预增，早报还是晚报？ · L-295</title>
<style>
*{box-sizing:border-box}
body{margin:0;background:#f4f7fb;color:#172c47;font:16px/1.65 'PingFang SC','Microsoft YaHei',sans-serif;font-variant-numeric:tabular-nums}
main{max-width:925px;margin:auto;padding:20px clamp(12px,4vw,42px) 56px}
nav,.line{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px}
nav,.hint{font-size:14px;color:#51637a}
a{color:#184d88;text-underline-offset:4px}
h1{font-size:clamp(26px,5vw,40px);line-height:1.2;margin:26px 0 12px;letter-spacing:-.03em}
h2{font-size:20px;margin:0}
p{max-width:46em;margin:8px 0 16px}
article{background:white;padding:clamp(12px,3.5vw,30px);border-radius:14px}
.buttons{display:flex;gap:5px;flex-wrap:wrap;margin:0 0 14px}
button{min-height:44px;padding:6px 14px;border:1px solid #cad8e7;border-radius:7px;background:white;color:#204061;font:inherit;cursor:pointer}
button:hover{background:#e9f2ff}
button[aria-pressed=true]{background:#183b64;border-color:#183b64;color:white}
button:focus-visible{outline:3px solid #b9700b;outline-offset:2px}
#story{font-size:17px;min-height:3.3em}
.year{display:grid;grid-template-columns:3em 1fr 6em;gap:10px;align-items:center;line-height:1.95}
.year b{text-align:right;font-weight:600}
.late{color:#9f4014}.early{color:#175a9c}
.track{height:14px;position:relative;background:#f7f9fc}
.track:before{content:"";position:absolute;inset-block:-8px;left:50%;width:1px;background:#93a7be}
i{position:absolute;height:100%;top:0;background:currentColor}
.legend{display:flex;justify-content:space-between;margin:18px 0 5px;font-size:14px}
small{font-size:14px;color:#495f77}
section{margin:28px 0 0}
table{width:100%;font-size:15px;border-collapse:collapse;text-align:right}
th,td{padding:9px 5px;border-bottom:1px solid #d6dfe9}
thead th{font-weight:500;color:#465e75;font-size:14px}
th:first-child{text-align:left}
td:nth-child(3){font-weight:650}
.pos{color:#af273b}.neg{color:#006953}
@media(max-width:580px){
 .year{font-size:14px;grid-template-columns:2.6em 1fr 4.8em;gap:5px}
 .buttons{gap:4px}
 button{font-size:14px;flex:auto;padding:6px 4px}
 #story{font-size:15px}
 td,th,thead th{padding:9px 1px;font-size:13px}
 .legend{font-size:13px}
}
@media(max-width:365px){td,th,thead th{font-size:12px}button{font-size:13px}}
</style>
<main>
<nav><span>沪深 A 股 · L-295</span><a href="RESULTS.md">查看完整报告 ↗</a></nav>
<h1>一月预增，早报还是晚报？</h1>
<p>按公告日期分为 1 至 15 日和 16 日至月底。等公告日或其后第一个交易日收盘，下一交易日开盘买入，持有十个交易日。</p>
<article>
<div class="buttons" role="group" aria-label="选择比较口径">
<button data-key="net" aria-pressed="true">十日净均</button>
<button data-key="industry" aria-pressed="false">减同行毛均</button>
<button data-key="peerDelta" aria-pressed="false">减相似股净均</button>
</div>
<div id="story" aria-live="polite"></div>
<div class="legend"><b class="early">← 上半月领先</b><span>差值（百分点）</span><b class="late">下半月领先 →</b></div>
<div id="chart"></div>
<p id="note" class="hint"></p>
<small>每年先算下半月减上半月，再对有两组信号的年份等权。上图共用刻度。每根柱表示同年两组之差，不能据此在月初预知月末回报。</small>
</article>
<section>
<h2>十条规则，扣费后各赚多少？</h2>
<p class="hint">按信号日等权。净均为百分比，与同行、相似股的差值为百分点。强弱按当日涨幅是否超过合格股票平均值划分。</p>
<table aria-label="十日回测及两种对照">
<thead><tr><th>预增时间</th><th>天数</th><th>净均</th><th>比同行</th><th>比相似股</th></tr></thead>
<tbody id="rules"></tbody></table>
<p class="hint">相似股按同日开收盘表现、此前走势、市值及相对成交额匹配，只比较能找到近邻的记录。同行对照不扣费，相似股和预增股均扣费。两次检索有差异，详见报告。</p>
</section>
</main>
<script>
const {tests,contrast}=__DATA__;
const $=id=>document.getElementById(id);
const pp=x=>(x<0?'−':x>0?'+':'')+(Math.abs(x)*100).toFixed(Math.abs(x)<0.00005 ? 3 : 2);
const labels={J:'一月全部',E:'上半月',L:'下半月',ES:'上半月强',EW:'上半月弱',LS:'下半月强',LW:'下半月弱',P4:'四月',P7:'七月',P10:'十月'};
const desc={net:'两组均扣除费用与滑点。组内先按同一信号日等权，再按日期等权。',industry:'分别减去同期同行业股票的毛收益，再比较两段。每个对照至少五只。',peerDelta:'先减去同日最多三只相似股票的扣费后收益，再比较两段。没有匹配的记录不参与。'};
const max=Math.max(...Object.values(contrast).flatMap(x=>Object.values(x.byYear).map(Math.abs)));
function draw(key){
 const r=contrast[key];
 $('story').innerHTML='<b>'+r.n+' 年中，下半月有 '+r.positive+' 年领先，平均差为 '+pp(r.diff)+' 个百分点。</b><br>上半月均值 '+pp(r.early)+(key==='net'?'%':' 个百分点')+'，下半月 '+pp(r.late)+(key==='net'?'%':' 个百分点')+'。';
 $('chart').innerHTML=Object.entries(r.byYear).map(([year,v])=>{
   const w=50*Math.abs(v)/max,tone=v<0?'early':'late';
   return '<div class="year"><span>'+year+'</span><div class="track" aria-hidden="true"><i class="'+tone+'" style="left:'+(v<0?50-w:50)+'%;width:'+w+'%"></i></div><b class="'+tone+'">'+pp(v)+'</b></div>';
 }).join('');
 $('note').textContent=desc[key];
}
const cell=(x,suffix='')=>'<td class="'+(x<0?'neg':'pos')+'">'+pp(x)+suffix+'</td>';
$('rules').innerHTML=Object.entries(labels).map(([k,name])=>{
 const [n,net,industry,near]=tests[k];
 return '<tr><th scope="row">'+name+'</th><td>'+n+'</td>'+cell(net,'%')+cell(industry)+cell(near)+'</tr>';
}).join('');
for(const b of document.querySelectorAll('button'))b.onclick=()=>{
 for(const t of document.querySelectorAll('button'))t.setAttribute('aria-pressed',String(t===b));
 draw(b.dataset.key);
};
draw('net');
</script>
</html>
