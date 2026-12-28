<!doctype html>
<html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>货币 ETF 日内买卖与逆回购 · L-338</title>
<style>
*{box-sizing:border-box}body{font:16px/1.62 system-ui,sans-serif;margin:auto;max-width:830px;padding:22px clamp(12px,4vw,30px) 54px;color:#19313c;background:#f6f7f2;font-variant-numeric:tabular-nums}
header,.row,.axis,.line{display:flex;align-items:center;justify-content:space-between;gap:8px}a{color:#105d55;text-underline-offset:4px}h1{font-size:clamp(21px,4vw,30px);line-height:1.35;margin:24px 0 10px}p{margin:6px 0 16px}
header,small,footer,.axis{font-size:14px;color:#455f65}
#coins,#rules{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:7px}
#coins{border-bottom:1px solid #bfcac7;margin:18px 0 12px}
button,select{cursor:pointer;font:inherit;color:inherit;background:white;border:1px solid #bbccca;border-radius:6px;padding:9px 5px;font-size:14px}
#coins button{background:transparent;border:0;border-bottom:3px solid transparent;border-radius:0}
#coins button[aria-pressed=true]{border-bottom-color:#08695a;font-weight:bold;color:#08695a}
#rules button[aria-pressed=true]{background:#184b4a;color:white;border-color:#184b4a}
#rules button b{display:block;font-size:21px;margin-top:2px}
button:hover{border-color:#095950}
.row{margin:18px 0 8px;font-size:14px;flex-wrap:wrap}select{max-width:100%}
section{background:white;border-top:3px solid #184b4a;margin:18px 0;padding:clamp(12px,3vw,24px)}
h2{font-size:18px;margin:0 0 5px}#sum{font-size:clamp(23px,4vw,32px);font-weight:bold;line-height:1.4}
svg{display:block;width:100%;margin-top:15px}.axis{font-size:12px}
#explain{background:#e7f2ee;margin:18px 0;padding:12px;font-size:15px}
.line{padding:8px 0;border-bottom:1px solid #dfE6E4;font-size:15px}.line b{white-space:nowrap}
table{border-collapse:collapse;font-size:14px;width:100%}td,th{text-align:right;border-bottom:1px solid #dfE6E4;padding:7px 1px}td:first-child,th:first-child{text-align:left}table caption{text-align:left;font-weight:bold;font-size:17px;margin:22px 0 5px}
@media(max-width:480px){button,select{font-size:13px}#rules button b{font-size:18px}.line,td,th{font-size:12px}.axis{font-size:11px}#coins button{padding:9px 0}}
@media(max-width:370px){td,th{font-size:11px}table{letter-spacing:-.4px}}
</style>
<header><a href="RESULTS.md">← 回测报告</a><span>L-338 · 现金管理</span></header>
<h1>上午做一笔 ETF，下午回购多赚多少？</h1>
<p>11 万元闲钱，每次买卖 1,000 份货币 ETF，卖出后拿 10 万元做一天期逆回购。与直接在 13 时后做回购比较。</p>
<div id="coins"><button id="c511990">华宝添益 511990</button><button id="c511880">银华日利 511880</button></div>
<div class="row"><label for="mode">成交与成本假设</label><select id="mode">
<option value="base">免佣，主动成交每边让一厘</option>
<option value="auction">开盘不让价，主动卖出让一厘</option>
<option value="zero">免佣，买卖均不让价</option>
<option value="double">主动成交每边让两厘</option>
<option value="flat">每边另收五元</option>
<option value="commission">每边另收万一，最低五元</option>
<option value="blocked">卖款当天不能再做回购</option>
<option value="delay30">半小时交集 · 延后半小时</option>
<option value="delay5">五分钟交集 · 延后五分钟</option>
<option value="adverse">五分钟交集 · 不利价</option>
<option value="matched">两家日线与小时线完全一致</option>
<option value="all">全部沪市样本</option>
</select></div>
<div id="rules"></div>
<small>方格内为相对直接回购的累计差额，单位元。选择一格查看盈亏来源。</small>
<section aria-live="polite">
<h2 id="label"></h2>
<div id="sum"></div><small id="days"></small>
<svg viewBox="0 0 640 190" role="img" aria-label="按交易日排列的累计差额，横线为零"></svg>
<div class="axis"><span id="first"></span><span>累计差额（元）</span><span id="last"></span></div>
<p id="explain"></p>
<h2>钱从哪里来？</h2>
<div id="cash"></div>
<table><caption>逐年与直接回购比较（元）</caption><thead><tr><th>年度</th><th>买入日</th><th>ETF 净额</th><th>利息差</th><th>合计</th></tr></thead><tbody id="years"></tbody></table>
</section>
<footer>一厘是每份 0.001 元，1,000 份每边让一厘就少 1 元。盘中买卖不计基金分配。短周期交集仅覆盖部分日期，不能直接比较不同样本的累计额。历史行情无法确认实际成交或佣金。</footer>
<script>
const all=__DATA__,$=id=>document.getElementById(id)
const names={AX:'开盘买 · 午后卖',AY:'开盘买 · 挂价卖',BX:'回落买 · 午后卖',BY:'回落买 · 挂价卖'}
const money=x=>(x>0?'+':'')+(x/100).toLocaleString('zh-CN',{minimumFractionDigits:2,maximumFractionDigits:2})
let coin='511990',rule='AX'
for(const k of Object.keys(names)){
 const b=document.createElement('button');b.id=k;b.onclick=()=>{rule=k;draw()};$('rules').append(b)
}
for(const b of $('coins').children)b.onclick=()=>{coin=b.id.slice(1);draw()}
function draw(){
 const mode=$('mode').value
 for(const b of $('coins').children)b.setAttribute('aria-pressed',b.id==='c'+coin?'true':'false')
 for(const b of $('rules').children){
  b.setAttribute('aria-pressed',b.id===rule?'true':'false')
  b.innerHTML=names[b.id]+'<b>'+money(all[coin+b.id][mode].path.at(-1))+'</b>'
 }
 const r=all[coin+rule][mode],p=[0,...r.path],net=p.at(-1),hi=Math.max(...p),lo=Math.min(...p),y=v=>10+(hi-v)*170/(hi-lo||1)
 const color=net<0?'#ac4923':'#08695a'
 $('label').textContent=$('c'+coin).textContent.split(' ')[0]+' · '+names[rule]
 $('sum').textContent=(net<0?'少赚 ':net>0?'多赚 ':'持平 ')+money(Math.abs(net)).replace('+','')+' 元'
 $('sum').style.color=color
 $('days').textContent='共 '+r.n+' 天，买入 '+r.count+' 天，未买入日直接做回购。'
 document.querySelector('svg').innerHTML='<path d="M2 '+y(0)+'H638" stroke="#637883" stroke-dasharray="5 5"/><polyline fill="none" stroke="'+color+'" stroke-width="2.5" stroke-linejoin="round" points="'+p.map((v,i)=>(3+i*634/(p.length-1))+','+y(v)).join(' ')+'"/><circle cx="637" cy="'+y(net)+'" r="3" fill="'+color+'"/>'
 $('first').textContent=r.first;$('last').textContent=r.last
 $('explain').textContent=(rule[0]==='B'?'10:30 至 11:30 挂在开盘价下方五厘。':'按开盘价模拟买入。')+(rule[1]==='X'?'13 时后卖出，14 时后回购。':'午后挂在买价上方五厘，未售出则 14 时后卖，15 时后回购。')+(mode==='blocked'?'本档取消所有买入日的回购。':mode==='delay30'?'本档延后半小时，15 时回购保持原时点。':mode==='delay5'?'本档延后五分钟。':'')
 $('cash').innerHTML=[['ETF 买卖净额',r.fund],['实际模拟回购净息',r.interest],['减去直接回购净息',-r.control],['合计差额',net]].map(([s,v])=>'<div class="line"><span>'+s+'</span><b>'+money(v)+' 元</b></div>').join('')
 $('years').innerHTML=r.years.map(([y,n,b,x,f,i])=>'<tr><td>'+y+'</td><td>'+b+'</td><td>'+money(f)+'</td><td>'+money(i)+'</td><td>'+money(x)+'</td></tr>').join('')
}
$('mode').onchange=draw;draw()
</script></html>
