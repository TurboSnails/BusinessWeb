<!doctype html>
<html lang="zh-CN">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>休市后，哪段收益能拿到？ · L-298</title>
<style>
*{box-sizing:border-box}
body{margin:0;background:white;color:#163752;font:16px/1.6 system-ui,"PingFang SC","Microsoft YaHei",sans-serif;font-variant-numeric:tabular-nums}
main{width:min(880px,93%);margin:clamp(16px,4vw,42px) auto}
a{color:#006460;text-underline-offset:4px}
h1{font-size:clamp(22px,4vw,36px);line-height:1.28;margin:15px 0 7px}
p{margin:6px 0 16px;max-width:46em}
button,select{min-height:44px;font:inherit;color:inherit;border:0;border-radius:5px;cursor:pointer}
button{background:#edf3f9;padding:6px 15px}
button:hover{box-shadow:inset 0 0 0 1px #086f72}
.bar button[aria-pressed=true]{background:#163752;color:white}
select{background:white;padding:6px 10px;border:1px solid #7893a8}
:focus-visible{outline:3px solid #ab4514;outline-offset:2px}
.bar,.legend{display:flex;flex-wrap:wrap;gap:5px;align-items:center}
.bar label{margin-left:auto}
.legend{gap:10px 20px;font-size:14px;margin:18px 0 6px}
.legend span{display:flex;align-items:center;gap:7px}
.dot{width:10px;height:10px;border-radius:50%;display:block}
.pre{background:#667f94}
.pos{background:#007467}
.neg{background:#ab4514}
.row{display:grid;grid-template-columns:minmax(88px,1.5fr) minmax(100px,4fr) 5em;gap:8px;align-items:center;width:100%;border-radius:0;text-align:left;font-size:15px;background:white;border-bottom:1px solid #dbe5ed;padding:6px 9px}
.row[aria-pressed=true]{background:#e7f2f6;box-shadow:inset 4px 0 #007467}
.row b{text-align:right}
.row em{font-style:normal;font-size:12px}
.plot{position:relative;height:35px;background:linear-gradient(90deg,transparent calc(50% - .5px),#8299ac calc(50% - .5px),#8299ac calc(50% + .5px),transparent calc(50% + .5px))}
.plot i{position:absolute;display:block}
.plot .dot{transform:translateX(-50%);top:4px}
.mark{height:9px;bottom:5px;min-width:1px}
.axis{color:#4b647a;font-size:13px;border:none;padding-bottom:1px}
.axis div{display:flex;justify-content:space-between}
#caption{font-size:14px;color:#4b647a;margin:9px 0}
h2{font-size:20px;margin:17px 0 6px}
#details p{margin:5px 0}
#tail{background:#f3f6f8;padding:10px 14px;margin:12px 0;font-size:14px}
small{display:block;font-size:14px;color:#4b647a;margin-top:12px}
@media(max-width:585px){.bar label{display:none}.bar{display:grid;grid-template-columns:1fr 1fr}.bar select{grid-column:1/-1;width:100%}.row{grid-template-columns:63px 1fr 53px;font-size:14px;padding:5px 7px;gap:6px}.row em{display:block;line-height:1.15}.legend{font-size:13px;gap:4px 14px}.axis{font-size:12px}.bar button{padding:4px}#details{font-size:15px}}
</style>
<main>
<a href="RESULTS.md">查看 L-298 回测报告</a>
<h1>亚太休市，美股 ETF 隔夜会反弹吗？</h1>
<p>美股开盘后，比较各基金和标普 500 ETF 的含息跳空幅度。等到收盘才买，下一交易日开盘卖。16 条规则均未通过。</p>
<div class="bar">
<button data-side="weak">开盘弱于标普</button><button data-side="strong">开盘持平或更强</button>
<label for="measure">比较口径</label>
<select id="measure" aria-label="比较口径"><option value="net">隔夜净收益</option><option value="gross">隔夜毛收益</option><option value="A">净收益减同基金普通日毛收益</option><option value="B">净收益减同一晚标普毛收益</option></select>
</div>
<div class="legend"><span id="pre"><i class="dot pre"></i>当日日内毛收益，仅供对照</span><span><i class="dot pos"></i>正值</span><span><i class="dot neg"></i>负值</span></div>
<div class="row axis"><span>当地市场</span><div id="axis"></div><b>基点</b></div>
<div id="plot" role="group" aria-label="选择市场查看明细"></div>
<p id="caption">每行按有匹配的交易日取平均。点选市场查看成本和最差两晚。1 基点等于 0.01%。</p>
<section id="details" aria-live="polite"></section>
<small>2014 年 1 月至 2026 年 11 月。合并组同日等额分配，交易账户包含没有匹配的日期。每端扣 5 基点。比较区间为未作多重校正的 95% 描述区间。</small>
</main>
<script>
const data=__DATA__
const names={ALL:['七地合并',''],CN:['沪深','ASHR'],HK:['香港','EWH'],TW:['台湾','EWT'],JP:['日本','EWJ'],KR:['韩国','EWY'],AU:['澳洲','EWA'],IN:['印度','INDA']}
let side='weak',country='ALL'
const get=s=>document.querySelector(s),sel=get('#measure'),item=k=>data[k+'_'+side],signed=v=>(v<0?'−':'+')+Math.abs(v).toFixed(2)
const value=r=>['A','B'].includes(sel.value)?r[sel.value].mean:r[sel.value]
function details(){
 const r=item(country)
 for(const b of document.querySelectorAll('[data-country]'))b.setAttribute('aria-pressed',b.dataset.country===country)
 const key=sel.value
 const ci=r[key]?.ci
 const detail=ci?'相对差额的区间为 '+signed(ci[0])+' 至 '+signed(ci[1])+' 基点。':'当日日内毛均 '+signed(r.intra)+' 基点，这段涨跌发生在买入前。'
 get('#details').innerHTML='<h2>'+names[country].join(' ')+'　'+r.matched+' 个匹配日</h2><p>'+detail+'隔夜毛均 '+signed(r.gross)+' 基点，扣费后为 <b>'+signed(r.net)+' 基点</b>。</p><p>全部 '+r.trades+' 笔交易中，'+(100*r.win).toFixed(1)+'% 盈利。10 万美元账户期末为 '+Math.round(r.account.balance).toLocaleString('zh-CN')+' 美元，最大回撤 '+signed(100*r.account.drawdown)+'%。</p><div id="tail"><b>毛收益最差的两晚</b>'+r.tail.map(([d,u,n,ks])=>'<p>'+d+' 至 '+u.slice(5)+'　'+ks.map(k=>names[k][1]).join('、')+'　<b>'+signed(n/100)+'%</b></p>').join('')+'</div>'
}
function render(){
 const show=['gross','net'].includes(sel.value)
 get('#pre').style.display=show?'flex':'none'
 for(const b of document.querySelectorAll('[data-side]'))b.setAttribute('aria-pressed',b.dataset.side===side)
 const scale=Math.ceil(Math.max(...Object.values(data).map(r=>Math.max(Math.abs(value(r)),show?Math.abs(r.intra):0)))/10)*10
 get('#axis').innerHTML='<span>−'+scale+'</span><span>0</span><span>+'+scale+'</span>'
 get('#plot').innerHTML=Object.entries(names).map(([k,[title,code]])=>{
 const r=item(k),v=value(r),x=50*v/scale
 return '<button class="row" data-country="'+k+'"><span>'+title+' <em>'+code+'</em></span><span class="plot" aria-hidden="true">'+(show?'<i class="dot pre" style="left:'+(50+50*r.intra/scale)+'%"></i>':'')+'<i class="mark '+(x<0?'neg':'pos')+'" style="left:'+Math.min(50,50+x)+'%;width:'+Math.abs(x)+'%;'+(show?'':'bottom:13px')+'"></i></span><b>'+signed(v)+'</b></button>'
 }).join('')
 for(const b of document.querySelectorAll('[data-country]'))b.onclick=()=>{country=b.dataset.country;details()}
 details()
}
for(const b of document.querySelectorAll('[data-side]'))b.onclick=()=>{side=b.dataset.side;render()}
sel.onchange=render;render()
</script></html>
