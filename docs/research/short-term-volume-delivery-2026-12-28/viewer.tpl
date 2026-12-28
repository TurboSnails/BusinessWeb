<!doctype html>
<html lang="zh-CN">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>阴缩阳放 · 印度市场交割与盘中表现</title>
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
:focus-visible{outline:3px solid #8c410c;outline-offset:3px}
.grid{display:grid;grid-template-columns:1fr 1fr;gap:14px}
label,.grid div{min-width:0}
article{background:white;margin-top:16px;padding:20px;border-top:3px solid var(--ink)}
b,strong,output{font-variant-numeric:tabular-nums}
strong{display:block;font-size:clamp(19px,4vw,34px)}
.up{color:var(--pine)}.down{color:var(--rust)}
h2{margin-top:17px}
section{padding:14px;margin-top:16px;background:var(--soft)}
section p{margin:4px 0;color:var(--ink)}
#bars{margin-top:10px}
.year{padding:10px 0;border-top:1px solid var(--rule)}
.row{display:grid;grid-template-columns:75px 1fr 95px;align-items:center;font-size:14px;gap:6px;margin:6px 0}
.row b{text-align:right}
.track{position:relative;height:16px;background:#f3f4f0}
.track:after{position:absolute;left:50%;content:"";height:100%;border-left:1px solid var(--ink)}
i{position:absolute;height:12px;top:2px;background:currentColor}
.peer{color:#4d6378}
.year .between{font-size:14px}
@media(max-width:610px){
main{padding:14px 12px 32px}article,section{padding:14px}
.grid{gap:8px}.fields{grid-template-columns:1fr}
.row{grid-template-columns:39px 1fr 73px;font-size:13px}
}
</style>
<main>
<nav><a href="RESULTS.md">← 查看报告</a><span>L-367　/　印度 NSE</span></nav>
<h1>阴缩阳放后，<span>次日还能涨吗？</span></h1>
<p>2020 年 1 月至 2023 年 10 月。看到形态后，下个交易日开盘买、当天收盘卖。选择不同形态，查看和同日对照的差别。</p>
<div class="grid fields">
<label>量价形态<select id="pattern">
<option value="P0">P0 · 昨阴缩量，今阳放量</option>
<option value="P0+">P0+ · 两日形态且交割占比较高</option>
<option value="P2">P2 · 十日反复阴缩阳放</option>
<option value="P2+">P2+ · 十日形态且交割占比较高</option>
</select></label>
<label>双方单边成本<select id="cost"><option value="net">15 基点 · 基准</option><option value="gross">0 基点 · 毛收益</option><option value="double">30 基点 · 双倍成本</option></select></label>
</div>
<article>
<div class="grid" aria-live="polite">
<div><small>形态组 · 日均</small><strong id="result"></strong></div>
<div><small>对照组 · 日均</small><strong id="peer"></strong></div>
</div>
<p id="counts"></p>
<p id="definition"></p>
<section><b>成交有多少涉及交割？</b><p id="share"></p><p id="note"></p></section>
<h2>逐年看，结论还成立吗？</h2>
<p>同一天的证券先等权，再按日平均。中线为零，向左亏损，向右盈利，左右各 1%。</p>
<div id="bars"></div>
</article>
<p>两组使用相同费用。报告的主检验另要求信号净收益超过对照毛收益。四条规则均未过线。日线无法保证成交，交割股数无法识别买卖双方。</p>
</main>
<script>
const data=__DATA__
const el=id=>document.getElementById(id)
const set=(k,s)=>el(k).textContent=s
const sign=(n,k=3)=>(n<0?'−':n>0?'+':'')+Math.abs(n).toFixed(k)
const tone=n=>n<0?'down':'up'
const pct=n=>sign(n)+'%'
function bar(label,value,color){
 return '<div class="row"><span>'+label+'</span><div class="track"><i class="'+color+'" style="width:'+Math.abs(value)*50+'%;left:'+(50+Math.min(0,value)*50)+'%"></i></div><b class="'+color+'">'+pct(value)+'</b></div>'
}
function draw(){
 const key=el('pattern').value,rule=data[key],k=el('cost').value,r=rule[k],added=key.endsWith('+')
 set('result',sign(r.a,4)+'%');set('peer',sign(r.b,4)+'%')
 el('result').className=tone(r.a);el('peer').className='peer'
 set('counts',rule.n.toLocaleString('zh-CN')+' 条配对信号，覆盖 '+rule.days+' 天。形态组比对照组平均'+(r.a>=r.b?'多':'少')+Math.abs(100*(r.a-r.b)).toFixed(2)+' 基点。')
 set('definition',added?'只比较同样符合形态的证券。交割占比高于自身此前 20 日中位数的进形态组，其余进对照组。':(key==='P0'?'都满足昨阴今阳，只比较是否昨缩量、今放量。':'都满足十根内至少三阴三阳，形态组还要求至少三分之二阴线缩量、三分之二阳线放量，阳线均量至少是阴线的 1.3 倍。'))
 set('share','信号日交割占比均值，形态组 '+rule.share.toFixed(2)+'%，对照组 '+rule.b_share.toFixed(2)+'%。')
 set('note',added?'两组按交割占比筛选，本来就会有差距。看上方同费收益，才能比较哪组表现更好。':'交割占比相差 '+sign(rule.share-rule.b_share)+' 个百分点。看不到资金身份，不能凭此推断建仓。')
 el('bars').innerHTML=r.years.map(v=>'<div class="year"><div class="between"><b>'+v.year+' 年'+(v.year==='2023'?'至 10 月':'')+'</b><small>'+v.n+' 个信号日</small></div>'+bar('形态',v.a,tone(v.a))+bar('对照',v.b,'peer')+'</div>').join('')
}
el('pattern').onchange=el('cost').onchange=draw
draw()
</script>
</html>
