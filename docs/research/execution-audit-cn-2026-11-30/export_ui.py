"""L-108 页面数据导出：results.json + replication.json → src/features/strategy-lab/data/execution-audit-cn.json。

第二实现有任何不一致时拒绝导出。
用法（worktree 根目录）：<主仓库>/research-py/.venv/bin/python -I docs/research/execution-audit-cn-2026-11-30/export_ui.py
"""
import json
import pathlib

HERE = pathlib.Path(__file__).resolve().parent
ROOT = HERE.parents[2]
R = json.loads((HERE / "results.json").read_text())
P = json.loads((HERE / "replication.json").read_text())
assert P["mismatches"] == 0 and P["maxDiff"] < 1e-6, "第二实现不一致，拒绝导出"

PREREG = "7c7f2d47"
r2 = lambda x: None if x is None else round(float(x), 2)

RULES = [
    ("A1", "A 股 ETF 择时 + 只认金叉", "L-003（76 只冻结名单，影子运行中）", "同一只 ETF 一直持有", True),
    ("A1b", "同一择时规则：沪深 300 指数回测 → 510300 实盘", "L-004 / L-056", "一直持有（指数 → 510300）", True),
    ("A2", "可转债双低轮动 C1", "L-093（前推中）", "中证转债指数", False),
    ("A3", "跌停潮半仓", "L-047 C1 / L-087（前推中）", "沪深 300 一直持有（指数 → 510300）", True),
    ("A4", "五月卖出（对照组）", "L-096 C1", "沪深 300 一直持有（指数 → 510300）", True),
]
WIN_LABEL = {"full": "全期", "y2015": "2015 年起", "y2020": "2020 年起", "y2023": "2023 年起"}
WIN_RANGE = {"A1b": "2012-07 至 2026-11", "A2": "2018-01 至 2026-11", "A3": "2012-07 至 2023-10", "A4": "2012-07 至 2026-11"}
MAIN_SOURCE = {
    "A1": "冲击成本（小 ETF 下单占当天成交额偏高），平均每边 15 bp，高于原假设 10 bp",
    "A1b": "基金费用与跟踪误差，和实际成交成本低于原假设相互抵消",
    "A2": "停牌卖不掉（2025-04 普利转债）；成交成本本身低于原假设",
    "A3": "基金费用与跟踪误差（持有对照同样少，相对优势不变）",
    "A4": "基金费用与跟踪误差（半年半仓，少付一半，相对优势反而略大）",
}
flipset = {(f["rule"], f["window"], f["scenario"]) for f in R["flips"]}

rules = []
for key, title, src, ctrl, defensive in RULES:
    rr = R["rules"][key]
    rows = []
    for w, st in rr["windows"].items():
        row = {"window": w, "label": WIN_LABEL[w], "scen": {}}
        for sc in ("S0", "S1", "S2"):
            v = st[sc]
            if key == "A1":
                row["n"] = v["n"]
                row["scen"][sc] = {"ann": r2(v["annMed"]), "mdd": r2(v["ddMed"]), "ctrlAnn": r2(v["holdAnnMed"]), "ctrlMdd": r2(v["holdDdMed"]),
                                   "dAnn": r2(v["excessMed"]), "dMdd": r2(v["dMddMed"]), "beat": v["beat"], "flip": (key, w, sc) in flipset}
            else:
                row["scen"][sc] = {"ann": r2(v["ann"]), "mdd": r2(v["mdd"]), "ctrlAnn": r2(v["ctrlAnn"]), "ctrlMdd": r2(v["ctrlMdd"]),
                                   "dAnn": r2(v["dAnn"]), "dMdd": r2(v["dMdd"]), "flip": (key, w, sc) in flipset}
        rows.append(row)
    mainw = "y2023" if key == "A1" else "full"
    sm = R["summary"][key][mainw]
    rules.append({
        "key": key, "title": title, "source": src, "control": ctrl, "defensive": defensive,
        "range": WIN_RANGE.get(key, "各 ETF 起点不同，到 2026-11"), "mainWindow": WIN_LABEL[mainw],
        "discount": r2(sm["discount"]), "label": sm["label"], "mainSource": MAIN_SOURCE[key],
        "flipS1": any(f["rule"] == key and f["scenario"] == "S1" for f in R["flips"]),
        "rows": rows,
    })

# 分解（主窗口）
def step(key, w, a, b, fld="ann"):
    st = R["rules"][key]["windows"][w]
    return r2(st[b][fld] - st[a][fld])


decomp = []
for key, w in (("A1", "y2023"), ("A1b", "full"), ("A2", "full"), ("A2", "y2023"), ("A3", "full"), ("A4", "full")):
    fld = "annMed" if key == "A1" else "ann"
    st = R["rules"][key]["windows"][w]
    d = {"key": key, "window": WIN_LABEL[w], "s0": r2(st["S0"][fld]), "s1": r2(st["S1"][fld])}
    if key in ("A1b", "A3", "A4"):
        d.update(d1=step(key, w, "S0", "D1"), d2=step(key, w, "D1", "D2"), d3=step(key, w, "D2", "D3"), d4=step(key, w, "D3", "S1"))
    else:
        d.update(d1=None, d2=None, d3=step(key, w, "S0", "D3", fld), d4=step(key, w, "D3", "S1", fld))
    decomp.append(d)

t = R["rules"]
trades = [
    {"key": "A1", "n": t["A1"]["trades"]["S1"]["n"], "costBp": r2(t["A1"]["trades"]["S1"]["avgCostBp"]), "costBpS2": r2(t["A1"]["trades"]["S2"]["avgCostBp"]),
     "deferred": t["A1"]["trades"]["S1"]["deferred"], "over10": t["A1"]["trades"]["S1"]["over10pct"]},
    {"key": "A2", "n": t["A2"]["trades"]["S1"]["trades"], "costBp": r2(t["A2"]["trades"]["S1"]["wAvgCostBp"]), "costBpS2": r2(t["A2"]["trades"]["S2"]["wAvgCostBp"]),
     "deferred": t["A2"]["trades"]["S1"]["deferred"], "over10": t["A2"]["trades"]["S1"]["over10pct"]},
] + [{"key": k, "n": t[k]["trades"]["S1"]["n"], "costBp": r2(t[k]["trades"]["S1"]["avgCostBp"]), "costBpS2": r2(t[k]["trades"]["S2"]["avgCostBp"]),
      "deferred": t[k]["trades"]["S1"]["deferred"], "over10": None} for k in ("A1b", "A3", "A4")]

out = {
    "study": "L-108", "date": "2026-11-30", "prereg": PREREG, "trials": 0,
    "params": {"commission": "万 2.5，最低 5 元", "stamp": "ETF 免征、转债无，记 0", "spread": "半个最小价位（0.001 元）",
               "impact": "σ₂₀ × √(下单额 ÷ 20 日均成交额)，上限 10%", "sizeS1": "ETF 每只 10 万元；510300 账户 100 万元；转债组合 100 万元", "sizeS2": "规模 ×10，价差用高低收估计"},
    "rules": rules, "decomp": decomp, "trades": trades,
    "flips": R["flips"],
    "premiumA1": {k: r2(v) if isinstance(v, float) else v for k, v in t["A1"]["premium"].items()},
    "a2Years": [{"year": int(y), "s0": r2(v["S0"]), "s1": r2(v["S1"]), "h": r2(v["H"])} for y, v in t["A2"]["yearsS1"].items()],
    "t1SameDay": t["A1"]["trades"]["T1sameDay"],
    "replication": {"checked": P["checked"], "mismatches": P["mismatches"], "maxDiff": P["maxDiff"]},
    "reproduction": {"a1": [round(R["reproduction"]["A1"][k]["excessMean"], 2) for k in ("2023-01-01", "2024-01-01", "2024-07-01")],
                     "a2": [r2(R["reproduction"]["A2"]["cagr"]), r2(R["reproduction"]["A2"]["mdd"])],
                     "a3": [r2(R["reproduction"]["A3"]["ann252"]), r2(R["reproduction"]["A3"]["mdd"])],
                     "a4": [r2(R["reproduction"]["A4"]["ann"]), r2(R["reproduction"]["A4"]["mdd"])]},
}
dst = ROOT / "src/features/strategy-lab/data/execution-audit-cn.json"
dst.write_text(json.dumps(out, ensure_ascii=False, indent=1) + "\n")
print("写入", dst, "规则", len(rules), "翻转", len(R["flips"]))
