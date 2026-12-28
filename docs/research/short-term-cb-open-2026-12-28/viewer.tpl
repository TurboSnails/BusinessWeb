<!doctype html>
<html lang="zh-CN">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>中签转债卖出压力 · 一户账单</title>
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
input{width:19px;height:19px;accent-color:var(--pine);margin:0}
label:has(input){display:flex;align-items:center;gap:9px;min-height:44px;color:var(--ink);cursor:pointer}
:focus-visible{outline:3px solid #8c410c;outline-offset:3px}
.controls{display:grid;grid-template-columns:1.3fr 1fr .72fr;gap:14px}
.controls label{min-width:0}
article{margin-top:7px;border-top:3px solid var(--ink);background:white;padding:20px}
.n,td,strong,output{font-variant-numeric:tabular-nums}
.balance{display:grid;grid-template-columns:1fr 1fr;gap:14px;padding:14px 0;border-top:1px solid var(--rule);border-bottom:1px solid var(--rule)}
.balance strong{display:block;font-size:clamp(21px,3.9vw,31px)}
.up{color:var(--pine)}
.down{color:var(--rust)}
table{width:100%;border-spacing:0;table-layout:fixed}
td,th{text-align:right;font-size:15px;padding:10px 6px;border-bottom:1px solid var(--rule)}
th{font-weight:550;color:var(--muted);font-size:14px}
th:first-child{text-align:left;width:29%}
tr.current{background:var(--soft)}
tr.current th{box-shadow:inset 3px 0 var(--pine);color:var(--pine)}
#invoice{background:var(--soft);padding:12px;margin-top:15px}
#invoice p{margin:3px 0;color:var(--ink)}
.band{position:relative;height:24px;margin:12px 0 4px;background:#e1eae8;border-radius:1px}
.band i{position:absolute;top:0;bottom:0;background:#68a79d}
.band b{position:absolute;top:-3px;bottom:-3px;width:3px;background:var(--ink)}
.band span{position:absolute;top:0;bottom:0;border-left:2px dashed var(--rust)}
#bandlabel{margin-bottom:18px}
#compare{margin-top:12px}
#slip{margin:6px 0 3px}
section{margin-top:24px;border-top:2px solid var(--ink);padding-top:15px}
#code{width:auto;max-width:100%;min-width:232px}
#order th:first-child{width:32%}
#tail{margin-top:15px}
@media(max-width:620px){
 main{padding:15px 12px 32px}
 .controls{grid-template-columns:1.2fr 1fr;gap:8px}
 .controls label:first-child{grid-column:1/-1}
 select{font-size:14px;padding:4px}
 article{padding:13px 10px}
 th,td{font-size:13px;padding:9px 4px}
 .balance{gap:6px}
 #code{width:100%}
 #compare th:first-child{width:28%}
 .balance strong{font-size:20px}
 th,small{font-size:13px}
}
@media(max-width:370px){
 td,th,small{font-size:12px;padding:8px 2px}
 tr.current th{padding-left:6px}
 .balance strong{font-size:18px}
 .balance small{padding:0}
}
</style>
<main>
<nav><a href="RESULTS.md">← 查看报告</a><span>可转债 · L-361</span></nav>
<h1>中签后，<span>卖不到开盘价怎么办？</span></h1>
<p>固定历史中签号码和价格，只改变每次申购的起号位置。试试不同的名义额度、卖出压力和时间成本。金额单位为元。</p>
<div class="controls">
<label>每券名义申购额<select id="size"></select></label>
<label>卖出情景<select id="mode"></select></label>
<label>申购年份<select id="year"></select></label>
</div>
<label><input type="checkbox" id="charge">每次操作折算 1 元，未中签也计入</label>
<article aria-live="polite">
<h2 id="head"></h2>
<p id="sample"></p>
<div class="balance">
<div><small>一户合计期望净额</small><strong id="value"></strong></div>
<div><small>合计净亏概率</small><strong id="prob"></strong></div>
</div>
<div id="invoice"><p id="calc"></p><p id="hit"></p></div>
<p id="dist"></p>
<div class="band" aria-hidden="true"><i></i><b></b><span></span></div>
<p id="bandlabel">色带为模拟结果的第 5 至第 95 百分位，深线为中位数，虚线为零元。</p>
<h2>五种卖出情景</h2>
<table id="compare" aria-label="同一批申购的五种卖出情景">
<thead><tr><th>卖出价</th><th>合计期望</th><th>每次期望</th><th>净亏概率</th></tr></thead>
<tbody></tbody></table>
<p id="slip"></p>
</article>
<section>
<div class="between"><h2>逐券核对报价</h2><select id="code" aria-label="选择转债"></select></div>
<p id="about"></p>
<table id="order" aria-label="首日及次日的报价和一签净额"><thead><tr><th>卖出价</th><th>每张报价</th><th>每签净额</th></tr></thead><tbody></tbody></table>
<p id="single"></p>
<p id="tail">每签 10 张，认购款 1,000 元。扣 0.15% 卖出摩擦和年化 2% 的认购款占用。单券净额未扣操作时间。历史报价无法保证真实委托成交。请以发行公告和实际申购资格为准。</p>
</section>
<a href="RESULTS.md">查看配号假设与报价来源 →</a>
</main>
<script>
const {groups,rows,modes,plans}=__DATA__
const el=id=>document.getElementById(id)
const cash=(v,d=2)=>Math.abs(v)<.5*10**(-d)?(0).toFixed(d):(v<0?'−':'+')+Math.abs(v).toFixed(d)
const prob=(v,d=2)=>v===0?'0%':v*100<10**(-d)?'<'+(10**(-d)).toFixed(d)+'%':(v*100).toFixed(d)+'%'
const tone=v=>v<0?'down':v>0?'up':''
const fill=(id,items)=>el(id).replaceChildren(...items.map(([k,label])=>new Option(label,k)))
fill('size',Object.entries(plans))
fill('mode',Object.entries(modes))
fill('year',[['all','全时段'],...Object.keys(groups.full).filter(k=>k!=='all').map(k=>[k,k+' 年'])])
el('mode').value='worst'
let chosen=[]
function ticket(){
 const s=chosen.find(x=>x.code===el('code').value)
 if(!s)return
 el('about').textContent=s.sub+' 申购，'+s.pay+' 缴款。首日 '+s.a+'，次日 '+s.b+'。'
 el('order').querySelector('tbody').innerHTML=['open','low','late'].map((key,i)=>'<tr><th scope="row">'+modes[key]+'</th><td>'+s.p[i].toFixed(3)+'</td><td class="'+tone(s.g[i])+'">'+cash(s.g[i])+'</td></tr>').join('')
 el('single').textContent='按扣费和占款后的金额，两日较差情景取'+modes[s.choose]+'。按所选额度，至少中一签的模型概率为 '+prob(s.hit[el('size').value],4)+'。'+(s.hour?'有首小时量价记录。':'缺少可核对的首小时量价，仍有日线。')
}
function draw(){
 const size=el('size').value, key=el('mode').value, year=el('year').value,fee=Number(el('charge').checked)
 const set=groups[size][year], s=set.modes[key], n=set.n
 const profit=s.net-n*fee, [lo,hi]=s.loss[fee]
 el('head').textContent=(year==='all'?'2022 年 8 月至 2026 年 11 月':year+' 年申购')+' · '+modes[key]
 el('sample').textContent='参加 '+n+' 次，期望获配 '+set.hands.toFixed(2)+' 签。全段未中签概率 '+prob(set.zero,4)+'。'+(year==='2022'?'从 8 月开始。':year==='2026'?'截至 11 月。':'')
 el('value').textContent=cash(profit)
 el('value').className=tone(profit)
 el('prob').textContent=prob(hi,hi<.001?4:2)
 el('calc').textContent='卖出扣费及占款后期望 '+cash(s.net)+' 元，另扣时间成本 '+(n*fee)+' 元。'
 el('hit').textContent='至少中一次亏损券的概率为 '+prob(s.hitLoss)+'，其他券的收入可能弥补亏损。合计净亏概率按计算上界显示，假定每期起号独立。'
 const [a,b,c]=s.q.map(x=>x-n*fee)
 el('dist').textContent='模拟十万次起号，第 5 至 95 百分位为 '+cash(a)+' 到 '+cash(c)+' 元，中位数 '+cash(b)+' 元。'
 const min=Math.min(0,a),max=Math.max(0,c), pos=x=>2+96*(x-min)/(max-min||1)
 el('bandlabel').previousElementSibling.querySelector('i').style.cssText='left:'+pos(a)+'%;width:'+(pos(c)-pos(a))+'%'
 document.querySelector('.band b').style.left=pos(b)+'%'
 document.querySelector('.band span').style.left=pos(0)+'%'
 el('compare').querySelector('tbody').innerHTML=Object.entries(set.modes).map(([k,v])=>{
 const net=v.net-n*fee, loss=v.loss[fee][1]
 return '<tr class="'+(key===k?'current':'')+'"><th scope="row">'+modes[k]+'</th><td class="'+tone(net)+'">'+cash(net)+'</td><td>'+cash(net/n)+'</td><td>'+prob(loss,loss<.001?4:2)+'</td></tr>'
 }).join('')
 el('slip').textContent='“两日较差”逐券取首日与次日最低报价中净额较低的一笔，最后一行在此基础上再扣成交额的 0.5%。这两项仅用于压力测试。'
 const last=el('code').value
 chosen=rows.filter(r=>(size!=='large'||r.large)&&(year==='all'||r.sub.startsWith(year)))
 fill('code',chosen.map(s=>[s.code,s.code+'　'+s.name]))
 if(chosen.some(s=>s.code===last))el('code').value=last
 ticket()
}
for(const k of ['size','mode','year','charge'])el(k).onchange=draw
el('code').onchange=ticket
draw()
</script>
</html>
