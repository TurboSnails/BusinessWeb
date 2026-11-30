"""L-093 页面数据导出：results.json + replication.json → src/features/strategy-lab/data/cbond-double-low.json。

第二实现与主实现的确定性数字不一致（相对差 ≥ 1e-6 或绝对差 ≥ 1e-6 个百分点）时拒绝导出。
用法（worktree 根目录）：.../research-py/.venv/bin/python -I docs/research/cbond-double-low-2026-11-30/export_ui.py <预注册哈希>
"""
import json
import pathlib
import sys

HERE = pathlib.Path(__file__).resolve().parent
ROOT = HERE.parents[2]
R = json.loads((HERE / "results.json").read_text())
P = json.loads((HERE / "replication.json").read_text())
PREREG = sys.argv[1] if len(sys.argv) > 1 else "待填"

# ---------- 两套实现核对 ----------
checks = []


def chk(name, a, b):
    checks.append((name, a, b, abs(a - b)))


for k in ("C1", "C2"):
    m, g = R["main"][k], {r["id"]: r for r in R["gates"][k]["rows"]}
    p = P[k]
    for f in ("cagr", "mdd", "sharpe"):
        chk(f"{k}.{f}", m[f], p[f])
    chk(f"{k}.O1", g["O1"]["value"], p["gates"]["O1"])
    chk(f"{k}.O2", g["O2"]["value"], p["gates"]["O2"])
    chk(f"{k}.O3", g["O3"]["value"], p["gates"]["O3"])
    for h in ("half1", "half2"):
        for q in range(2):
            chk(f"{k}.R1.{h}.{q}", g["R1"][h][q], p["gates"]["R1_" + h][q])
    chk(f"{k}.R2.o1", g["R2"]["o1"], p["gates"]["R2"][0])
    chk(f"{k}.R2.o2", g["R2"]["o2"], p["gates"]["R2"][1])
    chk(f"{k}.R4.year", g["R4"]["year"], p["gates"]["R4"][0])
    chk(f"{k}.R4.diff", g["R4"]["diff"], p["gates"]["R4"][1])
    chk(f"{k}.R5.o1", g["R5"]["o1"], p["gates"]["R5"][0])
    chk(f"{k}.R5.o2", g["R5"]["o2"], p["gates"]["R5"][1])
    for lab in ("from2020", "from2023"):
        for q in range(2):
            chk(f"{k}.R6.{lab}.{q}", g["R6"][lab][q], p["gates"][lab][q])
for f in ("cagr", "mdd", "sharpe"):
    chk(f"H.{f}", R["main"]["H"][f], P["H"][f])
    chk(f"H300.{f}", R["main"]["H300"][f], P["H300"][f])
maxdiff = max(c[3] for c in checks)
bad = [c for c in checks if c[3] >= 1e-6]
# 安慰剂：只要求同侧判定（第二实现 200 次独立抽样）
plc_same = all((R["gates"][k]["rows"][5]["p"] <= 0.10) == (P[k]["gates"]["R3_p200"] <= 0.10) for k in ("C1", "C2"))
if bad:
    for c in bad:
        print("MISMATCH", c)
    raise SystemExit("第二实现不一致，拒绝导出")
print("replication ok", len(checks), "items, max diff", maxdiff, "placebo same side:", plc_same)

r2 = lambda v: round(float(v), 2)  # noqa: E731
LABEL = {
    "O1": "O1 年化比中证转债高 ≥ 2 个百分点",
    "O2": "O2 最大回撤不比中证转债深超过 3 个百分点",
    "O3": "O3 夏普不低于中证转债",
    "R1": "R1 前后两半都多赚、回撤不深超过 6 个百分点",
    "R2": "R2 名单晚一个月仍满足 O1、O2",
    "R3": "R3 胜过同一池子随机挑 20 只（Holm 校正后 p ≤ 0.10）",
    "R4": "R4 去掉多赚最多的一年仍多赚",
    "R5": "R5 成本翻倍（单边 0.30%）仍满足 O1、O2",
    "R6": "R6 近期有效（2018 年起；另报 2020、2023 年起）",
}


def gate_text(k, r):
    i = r["id"]
    if i == "O1":
        return f"年化差 {r['value']:+.2f} 个百分点"
    if i == "O2":
        return f"回撤差 {r['value']:+.2f} 个百分点（正数 = 更浅）"
    if i == "O3":
        return f"夏普 {R['main'][k]['sharpe']:.2f} 对 {R['main']['H']['sharpe']:.2f}"
    if i == "R1":
        return (f"前半年化差 {r['half1'][0]:+.2f}、回撤差 {r['half1'][1]:+.2f}；"
                f"后半 {r['half2'][0]:+.2f}、{r['half2'][1]:+.2f}")
    if i in ("R2", "R5"):
        return f"年化差 {r['o1']:+.2f}、回撤差 {r['o2']:+.2f}"
    if i == "R3":
        return f"随机组合年化中位 {r['median']:.2f}%，p {r['p']:.3f}，校正后 {r['holm']:.3f}"
    if i == "R4":
        return f"去掉 {r['year']} 年后年化差 {r['diff']:+.2f}"
    if i == "R6":
        return (f"2018 年起 {r['o1']:+.2f} / {r['o2']:+.2f}；2020 年起 {r['from2020'][0]:+.2f} / {r['from2020'][1]:+.2f}；"
                f"2023 年起 {r['from2023'][0]:+.2f} / {r['from2023'][1]:+.2f}（年化差 / 回撤差）")
    return ""


def stat(s, keys=("cagr", "mdd", "sharpe", "vol", "firstHalf", "secondHalf", "from2020", "from2023", "from2020Mdd", "from2023Mdd")):
    o = {k: r2(s[k]) for k in keys if k in s}
    for k in ("ddPeak", "ddTrough"):
        o[k] = s[k]
    for k in ("turnover", "avgHold", "avgDL", "avgPrice", "avgPremium"):
        if k in s:
            o[k] = r2(s[k])
    return o


out = {
    "study": "L-093",
    "date": "2026-11-30",
    "prereg": PREREG,
    "window": {"start": R["window"]["start"], "end": R["window"]["end"], "rebalances": R["window"]["rebalances"]},
    "main": {k: stat(R["main"][k]) for k in ("C1", "C2", "EW", "H", "H300")},
    "gates": {k: {"verdict": R["gates"][k]["verdict"], "failed": R["gates"][k]["failed"],
                  "rows": [{"id": r["id"], "label": LABEL[r["id"]], "pass": bool(r["pass"]), "text": gate_text(k, r).replace("-", "−")}
                           for r in R["gates"][k]["rows"]]} for k in ("C1", "C2")},
    "segments": [{"label": s["label"], "start": s["start"], "end": s["end"],
                  **{k: r2(s[k]) for k in ("C1", "C2", "EW", "H", "H300")}} for s in R["segments"]],
    "years": [{"year": int(y), **{k: r2(R["years"][k][y]) for k in ("C1", "C2", "EW", "H", "H300")}} for y in R["years"]["C1"]],
    "report": {
        "noCoupon": {k: {"cagr": r2(v["cagr"]), "mdd": r2(v["mdd"])} for k, v in R["report"]["noCoupon"].items()},
        "sameDay": {k: {"cagr": r2(v["cagr"]), "mdd": r2(v["mdd"])} for k, v in R["report"]["sameDay"].items()},
        "creditHits": {k: {"months": v["months"], "bonds": v["bonds"], "logContrib": r2(100 * v["logContrib"])} for k, v in R["report"]["creditHits"].items()},
        "placeboNoCost": {k: {"cand": r2(v["cand"]), "p": round(v["p"], 3), "median": r2(v["median"])} for k, v in R["report"]["placeboNoCost"].items()},
        "placebo": {k: {"p": round(R["gates"][k]["rows"][5]["p"], 3), "holm": round(R["gates"][k]["rows"][5]["holm"], 3),
                        "median": r2(R["gates"][k]["rows"][5]["median"]), "p90": r2(R["gates"][k]["rows"][5]["p90"])} for k in ("C1", "C2")},
        "lag": {k: {"cagr": r2(R["gates"][k]["rows"][4]["cagr"]), "mdd": r2(R["gates"][k]["rows"][4]["mdd"])} for k in ("C1", "C2")},
        "selfCapW": {k: {"cagr": r2(v["cagr"]), "corr": round(v["dailyCorr"], 3)} for k, v in R["report"]["selfCapW"].items()},
        "eligibleN": R["report"]["eligibleN"],
        "to2025": {k: {"mdd": r2(v["mdd"]), "cagr": r2(v["cagr"])} for k, v in R["report"]["to2025"].items()},
        "r1": {k: {"half1": [r2(x) for x in R["gates"][k]["rows"][3]["half1"]], "half2": [r2(x) for x in R["gates"][k]["rows"][3]["half2"]]}
               for k in ("C1", "C2")},
    },
    "explore": [{"key": e["key"], "label": e["label"], "cagr": r2(e["cagr"]), "mdd": r2(e["mdd"]), "sharpe": r2(e["sharpe"]),
                 "from2022": r2(e["from2022"])} for e in R["explore"]],
    "replication": {"items": len(checks), "maxDiff": float(f"{maxdiff:.1e}"), "placeboSameSide": plc_same},
}
dst = ROOT / "src" / "features" / "strategy-lab" / "data" / "cbond-double-low.json"
dst.write_text(json.dumps(out, ensure_ascii=False, indent=1) + "\n")
print("written", dst)
