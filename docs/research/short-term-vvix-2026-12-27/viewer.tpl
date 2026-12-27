<!doctype html>
<html lang="zh-CN">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>VIX 与 VVIX 背离后，五天赚多少？｜L-291</title>
<style>
*{box-sizing:border-box}
body{background:#f8f8f4;color:#142f44;margin:0;font:15px/1.65 'PingFang SC','Microsoft YaHei',sans-serif;font-variant-numeric:tabular-nums}
main{max-width:980px;margin:auto;padding:26px clamp(14px,4vw,48px)}
header,.row,nav{display:flex;align-items:center;flex-wrap:wrap;justify-content:space-between;gap:10px}
header{border-top:4px solid;padding-top:9px;font-size:13px}
a{color:#125e76;text-underline-offset:4px}
h1{text-wrap:balance;font:700 clamp(25px,4.2vw,44px)/1.28 'Songti SC',serif;margin:26px 0 8px;letter-spacing:-.025em}
p{color:#536575;margin:6px 0 18px}
select,button{font:inherit;font-weight:550;background:transparent;color:inherit;cursor:pointer;border:1px solid #a1b1b7;border-radius:5px;padding:8px 12px}
[aria-pressed=true]{background:#142f44;color:white;border-color:#142f44}
nav{margin:18px 0}
nav>div{display:flex;gap:6px}
figure{margin:0;border-block:1px solid #bcc9c8;padding:12px 0 17px}
h2{font-size:18px;margin:0}
small,footer,.hint{font-size:13px;color:#526274}
svg{display:block;width:100%;height:165px}
#lead{font-size:16px;font-weight:600;margin:3px 0;color:#91451e}
#chart{margin:8px 0 4px}
#legend{display:flex;gap:15px;flex-wrap:wrap;font-size:13px}
#legend span:before{content:'';display:inline-block;width:9px;height:9px;background:#146579;margin-right:6px}
#legend span+span:before{background:#be602e}
#head,.line{display:grid;align-items:center;grid-template-columns:1.1fr repeat(3,1fr) 1.2fr;gap:6px;text-align:right;padding:10px 12px}
#head{font-size:13px;background:#142f44;color:white}
#head span:first-child,.line span:first-child{text-align:left}
.line{cursor:pointer;list-style:none;min-height:44px}
.line::-webkit-details-marker{display:none}
details{border-bottom:1px solid #d5dcd9}
details[open],summary:hover{background:#eaf0ef}
details div{padding:2px 12px 13px;color:#385465;font-size:14px}
summary span:first-child:before{content:'＋';margin-right:6px}
details[open] summary span:first-child:before{content:'−'}
section{margin:20px 0 10px}
#summary{font-size:14px;margin-bottom:10px}
footer{padding:16px 0}
@media(max-width:620px){
nav{gap:8px;font-size:14px}
#head,.line{font-size:12px;padding:9px 4px;gap:2px;grid-template-columns:80px repeat(3,1fr) 1fr}
summary span:first-child:before{display:none}
details div{font-size:13px}
#signal,nav>div{width:100%}
nav button{flex:1}
select,button{padding:8px}
#lead{font-size:15px}
}
@media(max-width:355px){#head,.line{font-size:11px;grid-template-columns:69px repeat(4,1fr)}}
</style>
<main>
<header><span>L-291　/　美股期权信号</span><a href="RESULTS.md">完整报告 ↗</a></header>
<h1>VIX 与 VVIX 背离后，五天赚多少？</h1>
<p>2012 年 3 月至 2026 年 11 月。收盘确认信号，次日开盘买入，第五日收盘卖出。</p>
<nav aria-label="回测条件">
<select id="signal" aria-label="方向"><option value="up">VIX 上升　/　VVIX 下降</option><option value="down">VIX 下降　/　VVIX 上升</option></select>
<div><button id="SPY" aria-pressed="true">SPY 标普 500</button><button id="TLT" aria-pressed="false">TLT 长期美债</button></div>
</nav>
<figure>
<div class="row"><h2>平均五日收益</h2><small>单位为基点，100 基点 = 1%</small></div>
<div id="legend"><span>策略净收益</span><span>对照毛收益</span></div>
<div id="chart"></div>
<figcaption id="lead" aria-live="polite"></figcaption>
<div class="hint">持仓期间遇到的信号归入跳过组。对照取三次相似行情下 VIX 与 VVIX 同向变动的平均收益。策略每边计 5 基点成本。</div>
</figure>
<section aria-label="逐笔筛选" class="row">
<h2>逐笔核对</h2>
<div><select id="yr" aria-label="信号年份"></select> <select id="group" aria-label="账户处理"><option value="0">全部信号</option><option value="1">已纳入</option><option value="2">已跳过</option></select></div>
</section>
<div id="summary" aria-live="polite"></div>
<div id="head"><span>信号日</span><span>净收益</span><span>对照</span><span>差值</span><span>账户</span></div>
<div id="book"></div>
<footer>展开任一日期查看开平日期和三个配对信号日。筛选只改变明细，账户净值沿用完整历史。所有四种规则均未达到观察门槛。</footer>
</main>
<script>
const raw=__EVENTS__,get=id=>document.getElementById(id)
let asset='SPY'
const fmt=v=>(v>0?'+':'')+v.toFixed(2).replace('-','−')
const avg=(rows,i)=>rows.reduce((s,r)=>s+r[i],0)/rows.length
const keep=(r,i)=>i===0||(i===1)===(r[7]!=null)
const data=()=>raw[get('signal').value+asset]
const groups=Object.values(raw).flatMap(rows=>[0,1,2].map(i=>rows.filter(r=>keep(r,i))))
const bound=1.05*Math.max(...groups.flatMap(rs=>[Math.abs(avg(rs,4)),Math.abs(avg(rs,5))]))
get('yr').innerHTML='<option value="">全部年份</option>'+Array.from({length:15},(_,i)=>'<option>'+(2026-i)+'</option>').join('')
function render(){
 for(const k of ['SPY','TLT'])get(k).setAttribute('aria-pressed',String(asset===k))
 const rows=data(), W=get('chart').clientWidth, half=(W-92)/2, mid=92+half
 let svg='<svg role="img" aria-label="全部、纳入和跳过三组的策略与对照平均收益"><line x1="'+mid+'" x2="'+mid+'" y1="0" y2="165" stroke="#8298a1"/>'
 for(const [i,key] of ['全部','纳入','跳过'].entries()){
  const sub=rows.filter(r=>keep(r,i)),y=55*i+27
  svg+='<text x="0" y="'+(y+4)+'" fill="#142f44" font-size="13">'+key+' '+sub.length+' 笔</text>'
  for(const [j,color] of ['#146579','#be602e'].entries()){
   const v=avg(sub,4+j),len=(half-52)*v/bound,h=y+j*20-10
   svg+='<rect x="'+(mid+Math.min(0,len))+'" y="'+(h-5)+'" width="'+Math.abs(len)+'" height="10" fill="'+color+'"/><text x="'+(mid+len+(v>0?4:-4))+'" text-anchor="'+(v>0?'start':'end')+'" y="'+(h+4)+'" fill="'+color+'" font-size="12">'+fmt(v)+'</text>'
  }
 }
 get('chart').innerHTML=svg+'</svg>'
 get('lead').textContent='净均 '+fmt(avg(rows,4))+'，比对照低 '+Math.abs(avg(rows,6)).toFixed(2)+' 基点。'
 book()
}
function book(){
 const rows=data().filter(r=>r[0].startsWith(get('yr').value)&&keep(r,+get('group').value)).reverse()
 get('summary').textContent=rows.length?rows.length+' 笔　净均 '+fmt(avg(rows,4))+'　与对照差 '+fmt(avg(rows,6))+' 基点':'这组没有信号'
 get('book').innerHTML=rows.map(([d,a,b,peers,net,ref,gap,nav])=>'<details><summary class="line"><span>'+d+'</span><b>'+fmt(net)+'</b><span>'+fmt(ref)+'</span><span>'+fmt(gap)+'</span><span>'+(nav==null?'跳过':'纳入')+'</span></summary><div>'+a+' 开盘至 '+b+' 收盘　'+(nav==null?'已有持仓，收益仅作比较':'退出后账户净值 '+nav.toFixed(4))+'<br>对照信号日　'+peers.join('、')+'</div></details>').join('')
}
for(const k of ['SPY','TLT'])get(k).onclick=()=>{asset=k;render()}
get('yr').onchange=get('group').onchange=book
get('signal').onchange=render
window.addEventListener('resize',render)
render()
</script>
</html>
