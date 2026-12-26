"""Generate a self-contained, filterable evidence table."""

from html import escape

from audit256 import rows
from fetch256 import HERE


def fmt(n):
    return f"{int(n):,}"


def link(r, text):
    page = r["page"].split("-")[0]
    return f'<a href="https://static.cninfo.com.cn/{escape(r["path"])}#page={page}" target="_blank" rel="noopener">{escape(text)} ↗</a>'


def value(r):
    if not r["high"]:
        return "表不完整" if r["count"] == "5" else "缺表"
    if r["fund"]:
        return f"<strong>{fmt(r['fund'])}</strong> · 第 {r['rank']} 名"
    return "0 – " + fmt(r["high"])


def cell(r):
    est = (
        "清单缺券"
        if r["state"] == "absent"
        else "无清单"
        if r["state"] == "missing"
        else "清单折算 " + f"{float(r['estimate']):,.2f}"
    )
    return f"<td>{value(r)}<small>{est}</small>{link(r, r['name'] + ' · ' + r['code'])}</td>"


def main():
    data = {r["id"]: r for r in rows("holdings.csv")}
    records = sorted(rows("paired.csv"), key=lambda x: x["when"], reverse=True)
    options = "".join(
        f"<option>{d}</option>"
        for d in sorted({r["when"] for r in records}, reverse=True)
    )
    body = []
    for p in records:
        a, b, c = (data[p[k + "_id"]] for k in ["issue", "new", "old"])
        state = (
            "missing"
            if not p["min_change"]
            else "gain"
            if int(p["min_change"]) > 0
            else "unclear"
        )
        label = {
            "missing": "缺资料",
            "unclear": "方向未定",
            "gain": "至少 +" + fmt(p["min_change"] or 0),
        }[state]
        body.append(f"""<tr data-state="{state}" data-day="{p["when"]}">
        <td>{p["when"]}<small>{p["entry"]} 入场</small></td>
        <td>{value(a)}<small>{b["listed"]} 上市</small>{link(a, "上市公告书")}</td>
        {cell(b)}<td>{label}</td>{cell(c)}</tr>""")
    doc = """<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>月末新券持仓证据 · L-256</title>
<style>
*{box-sizing:border-box}body{max-width:1150px;margin:auto;padding:4vw 3vw;background:#f6f7f3;color:#1d353e;font:16px/1.65 system-ui;font-variant-numeric:tabular-nums}
h1{font-size:clamp(24px,4vw,40px);line-height:1.25;margin:.4em 0}p{max-width:55em;margin:1em 0}a,strong,[data-state=gain] td:nth-child(4){color:#046a59;font-weight:650}a{font-size:14px;text-underline-offset:3px}header{letter-spacing:.08em;color:#48616b;font-size:14px}
nav{display:flex;flex-wrap:wrap;gap:.6em;align-items:center;margin:1.6em 0 1em}
select,input{padding:.5em;font:inherit;border:1px solid #a8baba;border-radius:5px;background:white;color:inherit;max-width:100%}
table{width:100%;border-collapse:collapse;background:white}td,th{text-align:left;padding:14px 10px;border-bottom:1px solid #d7e0df;vertical-align:top}th{background:#193f47;color:white;font-weight:500}small{display:block;color:#51636a}tr[hidden]{display:none}
@media(max-width:900px){table,tbody,tr,td{display:block}thead{display:none}tr{border-top:4px solid #193f47}td{padding:9px 12px;text-align:right}td:before{content:attr(data-label);float:left;font-size:14px;color:#536961}td small{clear:both}input{width:100%}}
</style>
<header>L-256　/　博时 511380　/　2020.06 — 2026.06</header>
<h1>基金何时已持有新券？</h1>
<p>60 次机会中，7 只可确认从上市公告快照到期末增持，50 只方向未定，3 只资料不足。7 只的配对老券也全部上榜。定期报告晚于策略退出，无法据此选券或定位买入日。</p>
<p>数量单位为张。区间表示基金未上榜时可能持有的数量。清单折算采用月末份额与次月第二个交易日的申赎清单。点击券名或公告可联网查看原文。</p>
<nav><select aria-label="期末" id="day"><option value="">全部期末</option>@OPTIONS@</select>
<select aria-label="持仓变化" id="state"><option value="">全部变化</option><option value="gain">确认新增</option><option value="unclear">方向未定</option><option value="missing">缺资料</option></select>
<input id="q" aria-label="搜索" placeholder="输入券名或代码"><output aria-live="polite"></output></nav>
<table><thead><tr><th>报告期末</th><th>新券初始持仓</th><th>新券期末持仓</th><th>新券增持下界</th><th>老券期末持仓</th></tr></thead><tbody>@ROWS@</tbody></table>
<script>
const lines=[...document.querySelectorAll('tbody tr')],heads=[...document.querySelectorAll('th')];
for(const row of lines) [...row.cells].forEach((c,i)=>c.dataset.label=heads[i].textContent);
const [day,state,q]=document.querySelectorAll('select,input');
function filter(){
 let n=0;
 for(const row of lines){
 row.hidden=(day.value && row.dataset.day!==day.value)||(state.value && row.dataset.state!==state.value)||!row.textContent.includes(q.value.trim());
 if(!row.hidden)n++;
 }
 document.querySelector('output').textContent=n+' / '+lines.length+' 组';
}
document.addEventListener('input',filter);filter();
</script></html>"""
    (HERE / "viewer.html").write_text(
        doc.replace("@OPTIONS@", options).replace("@ROWS@", "".join(body))
    )


if __name__ == "__main__":
    main()
