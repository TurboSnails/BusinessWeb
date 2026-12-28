<!doctype html>
<html lang="zh-CN">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>跨境 ETF · 旧溢价与风险公告</title>
<style>
:root{--ink:#153446;--muted:#466175;--rule:#becdc9;--pine:#075c50;--rust:#963620;--soft:#e4eee8}
*{box-sizing:border-box}
body{margin:0;font:16px/1.58 system-ui,"PingFang SC","Microsoft YaHei",sans-serif;color:var(--ink);background:#f6f7f3}
main{max-width:930px;margin:auto;padding:26px 28px 52px}
a{color:var(--pine);text-underline-offset:4px}
nav,.between{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap}
nav,label,p,small{color:var(--muted);font-size:14px}
h1{text-wrap:balance;font:700 clamp(24px,4vw,36px)/1.4 "Songti SC","Noto Serif CJK SC",serif;margin:23px 0 5px}
h1 span{display:inline-block}
h2{font-size:19px;margin:0}
p{margin:7px 0 14px}
select,label{display:block}
select{width:100%;font:inherit;font-size:15px;color:var(--ink);background:white;min-height:44px;border:1px solid #647e83;border-radius:4px;padding:7px;margin-top:5px}
:focus-visible{outline:3px solid #8c410c;outline-offset:3px}
section{border-top:1px solid var(--rule);padding-top:18px;margin-top:22px}
output,b,strong{font-variant-numeric:tabular-nums}
strong,b{font-variant-numeric:tabular-nums}
select{margin-top:5px}
h3{font-size:15px;margin:10px 0 2px}
#grade{background:var(--soft);padding:3px 8px;color:var(--pine)}
#grade.fail{background:#f0e8e2;color:var(--rust)}
#score{display:grid;grid-template-columns:1fr 1fr;gap:18px}
b{font-size:clamp(24px,4vw,32px);letter-spacing:-.02em}
small{display:block}
.row{display:grid;grid-template-columns:9em 1fr 5.5em;gap:10px;margin:11px 0;align-items:center;font-size:15px}
.row strong{text-align:right}
.track{height:18px;position:relative;background:linear-gradient(to right,transparent calc(50% - .5px),#748792 calc(50% - .5px),#748792 calc(50% + .5px),transparent calc(50% + .5px))}
.track i{height:12px;position:absolute;top:3px;background:currentColor}
.plus{color:var(--pine)}
.minus{color:var(--rust)}
#note,#comparison{border-left:3px solid var(--pine);padding:6px 12px;background:var(--soft);color:var(--ink)}
#schedule{display:flex;gap:6px;margin:10px 0 18px}
button{background:white;color:var(--ink);font:inherit;flex:1;border:1px solid #839796;border-radius:4px;cursor:pointer;height:44px}
button[aria-pressed=true]{background:var(--pine);color:white}
button:hover{border-color:var(--ink)}
@media(max-width:550px){main{padding:18px 15px 36px}.row{font-size:13px;grid-template-columns:7.6em 1fr 5em;gap:4px}h2{font-size:17px}h3{font-size:14px}#score{gap:10px}#schedule{gap:3px}nav,small{font-size:13px}}
</style>
<main>
<nav><a href="RESULTS.md">← 查看报告</a><span>L-378 · 跨境 ETF</span></nav>
<h1><span>旧溢价与风险公告</span><span>怎么选？</span></h1>
<p>用三个交易日前的收盘价与同日净值比较。溢价达到 3% 就跳过下一笔五日交易。另一套规则只看基金的溢价提示公告。</p>
<label>选择基金<select id="fund"></select></label>
<section aria-live="polite">
<div class="between"><h2>高溢价日</h2><small id="grade"></small></div>
<div id="score"></div>
<p id="note"></p>
<small>跳过增益为现金减去照买净收益。正值表示少亏，负值表示错过盈利。原交易在次日收盘买入，五个交易日后收盘卖出。</small>
</section>
<section><h2>两种信号是否一致</h2>
<p>各组显示跳过相对照买的平均增益。下方天数按信号日计，交易可能重叠。</p>
<div id="groups"></div>
<p id="comparison"></p></section>
<section><h2>每六个交易日安排一笔</h2>
<p>切换第一笔信号的日期。各行显示同一期间账户累计收益，空仓按零息处理。</p>
<div id="schedule" role="group" aria-label="起点编号"></div>
<small id="dates"></small>
<div id="accounts"></div>
<p id="outcome"></p>
<small>年内平移保留每年跳过的笔数，改变跳过的日期后取平均。一直持有从首笔买入到末笔卖出。两项均为事后比较。</small>
</section>
<section><small>2022 年 6 月至 2026 年 11 月。八只基金共用市场历史，两只日经基金有 211 个高溢价日重合。旧净值的首次披露时间未逐日验证，历史观察不等同于实盘验证。</small></section>
</main>
<script>
const data=__DATA__
const el=id=>document.getElementById(id)
const num=(v,d=2)=>v==null?'—':(v>0?'+':'')+v.toFixed(d).replace('-','−')
const sign=v=>v<0?'minus':'plus'
const current=()=>data[el('fund').value]
let start=0
function bars(id,rows,d){
 const max=Math.max(.01,...rows.map(([,v])=>Math.abs(v??0)))
 el(id).innerHTML=rows.map(([name,v])=>'<div class="row"><span>'+name+'</span><div class="track"><i class="'+sign(v)+'" style="'+(v<0?'right':'left')+':50%;width:'+48*Math.abs(v??0)/max+'%"></i></div><strong class="'+sign(v)+'">'+num(v,d)+(v==null?'':'%')+'</strong></div>').join('')
}
function select(i){
 start=i
 const s=current(),r=s.phases[i],t=s.timing[i]
 Array.from(el('schedule').children).forEach((b,j)=>b.setAttribute('aria-pressed',String(i===j)))
 el('dates').textContent='首个信号 '+r.start+' · 照买账户下单 '+r.n+' 笔 · 价差跳过 '+r.h+' 笔 · 公告跳过 '+r.w+' 笔'
 bars('accounts',[['每次照买',r.base],['按旧溢价跳过',r.rule],['按公告跳过',r.notice],['年内平移信号',t.shift],['一直持有',t.hold]],2)
 el('outcome').textContent=(r.marked?'存在未结交易，按可见价格估值。':'')+'旧溢价方案比公告方案相差 '+num(r.delta)+' 个百分点，相对一直持有相差 '+num(t.vsHold)+' 个百分点。'
}
function render(){
 const s=current(),q=s.groups
 el('grade').textContent=s.watch?'仅作模拟观察':'未通过'
 el('grade').className=s.watch?'':'fail'
 el('score').innerHTML='<div><h3>平均跳过增益</h3><b class="'+sign(s.high.gain)+'">'+num(s.high.gain,3)+'%</b></div><div><h3>高溢价信号日</h3><b>'+s.high.n+' 天</b></div>'
 el('note').textContent='跳过后有 '+s.positive+' 天避开亏损，'+s.missed+' 天错过盈利。与其余可比日的增益差为 '+num(s.diff,3)+' 个百分点，校正后 p 值 '+s.holm.toFixed(4)+'。'
 bars('groups',[['两者都有',q.both],['仅旧溢价',q.old],['仅公告',q.notice],['两者都无',q.none]].map(([name,g])=>[name+' '+g.n+' 天',g.gain]),3)
 el('comparison').textContent=(q.missing.n?'另有 '+q.missing.n+' 天缺少可比价差，按照买处理。':'')+'按所有计划日平均，旧溢价方案相对公告方案每次相差 '+num(s.avg*100,2)+' 基点。'
 select(start)
}
for(const [key,value] of Object.entries(data).sort((a,b)=>a[1].index-b[1].index))el('fund').add(new Option(key+' · '+value.name,key))
el('fund').onchange=render
for(let i=0;i<6;i++){
 const b=document.createElement('button')
 b.textContent=i+1;b.setAttribute('aria-label','起点 '+(i+1));b.onclick=()=>select(i)
 el('schedule').append(b)
}
render()
</script>
</html>
