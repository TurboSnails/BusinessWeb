<!doctype html>
<html lang="zh-CN">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>巴西股市的阴缩阳放 · L-398</title>
<style>
*{box-sizing:border-box}
body{margin:0;background:#f8f7f3;color:#182e37;font:16px/1.6 system-ui,sans-serif;font-variant-numeric:tabular-nums}
main{max-width:780px;margin:auto;padding:26px 18px 45px}
nav,.options,.buttons,.line{display:flex;flex-wrap:wrap;align-items:center;gap:10px;justify-content:space-between}
nav,small,.note,label{font-size:.88rem;color:#465e67}
nav{border-bottom:1px solid #c3cdcc;padding-bottom:14px}
a{color:#0a6563;text-underline-offset:4px}
h1{font-size:clamp(1.38rem,5.5vw,2rem);line-height:1.32;margin:26px 0 10px}
h2{font-size:1.04rem;margin:0 0 16px}
p{margin:8px 0 20px}
button,select{font:inherit;font-size:.95rem;padding:9px 15px;border:1px solid #bccbce;color:inherit;background:white;border-radius:6px;cursor:pointer}
button[aria-pressed=true]{background:#1c4d57;color:white;border-color:#1c4d57}
select{color:#182e37;max-width:100%}
label{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
section{background:white;border:1px solid #d5dedd;border-radius:12px;padding:clamp(15px,3vw,26px);margin:16px 0}
.line{margin-bottom:5px}
.track{background:#eef2f1;height:12px;position:relative}
.track:after{content:'';position:absolute;left:50%;top:-3px;bottom:-3px;border-left:1px solid #56727a}
.bar{position:absolute;top:0;bottom:0;background:#007665}
.bar.neg{background:#b44724}
.item{margin-bottom:16px}
#comparison{display:block;font-size:1.25rem;padding:12px 0 4px;border-top:1px solid #d5dedd}
#detail{margin-bottom:0}
#method{border-left:3px solid #1c4d57;padding:0 0 0 12px;margin:22px 0}
@media(max-width:500px){main{padding:18px 12px}.buttons,label{width:100%}.buttons button,select{flex:auto;padding:9px 5px}.item .line{font-size:.9rem}}
</style>
<main>
<nav><a href="RESULTS.md">← 回测报告</a><span>L-398　巴西 B3</span></nav>
<h1>阴线缩量、阳线放量后，次日还能涨吗？</h1>
<p>2016 年 1 月至 2023 年 10 月。收盘后看信号，下一交易日开盘买、末笔卖。每个信号日等权，图中单位均为基点，100 基点等于 1%。</p>
<div class="options">
<div class="buttons"><button data-rule="P0" aria-pressed="true">昨阴缩量今阳放量</button><button data-rule="P2" aria-pressed="false">十日反复出现</button></div>
<label>样本<select id="part">
<option value="main">全部配对</option><option value="ON">普通股</option><option value="PN">优先股</option><option value="pre">2020 年前</option><option value="post">2020 年起</option>
</select></label></div>
<div id="method"></div>
<section aria-live="polite">
<h2 id="count"></h2>
<div id="chart"></div>
<strong id="comparison"></strong>
<div id="detail" class="note"></div>
</section>
<section>
<h2>执行条件变化后，还能领先吗？</h2>
<div id="stress"></div>
<small>各项为信号净均减匹配股票毛均。延迟及开盘极值检查同时调整信号和对照。柱形中心为零，向左表示负值。不同样本的交易日期可能重合。</small>
</section>
<p class="note">同日、同股别、相近的日内涨幅与相同阴阳线条件下，比较有无量能配合的股票。日线不提供交易人身份。没有证据可据此判断谁在买入或卖出。</p>
</main>
<script>
const data=__DATA__
const el=id=>document.getElementById(id)
let rule='P0'
const signed=x=>(x<0?'−':x>0?'+':'')+Math.abs(x*10000).toFixed(2)
function chart(entries){
 return entries.map(([name,x])=>{
 const width=Math.abs(x)*10000/160*100
 return '<div class="item"><div class="line"><span>'+name+'</span><b>'+signed(x)+'</b></div><div class="track"><div class="bar '+(x<0?'neg':'')+'" style="width:'+width+'%;left:'+(x<0?50-width:50)+'%"></div></div></div>'
 }).join('')
}
function show(){
 const r=data[rule][el('part').value]
 el('method').textContent=rule==='P0'?'昨天收低于开，成交股数减少。今天收高于开，成交股数增加。':'十根日 K 中至少三阴三阳。阴线缩量、阳线放量各占同类至少三分之二，阳线均量达到阴线的 1.3 倍。'
 el('count').textContent=r.days.toLocaleString('zh-CN')+' 个信号日，'+r.signals.toLocaleString('zh-CN')+' 笔配对信号'
 el('chart').innerHTML=chart([['信号股毛均',r.gross],['对照股毛均',r.bench],['信号股净均',r.net]])
 el('comparison').textContent='信号净均减对照毛均 '+signed(r.diff)+' 基点'
 el('detail').textContent='不计成本时相差 '+signed(r.grossDiff)+' 基点。按单边 15 基点计费，信号组合盈利的日期占 '+(r.win*100).toFixed(2)+'%。'
 el('stress').innerHTML=chart([['交易成本翻倍',r.double],['双方延迟一个交易日',r.delay],['开盘为最高或最低时不成交',r.edge]])
}
const buttons=document.querySelectorAll('[data-rule]')
buttons.forEach(btn=>btn.onclick=()=>{rule=btn.dataset.rule;buttons.forEach(b=>b.setAttribute('aria-pressed',String(b===btn)));show()})
el('part').onchange=show
show()
</script>
</html>
