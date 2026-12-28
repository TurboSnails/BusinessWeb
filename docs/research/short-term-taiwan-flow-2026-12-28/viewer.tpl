<!doctype html>
<html lang="zh-CN">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>台股投信买入榜 · 五日回测</title>
<style>
:root{--ink:#163444;--green:#006252;--red:#a13b24;--quiet:#4c6371;--line:#c9d3cf;--paper:#faf9f4;--light:#e2efea}
*{box-sizing:border-box}
body{margin:0;background:var(--paper);color:var(--ink);font:16px/1.62 system-ui,"PingFang SC","Microsoft YaHei",sans-serif}
main{max-width:920px;padding:24px 30px 60px;margin:auto}
nav,.toolbar,.pick{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap}
nav,p,.sub,label{color:var(--quiet);font-size:14px}
a{color:var(--green);text-underline-offset:4px}
h1{margin:24px 0 6px;font:700 clamp(24px,4vw,36px)/1.35 "Songti SC","Noto Serif CJK SC",serif}
h1 span{display:inline-block}
h2{font-size:19px;margin:0}
p{margin:6px 0 15px;max-width:68ch}
button,select{font:inherit;cursor:pointer;border:1px solid #647a82;background:white;color:var(--ink);border-radius:4px;min-height:44px;padding:6px 10px}
select{max-width:100%}
button:hover{background:var(--light)}
:focus-visible{outline:3px solid #8e480f;outline-offset:1px;position:relative;z-index:1}
table{table-layout:fixed;border-spacing:0;width:100%;font-size:15px}
td,th{text-align:right;padding:9px 6px;border-bottom:1px solid var(--line)}
thead th{font-weight:500;color:var(--quiet);font-size:14px}
th:first-child{text-align:left}
td,.n{font-variant-numeric:tabular-nums}
td{font-family:ui-monospace,"SFMono-Regular",Menlo,monospace}
#grid{border-top:2px solid var(--ink);margin-top:12px}
#grid tbody td{padding:3px}
#grid button{width:100%;font-weight:650;background:transparent;border:0;text-align:right;font-size:17px}
#grid button:hover{background:#e8ece7}
#grid button[aria-pressed=true]{background:var(--light);box-shadow:inset 0 0 0 2px var(--green)}
.plus{color:var(--green)}
.minus{color:var(--red)}
#grid thead span{display:none}
section{border-top:2px solid var(--ink);padding:17px 0;margin-top:22px}
#detail{background:white;padding:18px 20px}
#pair th:first-child{width:34%}
#pair thead th{font-size:13px}
#pair td{font-size:16px}
#pair tbody th{font-size:14px;font-weight:500}
#case{margin-top:12px}
.pick{margin:10px 0 3px;display:grid;grid-template-columns:44px 1fr 44px;max-width:410px}
.pick button{font-size:20px}
.pick button:disabled{border-color:var(--line);color:var(--quiet);cursor:default;background:transparent}
#tickets td,#tickets th{padding:9px 5px}
#tickets td:first-child{text-align:left}
#tickets th:nth-child(odd){width:18%}
#tickets tr:hover{background:var(--light)}
#note{min-height:24px;margin-bottom:6px}
#coverage{margin-top:13px}
#caption{margin:8px 0 2px}
@media(max-width:600px){
 main{padding:15px 12px 36px}
 #detail{padding:14px 10px}
 #grid thead span{display:block}
 #grid thead b{display:none}
 td,th,#tickets td,#tickets th{padding:8px 2px}
 #grid tbody td{padding:2px 1px}
 #grid button{font-size:14px;padding:6px 4px}
 #grid th:first-child{width:21%}
 #pair td,td,th,#pair tbody th{font-size:13px}
 #pair thead th{font-size:12px}
 #pair th:first-child{width:29%}
 .toolbar select{width:100%}
 .pick{max-width:none}
}
@media(max-width:370px){#grid button,#pair td,td{font-size:12px}#detail{padding:12px 6px}#pair th:first-child{width:29%}#grid button{padding:4px 3px}}
</style>
<main>
<nav><a href="RESULTS.md">← 回测报告</a><span>台股 · L-360</span></nav>
<h1>跟着投信买，<span>五天后赚多少？</span></h1>
<p>每天收盘后按投信净买入金额估算值排名，每榜最多五只。下一交易日开盘买入，持有五个交易日。各期单独回测，2025 年上半年为主样本。</p>
<div class="toolbar">
<h2>四个榜单，三个时期</h2>
<select id="metric" aria-label="比较指标">
<option value="main">入榜净收益 − 对照毛收益</option>
<option value="net">全部入榜的净收益</option>
<option value="equal">双方扣费后的收益差</option>
<option value="further">随后五日投信净买率差</option>
<option value="stressDiff">双倍滑点后相对毛对照</option>
<option value="lateDiff">晚一天进出后相对毛对照</option>
</select>
</div>
<p id="note"></p>
<table id="grid" aria-label="榜单和样本期，选择数字查看明细">
<thead><tr><th scope="col">投信榜</th><th scope="col">2025<b> </b><span></span>上半年</th><th scope="col">2025<b> </b><span></span>下半年</th><th scope="col">2026<b> </b><span></span>1–5 月</th></tr></thead>
<tbody></tbody></table>
<p id="caption"></p>
<section id="detail" aria-live="polite">
<h2 id="title"></h2>
<p id="desc"></p>
<table id="pair" aria-label="配对样本的收益和持续净买率"><thead><tr><th>配对比较</th><th>入榜</th><th>对照</th><th>差值</th></tr></thead><tbody></tbody></table>
<p id="coverage"></p>
<p id="risk"></p>
</section>
<section>
<h2>逐日核对入榜名单</h2>
<div class="pick">
<button id="prev" aria-label="上一信号日">←</button>
<select id="date" aria-label="选择信号日"></select>
<button id="next" aria-label="下一信号日">→</button>
</div>
<div aria-live="polite">
<p id="case"></p>
<table id="tickets" aria-label="当日入榜和对照股代码及五日收益"><thead><tr><th>入榜</th><th>净收益</th><th>对照</th><th>毛收益</th></tr></thead><tbody></tbody></table>
<p id="status"></p>
</div>
</section>
<p>明细按常规成本和次开买入显示。缺少匹配时保留入榜收益。佣金按单边 0.1425% 估算，卖出税 0.3%，单边滑点 0.1%。同股可以重复入榜，五日窗口重叠，均值无法直接换算为账户收益。</p>
<a href="RESULTS.md">阅读筛选标准和停牌核查 →</a>
</main>
<script>
const {segments,names}=__DATA__
const dates=['2025 年上半年','2025 年下半年','2026 年 1 至 5 月']
const titles=['当日','新买','连买','承接']
const descriptions=['按当天估算净买入金额排名。','此前四天每天均未净买，按当天估算净买入金额排名。','五天每天都净买，按五天合计净买金额排名。','五天每天都净买且外资五天合计净卖，按五天投信净买金额排名。']
const by=id=>document.getElementById(id)
const fmt=(n,p=3,sign=true)=>n==null?'—':(n<0?'−':n>0&&sign?'+':'')+Math.abs(n).toFixed(p)
const tone=n=>n<0?'minus':n>0?'plus':''
const stamp=n=>String(n).replace(/(....)(..)(..)/,'$1-$2-$3')
let row=0,col=0
const cell=()=>segments[col][row]
function tick(){
 const select=by('date'), i=select.selectedIndex, [d,orders]=cell().days[i]
 by('prev').disabled=i===0
 by('next').disabled=i===select.options.length-1
 by('case').textContent=names[row]+' · '+stamp(d)+'，共 '+orders.length+' 只入榜，'+orders.filter(o=>o[2]!=null).length+' 只找到对照。'
 const status=[]
 by('tickets').querySelector('tbody').innerHTML=orders.map(([code,net,co,gross,note])=>{
  if(note)status.push(note)
  return '<tr><td>'+code+'</td><td class="'+tone(net)+'">'+fmt(net,2)+'%</td><td>'+(co??'—')+'</td><td>'+(gross==null?'—':fmt(gross,2)+'%')+'</td></tr>'
 }).join('')
 by('status').textContent=orders.length?(status.join('。')||'按金额降序排列。未找到对照的股票用横线标记。'):'当日无信号，空仓收益按零计算。'
}
function draw(){
 const s=cell(), field=by('metric').value, net=field==='net', flow=field==='further'
 by('note').textContent=net?'单位为 %。含未配对股票。选数字可查名单。':(flow?'单位为百分点。只比较后五日双方资料齐全的配对。':'单位为百分点。正值表示入榜股领先。')+'选数字可查名单。'
 document.querySelectorAll('#grid button').forEach((b,i)=>{
  const r=Math.floor(i/3),c=i%3,v=segments[c][r][field]
  b.className=tone(v)
  b.textContent=fmt(v,flow?2:3)+(net?'%':'')
  b.setAttribute('aria-label',names[r]+'，'+dates[c]+'，'+b.textContent+(net?'':' 个百分点'))
  b.setAttribute('aria-pressed',String(r===row&&c===col))
 })
 by('caption').textContent=net?'全部入榜股按日等权。每期首十日预热、末九日预留。':flow?'净买率指随后五个交易日投信合计净买的股票占比。':'只算配对成功的股票，先日内等权，再按日期等权。'
 by('title').textContent=names[row]+' · '+dates[col]
 by('desc').textContent=descriptions[row]+'共 '+s.signals+' 次入榜，'+s.pairs+' 对匹配。'
 by('pair').querySelector('tbody').innerHTML=[
 ['仅入榜扣费',s.matchedNet,s.baseline,s.main],
 ['双方扣费',s.matchedNet,s.baselineNet,s.equal],
 ['净买率',s.pairfurther,s.cfurther,s.further]
 ].map(([name,a,b,d],i)=>'<tr><th scope="row">'+name+'</th><td>'+fmt(a,2,i!==2)+'%</td><td>'+fmt(b,2,i!==2)+'%</td><td class="'+tone(d)+'">'+fmt(d,2)+'</td></tr>').join('')
 by('coverage').textContent='差值单位为百分点。后五日净买率有 '+s.covered+' 对可比较。入榜净收益减对照毛收益的 95% 区间为 '+fmt(s.ci[0])+' 至 '+fmt(s.ci[1])+' 个百分点。'
 by('risk').textContent=s.warning
 const prev=by('date').value
 by('date').replaceChildren(...s.days.map(([d])=>new Option(stamp(d),d)))
 if(s.days.some(([d])=>String(d)===prev))by('date').value=prev
 tick()
}
const body=by('grid').querySelector('tbody')
titles.forEach((label,r)=>{
 const tr=body.insertRow()
 tr.innerHTML='<th scope="row">'+label+'</th>'
 dates.forEach((_,c)=>{
  const button=document.createElement('button')
  button.onclick=()=>{row=r;col=c;draw()}
  tr.insertCell().append(button)
 })
})
by('date').onchange=tick
by('metric').onchange=draw
by('prev').onclick=()=>{by('date').selectedIndex--;tick()}
by('next').onclick=()=>{by('date').selectedIndex++;tick()}
draw()
</script>
</html>
