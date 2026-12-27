<!doctype html>
<html lang="zh-CN">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>季末期现配对 · L-304</title>
<style>
*{box-sizing:border-box}
body{margin:0;background:#f2f6f7;color:#16354a;font:16px/1.6 "PingFang SC","Microsoft YaHei",sans-serif;font-variant-numeric:tabular-nums}
main{width:min(1010px,96%);margin:28px auto}
h1{font-size:clamp(23px,4vw,35px);letter-spacing:-.035em;margin:0}
p{margin:5px 0 16px}h2{font-size:17px;margin:0}
form{display:flex;gap:10px;flex-wrap:wrap;margin-bottom:18px}
button,select{font:inherit;color:inherit;cursor:pointer;border-radius:6px;border:1px solid #b4c9cf;background:white;padding:8px;min-height:42px}
select{width:100%;font-size:15px}label{flex:auto;font-size:13px;color:#466174}
button:focus-visible,select:focus-visible{outline:3px solid #ce7204;outline-offset:2px}
section{background:white;display:grid;grid-template-columns:1.3fr 1fr;border-radius:15px;overflow:hidden}
article,aside{padding:24px}
aside{background:#13344c;color:white}
aside p{color:#cde1ec;margin:12px 0;font-size:15px}
#calendar{margin-top:14px;display:grid;grid-template-columns:auto repeat(4,1fr);gap:6px;align-items:center;text-align:center}
#calendar span{font-size:14px;color:#546f7e}
#calendar b{font-size:14px;padding-right:4px}
button{border-color:transparent;padding:6px 0;font-weight:600;position:relative;font-size:15px}
button:hover{border-color:#327388}
button[aria-pressed=true]{box-shadow:inset 0 0 0 2px #14354b}
.pos{background:#d3efe8;color:#096050}.neg{background:#fae6da;color:#944220}
.flat{background:#ecf1f4}
i{display:inline-block;width:6px;height:6px;background:#9356b6;border-radius:50%;vertical-align:middle}
button i{position:absolute;top:4px;right:4px}
small{display:block;font-size:13px;color:#526976;margin-top:14px}
strong{font-size:clamp(26px,3.6vw,38px);display:block;line-height:1.3}
#detail strong{color:#99ebd9}
#detail{border-top:1px solid #577385;margin-top:16px;padding-top:16px}
.bar{margin:6px 0 11px;background:#36566b;height:8px;border-radius:3px}
.bar div{height:100%;background:#8fdfcd;border-radius:3px}
.row{display:flex;justify-content:space-between;gap:8px;font-size:14px}
footer{font-size:14px;color:#486376;padding:15px 0}
a{color:#096050;text-underline-offset:4px}
@media(max-width:770px){main{margin:16px auto;width:94%}section{grid-template-columns:1fr}article,aside{padding:16px}form{gap:6px}select{font-size:14px}label{flex:1 1 40%}#calendar{gap:4px}button{font-size:14px}body{font-size:15px}}
@media(max-width:380px){article,aside{padding:10px}button{font-size:12px}#calendar b{font-size:12px;padding:0}select{padding:6px;font-size:13px}}
</style>
<main>
<h1>交割前的溢价，能赚到多少？</h1>
<p>买现货、卖等量季度合约。每条规则以 10,000 USDT 独立模拟，八条均未达到观察门槛。</p>
<form>
<label>标的<select id="coin"><option>BTC</option><option>ETH</option></select></label>
<label>入场时间<select id="hold"><option value="10">交割前十日</option><option value="5">交割前五日</option></select></label>
<label>信号<select id="filter"><option value="high">溢价超 36 基点</option><option value="all">每季参与</option></select></label>
<label>账户假设<select id="mode"><option value="base">基准成本</option><option value="double">成本翻倍</option><option value="cash">年化 4% 占款</option><option value="late">晚 15 分钟</option></select></label>
</form>
<section>
<article><h2>各季盈亏 · USDT</h2>
<div id="calendar"></div>
<small>点选季度查看成交。横线表示未触发，<i></i> 表示退出有余量按整段均价估值。末季数据截至 2026 年第三季度。</small>
</article>
<aside aria-live="polite">
<h2 id="heading"></h2>
<strong id="total"></strong>
<div id="detail"></div>
</aside>
</section>
<footer><p>两腿各按主动成交量的 1% 限制交易，入场最多一小时，退出最多一小时四十分。逐秒复核仅覆盖高溢价基准订单。成交记录无法证明能以对应价格同步下单。</p>
<a href="RESULTS.md">查看 L-304 回测与逐笔复核</a></footer>
</main>
<script>
const {rules,dates}=__DATA__
const el=id=>document.getElementById(id)
const money=v=>(v>0?'+':v<0?'−':'')+Math.abs(v).toFixed(2)
let active=15
function draw(){
 const mode=el('mode').value,coin=el('coin').value
 const acc=rules[coin+el('hold').value+'_'+el('filter').value]
 if(!acc.rows[active])active=acc.rows.findLastIndex(Boolean)
 el('heading').textContent=acc.n+' 期触发 · 账户累计盈亏'
 el('total').textContent=money(acc.profit[mode])+' USDT'
 const grid=el('calendar')
 grid.replaceChildren()
 for(const t of ['','一季','二季','三季','四季']){
  const a=document.createElement('span');a.textContent=t;grid.append(a)
 }
 acc.rows.forEach((row,i)=>{
  if(i%4===0){const b=document.createElement('b');b.textContent=dates[i].slice(0,4);grid.append(b)}
  const b=document.createElement(row?'button':'span')
  if(row){
   const x=row.profit[mode]
   b.className=x>0?'pos':x<0?'neg':'flat'
   b.setAttribute('aria-pressed',String(active===i))
   b.setAttribute('aria-label',dates[i]+' 盈亏 '+money(x)+(row.byMode[mode].forced?' 含估值':''))
   b.innerHTML=money(x)+(row.byMode[mode].forced?'<i></i>':'')
   b.onclick=()=>{active=i;show();for(const btn of grid.querySelectorAll('button'))btn.setAttribute('aria-pressed',String(btn===b))}
  }else b.textContent='—'
  grid.append(b)
 })
 function show(){
  const r=acc.rows[active],a={...r,...r.byMode[mode]}
  const fmt=n=>n.toFixed(coin==='BTC'?3:2)
  const bar=(name,v)=>'<div class="row"><span>'+name+'</span><b>'+fmt(v)+' '+coin+'</b></div><div class="bar"><div style="width:'+100*v/a.target+'%"></div></div>'
  const s=mode==='base'?a.second:null
  el('detail').innerHTML='<h2>'+dates[active]+' 交割</h2><strong>'+money(a.profit[mode])+' USDT</strong><p>信号溢价 '+(a.signal*10000).toFixed(2)+' 基点，目标 '+fmt(a.target)+' '+coin+'。</p>'+bar('同分钟配对',a.qty)+
  (a.forced?'<p>其中 '+fmt(a.forced)+' '+coin+' 未在限量内退出，按均价估值。</p>':'')+
  (s?bar('同秒配对',s.secondQty)+bar('同秒限量退出',s.exitQty)+'<p>逐秒重放盈亏 '+money(s.secondPnl)+' USDT'+(s.forced?'，含 '+fmt(s.forced)+' '+coin+' 退出估值':'')+'。</p>':'')
 }
 show()
}
document.querySelector('form').onchange=draw
draw()
</script>
</html>
