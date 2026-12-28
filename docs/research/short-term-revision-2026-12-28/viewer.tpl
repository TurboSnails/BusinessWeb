<!doctype html>
<html lang="zh-CN">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>业绩预告修正后的十天 · L-348</title>
<style>
*{box-sizing:border-box}body{margin:0;font:16px/1.65 "PingFang SC","Microsoft YaHei",sans-serif;font-variant-numeric:tabular-nums;color:#18354a;background:#f6f6f3}
main{max-width:910px;margin:auto;padding:25px 20px 55px}a{color:#0c6860;text-underline-offset:3px}nav,.head{display:flex;align-items:baseline;justify-content:space-between;gap:10px;flex-wrap:wrap}
nav,small,label,p{color:#536878}small,nav,label{font-size:14px}h1{text-wrap:balance;font-size:clamp(24px,4vw,34px);line-height:1.4;letter-spacing:-.035em;margin:22px 0 5px}h2{font-size:19px;margin:0 0 8px}p{margin:0 0 15px;font-size:15px}
#options{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin:20px 0 10px}
button,select{color:inherit;background:white;font:inherit;border:1px solid #bfcbce;border-radius:5px;padding:9px;cursor:pointer}button{text-align:left;min-width:0}button span{display:block;font-size:13px;color:#526570}button:hover{border-color:#0e655e}button[aria-pressed=true]{color:white;background:#115e59;border-color:#115e59}button[aria-pressed=true] span{color:#ddf2ed}button:focus-visible,select:focus-visible{outline:3px solid #bf611f;outline-offset:1px}
select{max-width:100%;margin-left:8px;font-size:15px}
section{background:white;padding:18px 22px;margin-top:18px;border-top:3px solid #193e54}
.metrics{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin:14px 0 15px}strong{display:block;font-size:clamp(19px,3vw,28px);line-height:1.35}
.row{display:grid;grid-template-columns:148px minmax(50px,1fr) 85px;align-items:center;gap:10px;padding:8px 0}
.row b{text-align:right}.row small{display:block;font-size:12px}
.track{position:relative;height:16px;background:#f1f5f5}.track:after{content:"";position:absolute;left:50%;height:100%;width:1px;background:#98aeb7}.track i{position:absolute;top:2px;height:12px;background:#657da1}.trade i{background:#057568}.trade b{color:#05645b}.divider{font-size:13px;display:flex;gap:8px;align-items:center;margin:8px 0;color:#026458}.divider:before,.divider:after{content:"";flex:1;border-top:1px dashed #88b6ac}
#note{margin:11px 0 0;background:#f0f5f4;padding:10px 13px;font-size:14px}.example{border-top:1px solid #d9e1e4;padding:10px 0;display:grid;grid-template-columns:1fr auto;gap:4px 8px}.example small{grid-column:1/-1}
#explain{margin:15px 0}.muted{font-size:14px;margin-top:15px}
@media(max-width:710px){main{padding:15px 12px 32px}section{padding:13px 10px}#options{grid-template-columns:repeat(2,1fr);gap:6px}button{font-size:14px;padding:8px}button span{font-size:12px}
.row{grid-template-columns:101px minmax(30px,1fr) 62px;gap:6px;font-size:14px}.row small{font-size:11px}small{font-size:12px}.metrics{gap:4px}.metrics strong{font-size:clamp(15px,4.3vw,21px)}select{margin-left:0;display:block;width:100%;font-size:14px}label{width:100%}h2{font-size:17px}.example{font-size:14px}}
</style>
<main>
<nav><a href="RESULTS.md">← 回测报告</a><span>L-348　/　A 股业绩预告</span></nav>
<h1>公司改了利润预告，股价怎么走？</h1>
<p>上调指新下限超过原上限，下调指新上限低于原下限。强弱看公告日涨幅是否跑赢股票池，阴缩阳放看公告前十天。</p>
<div id="options" role="group" aria-label="修正方向与条件"></div>
<section>
<div class="head"><label>样本<select id="slice"></select></label><small id="count"></small></div>
<div class="metrics" aria-live="polite">
<div><small>公告日涨跌</small><strong id="initial"></strong></div>
<div><small>十日净均</small><strong id="net"></strong></div>
<div><small>晚一天买卖</small><strong id="late"></strong></div>
</div>
<div id="plot"></div>
<p id="note"></p>
</section>
<section>
<div class="head"><h2 id="earnTitle"></h2><small>同方向年度预告 · 含未入池公司</small></div>
<p id="earn"></p>
<div class="head"><h2>百万元模拟账户</h2><small>以下不随样本下拉框切换</small></div>
<div class="metrics" id="book"></div>
<p>单票上限 2%，每天至多五只，限价上浮 5%。下列交易按贡献排序，范围为归母净利润，单位万元。点击代码查看原公告。</p>
<div id="examples"></div>
</section>
<p class="muted">首个交易日收盘后才决定，次日开盘买，十个交易日后开盘卖。各阶段按信号日等权，不能相加。股价表现和年报落点分别统计，后续利润不用于选股。未验证竞价排队。</p>
</main>
<script>
const data=__DATA__, $=id=>document.getElementById(id)
const labels={U:'全部上调',US:'上调 · 偏强',UW:'上调 · 偏弱',UV:'上调 · 阴缩阳放',D:'全部下调',DS:'下调 · 偏强',DW:'下调 · 偏弱',DV:'下调 · 阴缩阳放'}
const fmt=(v,n=2)=>(v<0?'−':'+')+Math.abs(v).toLocaleString('en-US',{minimumFractionDigits:n,maximumFractionDigits:n})
const pct=v=>v==null?'—':fmt(v*100)+'%'
const range=a=>a.map(v=>String(v).replace('-','−')).join(' 至 ')
let active='U'
function render(){
 const r=data[active].stats[$('slice').value]
 $('count').textContent=r.days+' 个信号日 · '+r.n+' 次信号 · '+r.fills+' 次买入'
 $('initial').textContent=pct(r.ret)
 $('net').textContent=pct(r.net)
 $('late').textContent=pct(r.late_net)
 const fields=[['gap','首日跳空','相对前收'],['intraday','首日盘中','开盘至收盘'],['overnight','买入前跳空','首收至次开'],['gross','持有十日','未扣费用'],['net','持有十日','扣费后']]
 const scale=Math.max(.001,...fields.map(([key])=>Math.abs(r[key])))
 $('plot').innerHTML=fields.map(([k,label,sub],i)=>{
 const v=r[k],w=50*Math.abs(v)/scale
 return (i===3?'<div class="divider">次日开盘买入</div>':'')+'<div class="row '+(i>=3?'trade':'')+'"><div>'+label+'<small>'+sub+'</small></div><div class="track"><i style="left:'+(v<0?50-w:50)+'%;width:'+w+'%"></i></div><b>'+pct(v)+'</b></div>'
 }).join('')
 $('note').textContent='十日净均减去对照毛均，行业 '+pct(r.industry)+'，规模与动量 '+pct(r.style)+'，当日量价 '+pct(r.tape)+'。差值按百分点理解。'
}
function choose(key){
 active=key
 for(const b of $('options').children)b.setAttribute('aria-pressed',String(b.id===active))
 const q=data[key],d=q.earn
 $('slice').replaceChildren(...Object.keys(q.stats).map(k=>new Option(k,k)))
 $('earnTitle').textContent=(key[0]==='U'?'上调':'下调')+'后，年报更接近哪一版？'
 $('earn').textContent='可核对 '+d.used+' 份年报。实际利润落在原区间的有 '+d.oldInside+' 份，落在新区间的有 '+d.newInside+' 份，离新区间更近的有 '+d.closer+' 份。'
 $('book').innerHTML='<div><small>成交笔数</small><strong>'+q.full+'</strong></div><div><small>累计盈亏 / 元</small><strong>'+fmt(q.profit,0)+'</strong></div><div><small>晚一天 / 元</small><strong>'+fmt(q.delay,0)+'</strong></div>'
 $('examples').innerHTML=q.examples.map(x=>'<div class="example"><span><a href="https://static.cninfo.com.cn/'+x.path+'">'+x.code+'</a> · '+x.buy+'</span><b>'+fmt(x.pnl,0)+' 元</b><small>'+range(x.old)+' → '+range(x.new)+'</small></div>').join('')
 render()
}
for(const [key,label] of Object.entries(labels)){
 const b=document.createElement('button'),v=data[key].stats['全部']
 b.id=key;b.innerHTML=label+'<span>'+v.days+' 天　'+pct(v.net)+'</span>';b.onclick=()=>choose(key);$('options').append(b)
}
$('slice').onchange=render
choose('U')
</script>
</html>
