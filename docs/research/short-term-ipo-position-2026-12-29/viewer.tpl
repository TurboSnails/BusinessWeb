<!doctype html>
<html lang="zh-CN">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>科创板打新 · 底仓要花多少钱？</title>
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
.filters,.pair{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px 24px}
select{margin-top:5px}
h3{font-size:15px;margin:15px 0 4px}
b{font-size:clamp(23px,4vw,33px);letter-spacing:-.02em}
.pos{color:var(--pine)}
.neg{color:var(--rust)}
small{display:block}
.row{display:grid;grid-template-columns:7em 1fr 6.5em;align-items:center;gap:10px;margin:9px 0;font-size:15px}
.row strong{text-align:right}
.track{height:15px;position:relative;background:linear-gradient(to right,transparent calc(50% - .5px),#738992 calc(50% - .5px),#738992 calc(50% + .5px),transparent calc(50% + .5px))}
.track i{position:absolute;top:2px;height:11px;background:currentColor}
.total{background:var(--soft);padding:10px 12px;font-size:15px;color:var(--ink)}
.choice{margin:14px 0}
#list{display:grid;grid-template-columns:repeat(10,minmax(0,1fr));gap:4px;margin:15px 0}
button{min-height:83px;border:1px solid transparent;background:#ecf0ef;color:var(--ink);border-radius:4px;cursor:pointer;font:inherit;font-size:13px;padding:0 0 3px}
button:hover{border-color:var(--ink)}
button[aria-pressed=true]{border-color:var(--ink);box-shadow:inset 0 0 0 1px var(--ink);background:white}
button span{display:block;position:relative;height:55px;border-bottom:1px solid transparent;background:linear-gradient(transparent 49%,#95a6ac 49% 51%,transparent 51%)}
button i{position:absolute;left:25%;width:50%;background:currentColor}
#detail{border-left:3px solid var(--pine);padding:6px 12px}
#detail p{margin-bottom:4px}
@media(max-width:580px){main{padding:18px 15px 36px}.filters{grid-template-columns:minmax(0,1fr)}.pair{gap:9px}.row{gap:4px;grid-template-columns:6.6em 1fr 5.3em;font-size:13px}h2{font-size:17px}#list{grid-template-columns:repeat(5,1fr)}nav{font-size:13px}h3{font-size:14px}}
</style>
<main>
<nav><a href="RESULTS.md">← 查看报告</a><span>L-377 · 科创板打新</span></nav>
<h1>为了打新，<span>值得买几天股票吗？</span></h1>
<p>从没有沪市股票开始，每 20 个交易日尝试建仓一次。假设已有权限，另有现金可足额缴款。下列金额为每户累计元数，按 20 种起点等权。</p>
<div class="filters">
<label>每轮底仓预算<select id="holding"><option value="1">35 万元 · 持 1 晚</option><option value="5">7 万元 · 持 5 晚</option></select></label>
<label>统计区间<select id="period"><option value="all">2019 年 6 月至 2023 年 9 月</option><option value="recent">2022 年起至 2023 年 9 月</option></select></label>
</div>
<section aria-live="polite">
<div class="pair"><div><h2>打新净增量</h2><b id="ipo"></b></div><div><h2>合计相对现金</h2><b id="net"></b></div></div>
<p id="fills"></p>
<div id="lines"></div>
<p class="total" id="explain"></p>
<small>股票毛利采用复权估算。交易费包含滑点，资金占用按年化 2% 计。打新扣除申购时间、缴款利息与首日开盘卖出费用。</small>
</section>
<section>
<h2>换一个起点，合计会差多少？</h2>
<p id="spread"></p>
<div id="list" role="group" aria-label="建仓起点编号"></div>
<div id="detail" aria-live="polite"></div>
<p>每根柱子对应一个起点，向上为优于现金，向下为落后。相邻起点相隔一个交易日。各起点使用同一段历史，不能事后挑最佳日期。</p>
</section>
<section><h2>单户抽签的不确定性</h2>
<p id="risk"></p><small>每个起点根据公告中签尾号模拟 5 万户。仅重抽配号，底仓和新股行情固定。历史探索，两种持仓方式均未进入模拟观察。</small>
</section>
</main>
<script>
const data=__DATA__
const el=id=>document.getElementById(id)
const money=v=>(v>0?'+':'')+Math.round(v).toLocaleString('en-US').replace('-','−')
const pct=v=>(100*v).toFixed(2)+'%'
const sign=v=>v<0?'neg':'pos'
let index=0
function current(){return data[el('holding').value][el('period').value]}
function pick(i){
 index=i
 const r=current().phases[i]
 Array.from(el('list').children).forEach((b,j)=>b.setAttribute('aria-pressed',String(i===j)))
 el('detail').innerHTML='<strong>起点 '+(i+1)+' · 区间内首轮 '+r.start+'</strong><p>底仓净额 '+money(r.stock)+' 元，打新 '+money(r.ipo)+' 元，合计 <strong class="'+sign(r.net)+'">'+money(r.net)+' 元</strong>。</p><p>参与 '+r.applications+' 次，期望中 '+r.expected.toFixed(3)+' 签。模拟账户中 '+pct(r.loss)+' 落后现金。</p>'
}
function render(){
 const {summary:s,phases:p}=current()
 for(const k of ['ipo','net']){el(k).textContent=money(s[k]);el(k).className=sign(s[k])}
 el('fills').textContent='平均申购 '+s.applications.toFixed(2)+' 次，期望中 '+s.expected.toFixed(3)+' 签。'
 const items=[['股票毛盈亏',s.gross],['股票交易费',-s.fees],['资金占用',-s.carry],['打新净增量',s.ipo]]
 const max=Math.max(...items.map(a=>Math.abs(a[1])))
 el('lines').innerHTML=items.map(([k,v])=>'<div class="row"><span>'+k+'</span><div class="track"><i class="'+sign(v)+'" style="'+(v<0?'right':'left')+':50%;width:'+50*Math.abs(v)/max+'%"></i></div><strong>'+money(v)+'</strong></div>').join('')
 el('explain').textContent='打新收入可覆盖底仓成本的 '+pct(s.coverage)+'。若股票毛涨跌归零，合计相对现金为 '+money(s.flat)+' 元。'
 el('risk').textContent='模拟单户有 '+pct(s.noWin)+' 全程未中，'+pct(s.loss)+' 落后现金。合计中位数 '+money(s.median)+' 元，第 5 至 95 百分位为 '+money(s.p05)+' 至 '+money(s.p95)+' 元。'
 el('spread').textContent='20 个起点中有 '+s.positive+' 个期望为正。点选下方编号查看每次结果。'
 const bound=Math.max(...p.map(a=>Math.abs(a.net)))
 el('list').replaceChildren(...p.map((r,i)=>{
  const b=document.createElement('button')
  b.type='button';b.setAttribute('aria-label','起点 '+(i+1)+' 合计 '+money(r.net)+' 元')
  b.innerHTML='<span><i class="'+sign(r.net)+'" style="'+(r.net<0?'top':'bottom')+':50%;height:'+48*Math.abs(r.net)/bound+'%"></i></span>'+(i+1)
  b.onclick=()=>pick(i)
  return b
 }))
 pick(index)
}
el('holding').onchange=el('period').onchange=render
render()
</script>
</html>
