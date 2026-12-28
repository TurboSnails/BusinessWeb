<!doctype html>
<html lang="zh-CN">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>重组过会，哪一段涨跌能交易？ · L-345</title>
<style>
*{box-sizing:border-box}body{margin:0;font:16px/1.65 "PingFang SC","Microsoft YaHei",sans-serif;font-variant-numeric:tabular-nums;color:#18354a;background:#f6f6f3}
main{max-width:910px;margin:auto;padding:25px 20px 55px}a{color:#0c6860;text-underline-offset:3px}nav,.head{display:flex;align-items:baseline;justify-content:space-between;gap:10px;flex-wrap:wrap}
nav,small,label,p{color:#536878}small,nav,label{font-size:14px}h1{font-size:clamp(24px,4vw,34px);line-height:1.4;letter-spacing:-.035em;margin:22px 0 5px}h2{font-size:19px;margin:0 0 8px}p{margin:0 0 15px;font-size:15px}
#options{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin:20px 0 10px}
button,select{color:inherit;background:white;font:inherit;border:1px solid #bfcbce;border-radius:5px;padding:9px;cursor:pointer}button{text-align:left}button span{display:block;font-size:13px;color:#526570}button:hover{border-color:#0e655e}button[aria-pressed=true]{color:white;background:#115e59;border-color:#115e59}button[aria-pressed=true] span{color:#ddf2ed}button:focus-visible,select:focus-visible{outline:3px solid #bf611f;outline-offset:1px}
select{max-width:100%;margin-left:8px;font-size:15px}
section{background:white;padding:18px 22px;margin-top:18px;border-top:3px solid #193e54}
.metrics{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin:14px 0 15px}strong{display:block;font-size:clamp(19px,3vw,28px);line-height:1.35}
.row{display:grid;grid-template-columns:148px minmax(50px,1fr) 85px;align-items:center;gap:10px;padding:8px 0}
.row b{text-align:right}.row small{display:block;font-size:12px}
.track{position:relative;height:16px;background:#f1f5f5}.track:after{content:"";position:absolute;left:50%;height:100%;width:1px;background:#98aeb7}.track i{position:absolute;top:2px;height:12px;background:#657da1}.trade i{background:#057568}.trade b{color:#05645b}.divider{font-size:13px;display:flex;gap:8px;align-items:center;margin:8px 0;color:#026458}.divider:before,.divider:after{content:"";flex:1;border-top:1px dashed #88b6ac}
#note{margin:11px 0 0;background:#f0f5f4;padding:10px 13px;font-size:14px}.example{border-top:1px solid #d9e1e4;padding:10px 0;display:grid;grid-template-columns:1fr auto;gap:4px 8px}.example small{grid-column:1/-1}
#explain{margin:15px 0}.muted{font-size:14px;margin-top:15px}
@media(max-width:600px){main{padding:15px 12px 32px}section{padding:13px 10px}#options{grid-template-columns:repeat(2,1fr);gap:6px}button{font-size:14px;padding:8px}button span{font-size:12px}
.row{grid-template-columns:101px minmax(30px,1fr) 62px;gap:6px;font-size:14px}.row small{font-size:11px}small{font-size:12px}.metrics{gap:4px}.metrics strong{font-size:clamp(15px,4.3vw,21px)}select{margin-left:0;display:block;width:100%;font-size:14px}label{width:100%}h2{font-size:17px}.example{font-size:14px}}
</style>
<main>
<nav><a href="RESULTS.md">← 回测报告</a><span>L-345　/　A 股并购重组</span></nav>
<h1>重组审核后，哪些涨跌还能买到？</h1>
<p>等公司披露、股票恢复交易，再观察一个交易日。最早从下一次开盘开始计算持仓收益。</p>
<div id="options" role="group" aria-label="审核结果与条件"></div>
<p id="explain"></p>
<section>
<div class="head"><label>对照样本<select id="slice"></select></label><small id="count"></small></div>
<div class="metrics" aria-live="polite"><div><small>首日涨跌</small><strong id="initial"></strong></div><div><small>十日净均</small><strong id="net"></strong></div><div><small>晚一天买卖</small><strong id="late"></strong></div></div>
<div id="plot"></div>
<p id="note"></p>
</section>
<section><div class="head"><h2>百万元模拟账户</h2><small>固定使用全样本</small></div>
<div class="metrics" id="book"></div>
<p>每只股票最多用净值的 2%，每天至多五只，挂单上限为参考价上浮 5%。账户包含没有足够对照的订单。</p>
<div id="examples"></div>
</section>
<p class="muted">旧制历史检验。收盘后才能知道当日完整价量，停牌或无成交期间无法按前收盘交易。未核验精确披露时刻、竞价排队和实际成交。样本切换用于解释，不能推定因果。</p>
</main>
<script>
const data=__DATA__;
const labels={A:'全部通过',U:'无条件通过',C:'有条件通过',F:'未获通过',AV:'通过＋阴缩阳放',FR:'未通过＋首日收阳',G:'通过未分型'};
const desc={A:'包括有条件、无条件和无法区分条件类型的通过公告。',U:'公告写明无条件通过。过会之后仍有交易落地风险。',C:'公告写明有条件通过，后续可能还需补充披露。',F:'公告显示本次审核未通过，检验次日买入能否等到反弹。',AV:'审核通过，披露前最后一个有成交日结束的十日窗口符合阴缩阳放。',FR:'未通过，但公告后首个交易日收盘价高于开盘价，仍可能低于停牌前的价格。'};
const $=id=>document.getElementById(id), pct=x=>x==null?'—':(x<0?'−':'+')+(Math.abs(x)*100).toFixed(2)+'%',yuan=x=>(x<0?'−':'+')+Math.abs(Math.round(x)).toLocaleString('zh-CN');
let active='A';
function draw(){
 const r=data[active].stats[$('slice').value];
 $('count').textContent=r.days+' 个信号日 · '+r.n+' 笔 · 模拟买入 '+r.fill+' 笔';
 $('initial').textContent=pct(r.ret);$('net').textContent=pct(r.net);$('late').textContent=pct(r.late_net);
 const fields=[['gap','复牌或开盘','上次收盘至首日开盘'],['intra','首日盘中','首日开盘至收盘'],['overnight','下单前跳空','首日收盘至次日开盘'],['gross','持有十日','扣费前'],['net','持有十日','税费与滑点后']];
 const scale=Math.max(.001,...fields.map(([key])=>Math.abs(r[key])));
 $('plot').innerHTML=fields.map(([key,l,s],i)=>{
 const v=r[key],w=Math.abs(v)*50/scale;
 return (i===3?'<div class="divider">次日开盘买入</div>':'')+'<div class="row '+(i>=3?'trade':'')+'"><div>'+l+'<small>'+s+'</small></div><div class="track"><i style="left:'+(v<0?50-w:50)+'%;width:'+w+'%"></i></div><b>'+pct(v)+'</b></div>'
 }).join('');
 $('note').textContent='十日净均减同期对照毛均，行业 '+pct(r.industry)+'，规模与动量 '+pct(r.style)+'，当日量价 '+pct(r.tape)+'。差值按百分点理解。各段按日期等权，不能相加。';
}
function choose(k){
 active=k;
 for(const b of $('options').children)b.setAttribute('aria-pressed',String(b.id===k));
 const v=data[k];
 $('explain').textContent=desc[k]+' 全样本校正 p = '+v.holm.toFixed(4)+'。';
 $('slice').replaceChildren(...Object.keys(v.stats).map(key=>new Option(key,key)));
 $('book').innerHTML='<div><small>成交笔数</small><strong>'+v.count+'</strong></div><div><small>累计盈亏 / 元</small><strong>'+yuan(v.profit)+'</strong></div><div><small>晚一天 / 元</small><strong>'+yuan(v.delay)+'</strong></div>';
 $('examples').innerHTML=v.trades.length?'<p>各取盈利和亏损金额最大的两笔，点击代码查看原公告。</p>'+v.trades.map(x=>'<div class="example"><span><a href="https://static.cninfo.com.cn/'+x.path+'">'+x.code+'</a> · '+labels[x.kind]+'</span><b>'+yuan(x.profit)+' 元</b><small>'+x.buy+' 买入 → '+x.sell+' 卖出 '+(x.csrc?'<a href="'+x.csrc.url+'">审核原文</a>':'')+'</small></div>').join(''):'<small>选择“全部通过”或“未获通过”查看交易实例。</small>';
 draw();
}
for(const [k,r] of Object.entries(data)){
 const b=document.createElement('button');b.id=k;b.innerHTML=labels[k]+'<span>'+r.stats['全部'].days+' 天　净均 '+pct(r.stats['全部'].net)+'</span>';b.onclick=()=>choose(k);$('options').append(b)
}
$('slice').onchange=draw;choose('A')
</script>
</html>
