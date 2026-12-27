<!doctype html>
<html lang="zh-CN">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>波动率期货曲线 · L-307</title>
<style>
*{box-sizing:border-box}
body{margin:0;color:#142f44;background:#f0f5f6;font:16px/1.6 "PingFang SC","Microsoft YaHei",sans-serif;font-variant-numeric:tabular-nums}
main{max-width:960px;margin:auto;padding:32px 4vw}
a{color:#08645f;text-underline-offset:4px}
h1{font-size:clamp(24px,4vw,36px);letter-spacing:-.03em;margin:0}
p{margin:6px 0 18px}
header{background:#14354f;color:white;padding:20px 4%;border-radius:14px 14px 0 0}
h2{font-size:18px;margin:0}
#days{font-size:14px;color:#cfe1e8;font-weight:400}
#sequence{display:grid;grid-template-columns:1fr 1fr 1fr;margin-top:20px}
#sequence div{border-top:2px dashed #91afc0;padding-top:10px;position:relative;color:#d3e3eb}
#sequence div:before{position:absolute;content:"";top:-5px;left:0;width:8px;height:8px;background:currentColor;border-radius:50%}
#sequence div:last-child{color:#87f0d8;border-top:2px solid}
strong{display:block;font-size:clamp(19px,3vw,30px);line-height:1.4}
#note{margin:12px 0 0;font-size:14px}
section{background:white;padding:18px 3%;border-radius:0 0 14px 14px}
label{display:flex;align-items:center;justify-content:space-between;font-weight:600}
select,button{cursor:pointer;font:inherit;color:inherit;background:white;border:0}
select{font-size:15px;border:1px solid #9bafbb;border-radius:6px;padding:7px}
button:focus-visible,select:focus-visible{outline:3px solid #ac460c;outline-offset:1px}
button,.axis{display:grid;align-items:center;grid-template-columns:30% 1fr 6em;gap:12px;width:100%;padding:8px 12px;text-align:left;min-height:45px}
button:hover{background:#f1f6f9}
button[aria-pressed=true]{background:#e1f5ef;border-radius:6px;font-weight:bold;box-shadow:inset 4px 0 #08756d}
.axis,footer{font-size:14px;color:#486376}
.axis{font-size:inherit;margin-top:8px}
.axis small:nth-child(2){display:flex;justify-content:space-between}
.axis small:last-child,b{text-align:right}
.track{position:relative;background:linear-gradient(90deg,transparent calc(50% - .5px),#708596 0 calc(50% + .5px),transparent 0);height:26px}
i{position:absolute;top:7px;height:12px;border-radius:2px;background:#08766a}
.neg{background:#b55c31}
footer{padding-top:15px}
@media(max-width:590px){
 main{padding:16px 10px}section{padding:12px 6px}body{font-size:14px}
 button,.axis{padding:6px;gap:5px;grid-template-columns:39% 1fr 4.95em}
 select{font-size:14px}label{padding-inline:6px}header{padding:14px 10px}
 #sequence{font-size:12px}#days{display:block}#note{font-size:13px}
}
#rows button:nth-child(4){border-top:1px solid #bdcfd7}
table{width:100%;border-collapse:collapse;text-align:right;font-size:14px}
td,th{padding:6px 4px;border-bottom:1px solid #dbe4e8}
th:first-child,td:first-child{text-align:left}
caption{text-align:left;font-size:17px;font-weight:600;margin:18px 0 5px}
td:last-child{color:#00665c}td.loss:last-child{color:#a64b20}
@media(max-width:480px){td,th{padding:6px 1px;font-size:12px}select{max-width:62%}}
#episode{padding:16px;margin:12px 0 0;background:#f2f6f8;border-radius:8px}
#episode p{color:#415e70;font-size:14px;margin:4px 0 10px}
#path{display:flex;text-align:center;gap:3px;font-size:14px;align-items:stretch}
#path div{flex:1;min-width:0}
#path span{display:block;font-weight:600}
#path svg{display:block;width:100%;height:74px}
#path small{color:#415e70}
#episode h2{font-size:16px}
@media(max-width:590px){#path{font-size:12px}#episode{padding:12px 4px}#episode p{font-size:13px}button,.axis{grid-template-columns:37% 1fr 5.6em}strong{font-size:17px}}
</style>
<main>
<h1>期货升水，反向基金能赚吗？</h1>
<p>2018 年 2 月至 2026 年 11 月，收盘后看期货曲线，次日开盘买入 ETF，第五日收盘卖出。点击一组，对照全部信号和账户成交。</p>
<header aria-live="polite">
<h2><span id="rule"></span>　<span id="days"></span></h2>
<div id="sequence">
<div>全部信号净均<strong id="net"></strong></div>
<div>成交信号净均<strong id="entered"></strong></div>
<div>跳过信号净均<strong id="missed"></strong></div>
</div>
<p id="note"></p><p id="orders" style="font-size:14px;color:#a6edda;margin:6px 0 0"></p>
</header>
<section>
<label>比较六组
<select aria-label="切换比较指标">
<option value="net">五日净均</option><option value="gross">五日毛均</option>
<option value="early">2023 年前净均</option><option value="late">2023 年起净均</option>
<option value="entered">成交信号净均</option><option value="missed">跳过信号净均</option>
<option value="median">净收益中位数</option><option value="diff">净均减对照毛均</option>
<option value="gain">账户累计收益</option><option value="dd">账户最大回撤</option>
<option value="worst">最差单笔</option>
</select></label>
<div class="axis"><small>信号</small><small><span id="lo"></span><span>0</span><span id="hi"></span></small><small id="unit"></small></div>
<div id="rows"></div>
<div id="episode">
<h2 id="case"></h2><p id="market"></p><div id="path" aria-label="从买入开盘价算至每日收盘的净收益"></div>
</div>
<table><caption id="yearTitle"></caption><thead><tr><th>买入年</th><th>信号数</th><th>账户成交</th><th>信号净均</th></tr></thead><tbody id="years"></tbody></table>
</section>
<footer>
<p>升水指次月价格高于近月，买每日反向半倍的 SVXY。倒挂时买正向的 VIXY。同向指从 VIX 到近月再到次月连续上升或下降，背离指两段方向相反。</p>
<p>每次使用 10% 账户资金，持有期间跳过重叠信号。单笔净收益按投入基金的金额计算，每边扣 0.1%。对照使用同一 ETF 在期货曲线方向相反时的可比日期。</p>
<p>六组均未通过观察标准。历史模拟无法保证成交，基金可能出现大幅亏损。</p>
<a href="RESULTS.md">查看 L-307 回测报告</a>
</footer>
</main>
<script>
const data=__DATA__
const names={S:'升水 · 全部',Sagree:'升水 · 同向',Soppose:'升水 · 背离',V:'倒挂 · 全部',Vagree:'倒挂 · 同向',Voppose:'倒挂 · 背离'}
const el=id=>document.getElementById(id)
const value=(x,suffix='%')=>(x<0?'−':'+')+Math.abs(x*100).toFixed(3)+suffix
let active='S'
const select=document.querySelector('select')
for(const [k,name] of Object.entries(names)){
 const button=document.createElement('button')
 button.dataset.rule=k
 button.innerHTML='<span>'+name+'</span><span class="track"><i></i></span><b></b>'
 button.onclick=()=>{active=k;draw()}
 el('rows').append(button)
}
function draw(){
 const metric=select.value
 const pct=metric!=='diff'
 const extent=Math.max(1,Math.ceil(100*Math.max(...Object.values(data).map(d=>Math.abs(d[metric])))))
 el('lo').textContent='−'+extent
 el('hi').textContent='+'+extent
 el('unit').textContent=pct?'收益率':'百分点'
 for(const button of el('rows').children){
  const k=button.dataset.rule,x=data[k][metric],width=Math.abs(x)*5000/extent
  const bar=button.querySelector('i')
  button.setAttribute('aria-pressed',String(k===active))
  bar.className=x<0?'neg':''
  bar.style.width=width+'%'
  bar.style.left=(x<0?50-width:50)+'%'
  button.querySelector('b').textContent=value(x,pct?'%':'')
 }
 const a=data[active]
 el('rule').textContent=names[active]
 el('days').textContent=a.sym+' · '+a.n+' 笔信号，成交 '+a.trades+' 笔'
 for(const id of ['net','entered','missed'])el(id).textContent=value(a[id])
 el('note').textContent='全部信号中 '+(a.win*100).toFixed(1)+'% 净赚。2023 年前净均 '+value(a.early)+'，2023 年起 '+value(a.late)+'。'
 el('orders').textContent='每次用 10% 资金，账户累计收益 '+value(a.gain)+'，最大回撤 '+value(a.dd)+'。'
 el('yearTitle').textContent=names[active]+' · 逐年表现'
 el('years').innerHTML=Object.entries(a.annual).map(([y,r])=>'<tr><td>'+y+'</td><td>'+r.n+'</td><td>'+r.orders+'</td><td class="'+(r.net<0?'loss':'')+'">'+value(r.net)+'</td></tr>').join('')
 const m=a.signal
 el('case').textContent='最差单笔 · '+a.sym+' '+value(a.worst)
 el('market').textContent=(a.filled?'模拟账户买入了这一笔。':'这笔信号与持仓重叠，模拟账户跳过。')+m.date+' 收盘后，VIX 为 '+m.spot+'，近月 '+m.f1+'，次月 '+m.f2+'。从 '+a.date+' 开盘买入至 '+a.end+'，按各日收盘卖出计算累计净收益。'
 const high=Math.max(...a.path,0),step=68/(high-Math.min(...a.path))
 const zero=3+step*high
 el('path').innerHTML=a.path.map((v,i)=>'<div><small>第 '+(i+1)+' 日</small><svg aria-hidden="true" viewBox="0 0 100 74" preserveAspectRatio="none"><rect width="100" y="'+zero+'" height="1" fill="#8098a5"/><rect x="19" width="62" y="'+(zero-Math.max(0,v*step))+'" height="'+Math.abs(v*step)+'" fill="'+(v<0?'#ad542c':'#08766a')+'"/></svg><span>'+(v*100).toFixed(1)+'%</span></div>').join('')
}
select.onchange=draw
draw()
</script>
</html>
