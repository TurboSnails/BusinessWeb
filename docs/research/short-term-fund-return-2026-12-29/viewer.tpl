<!doctype html>
<html lang="zh-CN">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>基金公司回访后的十天 · L-387</title>
<style>
*{box-sizing:border-box}body{margin:0;font:16px/1.65 "PingFang SC","Microsoft YaHei",sans-serif;font-variant-numeric:tabular-nums;color:#18354a;background:#f6f6f3}
main{max-width:910px;margin:auto;padding:25px 20px 55px}a{color:#0c6860;text-underline-offset:3px}nav,.head{display:flex;align-items:baseline;justify-content:space-between;gap:10px;flex-wrap:wrap}
nav,small,label,p{color:#536878}small,nav,label{font-size:14px}h1{text-wrap:balance;font-size:clamp(24px,4vw,34px);line-height:1.4;letter-spacing:-.035em;margin:22px 0 5px}h2{font-size:19px;margin:0 0 8px}p{margin:0 0 15px;font-size:15px}
#options{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin:20px 0 10px}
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
#pairButtons{display:flex;flex-wrap:wrap;gap:6px;margin:14px 0}#pairButtons button{font-size:14px;min-height:44px}#earn{min-height:5em}h1{text-wrap:balance}.example small{word-break:keep-all;overflow-wrap:anywhere}</style>
<main>
<nav><a href="RESULTS.md">← 回测报告</a><span>L-387　/　A 股机构调研</span></nav>
<h1>基金公司回访后，跟买能赚多少？</h1>
<p>同一股票在 7 至 90 天内再次出现同名基金公司，记为回访。披露当日或其后首个交易日收盘决定，次日开盘买入。</p>
<div id="options" role="group" aria-label="调研分组"></div>
<section>
<div class="head"><label>样本<select id="slice"></select></label><small id="count"></small></div>
<div class="metrics" aria-live="polite">
<div><small>信号日涨跌</small><strong id="initial"></strong></div>
<div><small>十日净均</small><strong id="net"></strong></div>
<div><small>晚一天买卖</small><strong id="late"></strong></div>
</div>
<div id="plot"></div>
<p id="note"></p>
</section>
<section>
<div class="head"><h2 id="earnTitle"></h2><small>同日比较 · 全期</small></div>
<div id="pairButtons" role="group" aria-label="同日对照">
<button id="repeat">回访与未回访</button>
<button id="band">限定同等来访规模</button>
<button id="pattern">回访叠加阴缩阳放</button>
</div>
<p id="earn" aria-live="polite"></p>
<div class="head"><h2>百万元模拟账户</h2><small>以下不随样本下拉框切换</small></div>
<div class="metrics" id="book"></div>
<p>单票上限 2%，每天至多五只，限价上浮 5%。列出盈利与亏损最大的各两笔成交。</p>
<div id="examples"></div>
</section>
<p class="muted">首个交易日收盘后才决定，次日开盘买，十个交易日后开盘卖。各阶段按信号日等权，不能相加。偏强指信号日跑赢股票池。形态看此前十天。回访只核对机构名称，不代表基金已买入。未验证竞价排队。</p>
</main>
<script>
const data=__DATA__, $=id=>document.getElementById(id)
const labels={R:'有回访',G:'至少三家回访',N:'未发现回访',S:'回访且当天偏强',RV:'回访＋阴缩阳放',NV:'未回访＋阴缩阳放'}
const fmt=(v,n=2)=>(v<0?'−':'+')+Math.abs(v).toLocaleString('en-US',{minimumFractionDigits:n,maximumFractionDigits:n})
const pct=v=>v==null?'—':fmt(v*100)+'%'
let active='R'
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
 const q=data[key]
 $('slice').replaceChildren(...Object.keys(q.stats).map(k=>new Option(k,k)))
 $('book').innerHTML='<div><small>成交笔数</small><strong>'+q.full+'</strong></div><div><small>累计盈亏 / 元</small><strong>'+fmt(q.profit,0)+'</strong></div><div><small>晚一天 / 元</small><strong>'+fmt(q.delay,0)+'</strong></div>'
 $('examples').innerHTML=q.examples.map(x=>'<div class="example"><span>'+x.code+' · '+x.buy+' 买入</span><b>'+fmt(x.pnl,0)+' 元</b><small>'+x.meeting+ ' 活动　'+x.publication+' 披露　'+x.sell+' 卖出<br>回访 '+x.revisits+' 家 / 来访 '+x.funds+' 家</small></div>').join('')
 render()
}
for(const [key,label] of Object.entries(labels)){
 const b=document.createElement('button'),v=data[key].stats['全部']
 b.id=key;b.innerHTML=label+'<span>'+v.days+' 天　'+pct(v.net)+'</span>';b.onclick=()=>choose(key);$('options').append(b)
}
$('slice').onchange=render
choose('R')
function contrast(k){
 const d=data.R.paired[k]
 const names={repeat:'回访组减未匹配回访组',band:'来访家数同档，回访组减未匹配回访组',pattern:'回访股内，出现形态组减未出现形态组'}
 for(const id of Object.keys(names))$(id).setAttribute('aria-pressed',String(id===k))
 $('earnTitle').textContent='控制交易日后，差多少？'
 $('earn').textContent=names[k]+'。共同 '+d.all.days+' 天，十日净均差 '+fmt(100*d.all.net,3)+' 个百分点，扣除行业后 '+fmt(100*d.all.industry,3)+' 个百分点。原始差值在 2021 年前为 '+fmt(100*d.early.net,3)+'，2021 年起为 '+fmt(100*d.late.net,3)+' 个百分点。'
}
for(const k of ['repeat','band','pattern'])$(k).onclick=()=>contrast(k)
contrast('repeat')
</script>
</html>
