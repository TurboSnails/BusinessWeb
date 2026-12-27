<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>正股涨停后，转债买在什么位置？ · L-282</title>
<style>
*{box-sizing:border-box}body{max-width:860px;margin:auto;padding:22px 16px 52px;font:16px/1.6 system-ui;color:#1e3245;font-variant-numeric:tabular-nums;background:#f3f4f6}a{color:#095f81}header,.row,nav{display:flex;flex-wrap:wrap;gap:8px;align-items:center;justify-content:space-between}nav{justify-content:start}header,small{color:#415769;font-size:14px}h1{font-size:clamp(24px,5vw,34px);line-height:1.35;margin:18px 0 8px}h2{font-size:20px;margin:0 0 10px}p{margin:7px 0 14px;color:#415769}section{background:white;border-radius:14px;border:1px solid #d8e0e8;padding:18px;margin:16px 0}input{width:100%;accent-color:#1b566e;margin:16px 0}button,select{border-radius:7px;border:1px solid #acbdc8;background:white;color:inherit;font:inherit;padding:7px 10px;cursor:pointer}button:disabled{color:#a5b4be}table{width:100%;border-collapse:collapse;table-layout:fixed;margin-bottom:12px}td,th{padding:9px 4px;text-align:right;border-bottom:1px solid #ecedf0}td:first-child,th:first-child{text-align:left;width:32%}th:nth-child(2),.blue{color:#135588}th:nth-child(3),.orange{color:#974b10}tr.cut{border-top:2px solid #91a4b4;background:#f3f7fa}svg{display:block;width:100%;margin-top:10px}#intro{padding:10px 14px;border-left:4px solid #1c6b7d;background:#edf6f7}#date{font-weight:600}#flag{line-height:1.8} @media(max-width:510px){body{padding:14px 9px}section{padding:13px 10px}td,th,button,select{font-size:14px}button,select{padding:6px}td,th{padding:7px 2px}small{font-size:13px}th:first-child,td:first-child{width:31%}}
</style>
<header><a href="RESULTS.md">← 返回报告</a><span>L-282 · 2018 至 2023 年旧样本</span></header>
<h1>正股涨停后，转债买在什么位置？</h1>
<p id="intro">同日 595 对封板样本，按日期等权。溢价扩大的那组，正股次日多高开 1.44 个百分点，转债当天开盘到收盘却少赚 1.43 个百分点。</p>
<section>
<h2>同日对照</h2>
<div class="row"><button id="prev">上一对</button><span id="date"></span><button id="next">下一对</button></div>
<input type="range" id="pair" min="0" max="594" value="0" aria-label="选择配对">
<div class="row"><small id="signal"></small><small id="counter"></small></div>
<table><thead><tr><th>时间与品种</th><th>溢价扩大</th><th>溢价未扩大</th></tr></thead><tbody id="detail"></tbody></table>
<small id="flag"></small>
<p>粗线以上是信号确认前的行情。隔夜跳空在次日开盘买入前已发生。日内为开盘到收盘，末行模拟转债涨幅在 5% 限买范围内才成交，买卖各扣 0.15%，未买计零。</p>
<small>配对要求相同涨停幅度、一字板和连板状态。按前日转股价值、前日溢价和封板日振幅匹配。对照可以重复使用。</small>
</section>
<section><h2>同一规则，两种下单预算</h2>
<nav><select id="kind" aria-label="筛选"><option value="A">全部封板</option><option value="E">溢价扩大</option><option value="L">溢价未扩大</option></select>
<select id="exit" aria-label="卖出时点"><option value="C">开盘买，当日收盘卖</option><option value="O">开盘买，次日开盘卖</option></select></nav>
<p>下图使用全部符合对应条件的信号。以 100 万元起步，单位为万元。</p>
<svg id="plot" viewBox="0 0 640 260" role="img" aria-label="两种仓位的模拟账户净值"></svg>
<input id="pos" type="range" value="0" min="0" aria-label="查看交易日">
<div class="row"><strong id="stamp"></strong><span class="blue" id="fixed"></span><span class="orange" id="var"></span></div>
<p>蓝线每单固定预留十万元，余额不足便停买。橙线每单按上日权益的十分之一重新计算。均只用空余资金，未成交不递补。历史日线模拟无法保证实际成交。</p></section>
<script>
const {rows,days,traces}=__PANEL__,el=id=>document.getElementById(id)
function show(){
 const i=+el('pair').value,[d,a,b]=rows[i],fmt=v=>v===null?'缺价':(v>0?'+':'')+v.toFixed(2)+'%'
 el('date').textContent=d;el('signal').textContent='封板日 '+a[2];el('counter').textContent=(i+1)+' / '+rows.length
 el('prev').disabled=i===0;el('next').disabled=i===rows.length-1
 const names=['转债代码','正股代码','','前日溢价','封板日溢价','正股涨幅','转债涨幅','正股隔夜','转债隔夜','正股日内','转债日内','转债模拟净']
 const value=(t,k)=>k<2?t[k]:fmt(k<5?t[k]/100:t[k])
 el('detail').innerHTML=names.map((n,j)=>n?'<tr class="'+(j===7?'cut':'')+'"><td>'+n+'</td><td>'+value(a,j)+'</td><td>'+value(b,j)+'</td></tr>':'').join('')
 const note={limit:'超过限价',missing:'缺价',filled:'模拟买入'}
 el('flag').textContent=a[0]+' '+note[a[12]]+'　'+b[0]+' '+note[b[12]]
}
el('pair').oninput=show
el('prev').onclick=()=>{el('pair').stepDown();show()}
el('next').onclick=()=>{el('pair').stepUp();show()}
const x=i=>52+575*i/(days.length-1),vals=()=>traces[el('kind').value+el('exit').value]
el('pos').max=days.length-1;el('pos').value=days.length-1
function draw(){
 const v=vals(),top=Math.ceil(Math.max(...v[0],...v[1])/25)*25,y=z=>225-210*z/top
 let s=''
 for(let j=0;j<=top;j+=25)s+='<path stroke="#dce4ea" d="M52 '+y(j)+'H627"/><text x="42" y="'+(y(j)+6)+'" text-anchor="end" font-size="18" fill="#5a6d76">'+j+'</text>'
 for(let j=0;j<2;j++)s+='<polyline points="'+v[j].map((z,i)=>x(i).toFixed(2)+','+y(z).toFixed(2)).join(' ')+'" fill="none" stroke="'+['#135588','#ad5e19'][j]+'" stroke-width="2.4"/>'
 el('plot').innerHTML=s+'<path id="marker" stroke="#152d3c" stroke-dasharray="4 3"/><text x="52" y="251" fill="#506579" font-size="18">2018.02</text><text x="627" y="251" text-anchor="end" fill="#506579" font-size="18">2023.10</text>'
 read()
}
function read(){let i=+el('pos').value,[a,b]=vals();el('stamp').textContent=days[i];el('fixed').textContent='固定 '+a[i].toFixed(2)+' 万';el('var').textContent='随权益 '+b[i].toFixed(2)+' 万';el('marker').setAttribute('d','M'+x(i)+' 10V225')}
el('kind').onchange=draw;el('exit').onchange=draw;el('pos').oninput=read
show();draw()
</script></html>
