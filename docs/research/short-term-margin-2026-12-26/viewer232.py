"""Build a self-contained comparison of matched flows and five-session returns."""

import json
from pathlib import Path

HERE = Path(__file__).resolve().parent
data = {
    k: json.loads((HERE / (k + ".json")).read_text())
    for k in ["results", "following", "persistence"]
}
page = """<!doctype html><html lang="zh"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>阴缩阳放后，融资余额增加了吗？</title>
<style>
*{box-sizing:border-box}body{margin:0 auto;max-width:860px;padding:32px 16px 55px;background:#f5f4ef;color:#152f3a;font:16px/1.65 system-ui;font-variant-numeric:tabular-nums}
header{font-size:13px;letter-spacing:1px;color:#326460}h1{font-size:clamp(25px,5vw,36px);line-height:1.35;margin:10px 0}h2{font-size:21px;margin:0 0 12px}
section{padding:clamp(14px,3vw,26px);background:white;border-radius:16px;margin-top:16px}select{font:inherit;color:inherit;max-width:100%;padding:6px 10px;border:1px solid #bccdc9;border-radius:8px;background:#fff;margin:4px 0 10px}
small,p{display:block;color:#445d67;font-size:14px;margin:8px 0}article{border-top:1px solid #e6ebe9;padding:12px 0}
.line{display:flex;justify-content:space-between;gap:10px;align-items:center}b{white-space:nowrap}em{font-style:normal;font-size:13px}
.track{height:9px;border-radius:7px;background:#eff2ef;margin:6px 0;position:relative;overflow:hidden}.track i{height:100%;display:block;background:#13786e;position:absolute}.track .ref{background:#94a8b0}.neg{color:#a94d2f}.pos{color:#0b7365}.axis{border-left:1px solid #747f83;position:absolute;left:50%;height:100%}
</style>
<header>沪深 A 股　/　月末样本　/　2013.02 – 2023.08</header>
<h1>阴缩阳放后，融资余额增加了吗？</h1>
<p>两张图分别研究资金和收益。融资数据看不出持有人身份。六条交易规则均未达到观察门槛。</p>
<label>范围　<select id="span"><option value="all">全期 · 两市</option><option value="early">2019 年前</option><option value="recent">2019 年起</option><option value="sh">仅上海</option><option value="sz">仅深圳</option></select></label>
<section><h2>01　形态与融资</h2><select id="pattern" aria-label="量价形态"><option value="P0">昨阴缩量，今阳放量</option><option value="P2">十日反复阴缩阳放</option></select>
<small id="caption"></small><div id="flow"></div>
<p>绿条为形态组，灰条为未出现形态的五只相似股票。横轴 0 至 100%，差值单位为百分点。月末记为 t。带 * 为事后补查，要求后续仍有余额记录，样本可能不同。深市缺少相邻日补查。</p></section>
<section><h2>02　月末融资选股的五日收益</h2>
<select id="rule" aria-label="选股规则"><option value="F-">F−　融资余额变化率最低</option><option value="F+">F+　融资余额变化率最高</option><option value="P+">P+　融资买入占比最高</option><option value="P-">P−　融资买入占比最低</option><option value="D+">D+　融资与融券秩差最高</option><option value="D-">D−　融资与融券秩差最低</option></select>
<p>融资余额变化率按两月末余额之差除以期末流通市值计算。每月各所各选十只，次月第二个交易日开盘买，五日后开盘卖。</p>
<div id="bars"></div><small id="note"></small></section>
<p>交易成本及成交按研究模型估计。历史数据已反复使用，未进行独立样本验证。</p>
<script>
const d=DATA,el=id=>document.getElementById(id),pct=x=>(x*100).toFixed(2)+'%',num=x=>(x>0?'+':'')+(100*x).toFixed(3),color=x=>x>=0?'pos':'neg';
function draw(){
const k=el('pattern').value,g=el('span').value,w=el('rule').value;
const a=d.results.patterns[k][g],b=d.persistence[k][g],c=d.following[k][g];
el('caption').textContent=a.hits.toLocaleString('zh-CN')+' 个可匹配股票月，先按交易所等权，再按月等权。';
const sets=[['当天融资买入额占成交额',a.P],['当月融资余额增加',a.growth],['沪市当天买入超过偿还',a.positive],['沪市 t+5 余额高于 t−1 *',b.end],['沪市 t+5 余额高于 t *',b.follow],['下一月余额增加 *',c.next]];
el('flow').innerHTML=sets.filter(([title,r])=>r).map(([title,r])=>'<article><div class="line"><span>'+title+'</span><b class="'+color(r.diffA)+'">'+num(r.diffA)+'</b></div><em>'+pct(r.hit)+' 对 '+pct(r.A)+'　·　'+r.n+' 个月</em><div class="track"><i style="width:'+pct(r.hit)+'"></i></div><div class="track"><i class="ref" style="width:'+pct(r.A)+'"></i></div></article>').join('');
const t=d.results.tests[w],x=t.groups[g],items=[['毛收益',x.gross],['扣费后收益',x.net],['净收益减相似股毛收益',x.A],['净收益减其余股毛收益',x.B]];
if(g==='all')items.push(['双方扣费后与相似股之差',t.A.paid],['双方扣费后与其余股之差',t.B.paid]);
let scale=Math.max(...items.map(r=>Math.abs(r[1])));
el('bars').innerHTML=items.map(([title,r],i)=>'<article><div class="line"><span>'+title+'</span><b data-value="'+r+'" class="'+color(r)+'">'+num(r)+(i<2?'%':' 点')+'</b></div><div class="track"><i style="left:'+(50+Math.min(0,50*r/scale))+'%;width:'+50*Math.abs(r)/scale+'%;background:'+(r<0?'#bc684b':'#13786e')+'"></i><span class="axis"></span></div></article>').join('');
el('note').textContent=x.months+' 个观察月，横轴中心为零，长度按本组最大绝对值缩放。点表示百分点。全样本主检验校正 p = '+t.holm.toFixed(3)+'。';
}
document.querySelectorAll('select').forEach(s=>s.onchange=draw);draw()
</script></html>"""
(HERE / "viewer.html").write_text(
    page.replace("DATA", json.dumps(data, ensure_ascii=False))
)
