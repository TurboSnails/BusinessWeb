<!doctype html>
<html lang="zh-CN">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>员工持股计划 · 下次公告有增购吗？</title>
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
.controls,.grid{display:grid;grid-template-columns:1fr 1fr;gap:14px 26px}
.controls{grid-template-columns:2fr 3fr;align-items:end;margin-top:18px}
label,select{min-width:0}
select{margin-top:5px;text-overflow:ellipsis}
#change{font-size:16px;color:var(--ink);padding:10px 14px;background:var(--soft);border-left:3px solid var(--pine)}
h3{font-size:16px;margin:12px 0 4px}
b{font-size:25px;letter-spacing:-.03em}
.line{background:#dce3e6;height:13px;position:relative;display:flex;margin:8px 0}
.bar{background:var(--pine)}
.gray{background:repeating-linear-gradient(135deg,#9caab4 0 2px,#eee 2px 5px)}
small{display:block}
#orders .between{border-bottom:1px solid var(--rule);padding:6px 0;font-size:15px}
#orders .between strong{color:var(--pine)}
#orders .between .neg{color:var(--rust)}
#notices{margin-top:18px}
#notices small{margin:3px 0 6px}
#notices a{display:block;overflow-wrap:anywhere}
#notices article{padding-bottom:12px}
#matches{margin:15px 0 6px}
@media(max-width:620px){main{padding:18px 15px 34px}.grid,.controls{grid-template-columns:minmax(0,1fr);gap:10px}h3{margin-top:6px}h2{font-size:18px}b{font-size:22px}nav{font-size:13px}}
</style>
<main>
<nav><a href="RESULTS.md">← 查看报告</a><span>L-376 · 沪深 A 股</span></nav>
<h1><span>员工持股计划</span><span>下次公告有增购吗？</span></h1>
<p>对照公告前十个交易日的量价形态。P2 表示阴线多缩量、阳线多放量，且阳线平均成交量至少是阴线的 1.3 倍。</p>
<label>本期披露<select id="state"><option value="Z">尚未买入 · 看是否开始买</option><option value="B">已经买入 · 看是否继续买</option></select></label>
<section aria-live="polite"><h2>45 天内下一份公告</h2>
<div class="grid" id="rates"></div>
<p>百分比只按股数可比的公告计算。色条按全部样本绘制，深绿代表股数增加，浅灰代表持平或减少，斜纹代表未知。</p>
<p id="change"></p><small id="range"></small></section>
<section><h2>公告后持有十日</h2>
<p>下一交易日开盘买入。按信号日等权计算，净收益已扣成本，三项差值均与同日对照的毛收益比较。</p>
<div class="grid" id="orders"></div>
<small>叠加 P2 的样本也在基础规则中。交易回测保留后续股数未知的信号，历史探索未作独立验证。</small>
</section>
<section><h2>逐笔查原公告</h2>
<div class="controls"><label>公告前形态<select id="pattern"><option value="1">出现 P2</option><option value="0">未出现 P2</option></select></label>
<label>后续股数<select id="result"><option value="">全部结果</option><option value="up">增加</option><option value="flat">持平</option><option value="down">减少</option><option value="unknown">无法判断</option></select></label></div>
<label id="matches" for="row"></label><select id="row" aria-labelledby="matches"></select>
<div id="notices" aria-live="polite"></div>
<small>同股相邻披露可能涉及不同计划，数量变化无法识别实际交易日或其他买方身份。完成公告沿用旧库分类，可能包含大宗交易或仅列分账户股数。更严格的复核见报告。原始 PDF 来自巨潮资讯。</small>
</section>
</main>
<script>
const data=__DATA__
const get=id=>document.getElementById(id)
const pct=(n,d=1)=>n==null?'—':(n*100).toFixed(d)+'%'
const diff=n=>n==null?'—':(n>0?'+':'')+(n*100).toFixed(2)
const span=a=>a?a.map(diff).join(' 至 ')+' 个百分点':'样本不足'
const reason={up:'股数增加',flat:'股数持平',down:'股数减少',absent:'45 天内没有续报',unparsed:'下一份公告无法归类',different:'期次或年份冲突',period:'无法确认累计数',multiple:'下次同日多份',same_day:'本次同日多份'}
const known=k=>['up','flat','down'].includes(k)
function update(){
 const k=get('state').value,s=data.summary[k]
 get('rates').innerHTML=[1,0].map(i=>{
  const a=s.groups[i],u=a.n-a.known
  return '<div><h3>'+(i?'出现':'未出现')+' P2</h3><div class="between"><b>'+pct(a.rate)+'</b><small>'+a.up+' / '+a.known+' 份可比</small></div><div class="line" aria-hidden="true"><div class="bar" style="width:'+pct(a.up/a.n,4)+'"></div><div class="gray" style="margin-left:auto;width:'+pct(u/a.n,4)+'"></div></div><small>共 '+a.n+' 份 · 未知 '+u+' 份</small></div>'
 }).join('')
 get('change').textContent='出现 P2 减去未出现 P2，增购比例相差 '+diff(s.diff)+' 个百分点。按证券重抽的 95% 区间为 '+span(s.ci)+'。'
 get('range').textContent='将未知记录分别按最有利和最不利情况计算，差值范围为 '+span(s.bounds)+'。'
 get('orders').innerHTML=[k,k+'V'].map(id=>{
  const r=data.trades[id]
  return '<div><h3>'+(id===k?'基础规则':'叠加 P2')+' · '+r.dates+' 个完整信号日</h3>'+[['十日净均',r.net,true],['相对规模动量',r.style?.mean],['相对行业',r.industry?.mean],['相对价量',r.tape?.mean]].map(([label,v,net])=>'<div class="between">'+label+'<strong class="'+(v<0?'neg':'')+'">'+diff(v)+(net?'%':' 个百分点')+'</strong></div>').join('')+'<p>校正后 p 值 '+r.holm.toFixed(4)+' · '+(r.watch?'模拟观察':'未通过')+'</p></div>'
 }).join('')
 list()
}
function list(){
 const x=get('result').value,select=get('row')
 const options=[]
 data.rows.forEach(([code,k,v,why,first],i)=>{
  if(k!==get('state').value||v!==Number(get('pattern').value)||(x&&x!==why&&!(x==='unknown'&&!known(why))))return
  options.push(new Option(first[0]+' · '+code+' · '+reason[why],i))
 })
 get('matches').textContent='选择披露记录（'+options.length+' 份）'
 select.replaceChildren(...options)
 select.disabled=!options.length
 if(!options.length)select.add(new Option('没有符合条件的记录',''))
 show()
}
function show(){
 const box=get('notices')
 box.replaceChildren()
 if(get('row').disabled)return
 const [code,,,why,...pair]=data.rows[get('row').value]
 pair.forEach((notice,i)=>{
  const cell=document.createElement('article')
  const h=document.createElement('strong')
  h.textContent=i?'下次 · '+reason[why]:code+' · 本期'
  cell.append(h)
  if(notice){
   const [day,title,url,n,cls]=notice,a=document.createElement('a'),num=document.createElement('small')
   num.textContent=day+' · '+(cls==='C'?'完成公告':'披露记录')+' · '+(n==null?'股数未知':n.toLocaleString('zh-CN')+' 股')
   a.href=url;a.textContent=title+' ↗';a.target='_blank';a.rel='noopener noreferrer'
   cell.append(num,a)
  }
  box.append(cell)
 })
}
get('row').onchange=show
get('state').onchange=update
get('pattern').onchange=get('result').onchange=list
update()
</script>
</html>
