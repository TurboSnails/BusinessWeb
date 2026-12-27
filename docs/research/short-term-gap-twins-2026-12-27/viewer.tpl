<!doctype html>
<html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>财报高开 · 同一天换只股票会怎样？</title>
<style>
*{box-sizing:border-box}body{font:16px/1.65 system-ui,sans-serif;font-variant-numeric:tabular-nums;background:#f5f4ef;color:#202e42;margin:auto;max-width:890px;padding:24px 16px}header,.row,.grid{display:flex;align-items:center;gap:12px;justify-content:space-between;flex-wrap:wrap}h1{margin:26px 0 0;font-size:clamp(23px,4vw,35px);line-height:1.4}a{color:#214c7a}p{margin:8px 0 18px}small,footer{color:#566377;font-size:14px}section{background:white;border:1px solid #d6dde4;border-radius:12px;padding:19px;margin:18px 0}select{padding:7px 6px;background:#fff;color:inherit;font:inherit;border:1px solid #71839a;border-radius:6px;max-width:100%}strong{display:block;font-size:clamp(18px,3vw,28px)}svg{display:block;width:100%;margin:12px auto 0}h2{font-size:17px;margin:0 0 6px}.orange{color:#b84818}.blue{color:#275c88}#note{border-left:3px solid #396996;padding:4px 10px;margin:10px 0;background:#edf4fa}#spread{margin-bottom:0}button{background:white;border:1px solid #8c9aac;color:inherit;border-radius:6px;padding:5px 9px;cursor:pointer}button:disabled{opacity:.5}label{display:flex;align-items:center;gap:6px}input{flex:1;min-width:0;accent-color:#275c88}.bin{font-size:14px;color:#566377}@media(max-width:560px){section{padding:12px}body{font-size:14px}small,footer{font-size:13px}.grid{gap:6px}label{gap:3px}}
</style>
<main>
<header><a href="RESULTS.md">← 研究报告</a><small>L-275　A 股财报高开</small></header>
<h1>同一天换只股票会怎样？</h1>
<p>严格账户按利润改善选股。三组对照只重排现有标签，保留原交易成本、整手和现金限制。每组 4,999 次。</p>
<div class="row"><select id="method" aria-label="重排方式"><option value="S">同日随机选股</option><option value="L" selected>同日按成交额分层</option><option value="D">同年同候选数，交换日期名额</option></select><select id="period" aria-label="盈亏期间"><option value="end">全期累计</option></select></div>
<section>
<div class="grid"><div><small>严格盈亏（元）</small><strong class="orange" id="strict"></strong></div><div><small>对照均值</small><strong class="blue" id="avg"></strong></div><div><small>严格减对照</small><strong id="diff"></strong></div></div>
<svg role="img" viewBox="0 0 600 245" id="plot"></svg>
<div class="bin"><label>查看区间<input aria-label="选取柱形" id="bin" type="range" min="0" max="35"></label><span id="binText"></span></div>
<p id="spread"></p></section>
<section><h2>多少选择真的能变？</h2><div id="note"></div><span id="overlap"></span></section>
<footer>全期从 2010 年至 2023 年 9 月，2013 年之前没有符合时间索引的委托。分年按净值变化，账户跨年不重置。柱高表示模拟次数，橙线为严格账户。中间 95% 是重排分布，不能代表未来收益区间。</footer>
</main>
<script>
const [db,checks]=__DATA__, el=id=>document.getElementById(id),money=v=>Math.round(v).toLocaleString('zh-CN'), signed=v=>Math.round(v).toLocaleString('zh-CN',{signDisplay:'exceptZero'});
const desc={S:'固定各日通过利润筛选的数量，随机选出相同数量后，仍按成交额排序取前五。',L:'把同日候选按此前成交额中位数分成高低两半，分别固定通过数，再在各半内随机选。',D:'在同一年、候选数相同的日期之间重排通过数，再按同日随机方式选股票。'};
for(let y=2013;y<=2023;y++)el('period').add(new Option(y===2023?'2023 年至 9 月':y+' 年',String(y)));
function highlight(){
 const data=db[el('period').value],j=+el('bin').value,step=(data.max-data.min)/36;
 const bars=el('plot').querySelectorAll('rect');bars.forEach((b,i)=>b.setAttribute('fill',i===j?'#183b5f':'#76a2c4'));
 el('binText').textContent=money(data.min+j*step)+' 至 '+money(data.min+(j+1)*step)+' 元，'+data[el('method').value].bins[j]+' 次';
}
function draw(){
 const key=el('method').value,data=db[el('period').value],r=data[key],c=checks[key],x=(data.actual-data.min)/(data.max-data.min)*540+30;
 el('strict').textContent=money(data.actual);el('avg').textContent=money(r.avg);el('diff').textContent=signed(r.difference);
 el('plot').innerHTML=r.bins.map((v,i)=>{const h=v*175/Math.max(...r.bins);return '<rect x="'+(30+15*i)+'" width="13" y="'+(195-h)+'" height="'+h+'"/>'}).join('')+
 '<path d="M30 195 H570" stroke="#8996a1"/><path d="M'+x+' 6 V198" stroke="#c2541a" stroke-width="4"/>'+
 [0,.5,1].map((f,i)=>'<text x="'+[30,300,570][i]+'" y="229" font-size="21" fill="#354457" text-anchor="'+['start','middle','end'][i]+'">'+money(data.min+f*(data.max-data.min))+'</text>').join('');
 el('plot').querySelectorAll('rect').forEach((b,i)=>b.onclick=()=>{el('bin').value=i;highlight()});
 el('bin').value=Math.floor((x-30)/15);highlight();
 el('spread').textContent='对照中间 95% 落在 '+money(r.range[0])+' 至 '+money(r.range[1])+' 元之间。'+money(r.atLeast)+' 次达到或超过严格账户。';
 el('plot').setAttribute('aria-label',el('spread').textContent);
 el('note').textContent=desc[key];
 el('overlap').textContent='按整个样本统计，526 天中有 '+c.mutableDays+' 天的入选名单可以改变。785 个委托中，'+c.forced+' 个一定与严格账户相同，预计共重合 '+c.overlap.toFixed(1)+' 个。'
}
el('method').onchange=draw;el('period').onchange=draw;el('bin').oninput=highlight;draw()
</script></html>
