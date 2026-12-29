<!doctype html>
<html lang="zh-CN">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>同公司两类股票涨幅分化 · L-402</title>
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
<nav><a href="RESULTS.md">← 回测报告</a><span>L-402 · 巴西 B3 / 2016.01 – 2023.10</span></nav>
<h1>等到开盘再买，落后股还会追上吗？</h1>
<p>同一公司的普通股与优先股，日内涨幅相差至少 1 个百分点。按此前 20 日成交金额中位数区分哪一类更活跃。</p>
<div class="options">
<div class="buttons" role="group" aria-label="落后股成交金额">
<button data-rule="E1" aria-pressed="true">落后股成交较少</button>
<button data-rule="E2" aria-pressed="false">落后股成交较多</button>
</div>
<label>样本 <select id="part"><option value="main">全样本</option><option value="ON">落后股是普通股</option><option value="PN">落后股是优先股</option><option value="pre">截至 2019 年</option><option value="post">2020 年起</option><option value="recent">2022 年起</option><option value="exclude">剔除 CMIG</option></select></label>
</div>
<section aria-live="polite">
<h2><span id="count"></span> 个信号 · <span id="days"></span> 个交易日</h2>
<div id="bars"></div>
<strong id="comparison"></strong>
<p id="detail"></p>
</section>
<p id="method">以基点计，中央为零，左右各 160 基点。同日等额，再按信号日平均。主差用落后股净收益减领先股毛收益，按未舍入值计算。双倍成本只加在落后股一侧。</p>
<p class="note">隔夜差只看两边都有价格、各自跳空绝对值低于 20% 的配对，可能受除权影响。开盘才进场，赚不到这段差值。所有分组用于解释本次回测，未单独验证。</p>
</main>
<script>
const data=__DATA__
const el=id=>document.getElementById(id)
const signed=n=>(n<0?'−':'+')+Math.abs(n*10000).toFixed(2)
let rule='E1'
function render(){
 const r=data[rule][el('part').value]
 el('count').textContent=r.n.toLocaleString('zh-CN')
 el('days').textContent=r.days.toLocaleString('zh-CN')
 el('bars').innerHTML=[['gap','隔夜差 · 进场前'],['gross','落后股盘中毛收益'],['bench','领先股盘中毛收益'],['net','落后股盘中净收益'],['diff','主差'],['double','双倍成本主差']].map(([key,label])=>{
  const v=r[key],w=Math.abs(v)*10000/3.2
  return '<div class="item"><div class="line"><span>'+label+'</span><b id="'+key+'">'+signed(v)+'</b></div><div class="track"><i class="bar '+(v<0?'neg':'')+'" style="left:'+(v<0?50-w:50)+'%;width:'+w+'%"></i></div></div>'
 }).join('')
 el('comparison').textContent='主差 '+signed(r.diff)+' 基点'
 el('detail').textContent='盘中两股都不扣费，相差 '+signed(r.raw)+' 基点。隔夜差覆盖 '+r.gapN.toLocaleString('zh-CN')+' 对。'
}
const buttons=document.querySelectorAll('[data-rule]')
buttons.forEach(b=>b.onclick=()=>{
 rule=b.dataset.rule
 buttons.forEach(x=>x.setAttribute('aria-pressed',String(x===b)))
 render()
})
el('part').onchange=render
render()
</script>
</html>
