"""L-137 C1 数据质量修正重算（CLARIFY-3，第二实现）：不 import run.py / rerun_cp.py。
只执行 replicate.py 的 C1 部分（独立的纯 Python 实现，借 L-093 第二实现的数据与回测），然后把波动率函数换成
「正股收盘 × 100 ÷ 转股价值还原转股价、窗口内向前填充、变动 > 0.1% 算变化日」，重算 C1 与门槛所需数字，并与 rerun-cp.json 对照。

    research-py/.venv/bin/python -I docs/research/cn-select-frontier-2026-12-06/replicate_cp.py  → 同目录 replication-cp.json
"""
import gzip
import json
import math
import pathlib
import sys

HERE = pathlib.Path(__file__).resolve().parent
src = (HERE / "replicate.py").read_text()
src = src[: src.index("# ---------- C2 ----------")]
src = src.replace("sels = [c1_sel(t) for t, _ in R.PTS]", "sels = []  # 由 replicate_cp.py 重算").replace("nav_c1 = R.run(sels)", "nav_c1 = None")
src = src[: src.index("rep = {")]
ns = {"__file__": str(HERE / "replicate.py"), "__name__": "l137rep_c1"}
exec(compile(src, str(HERE / "replicate.py"), "exec"), ns)
R, cvd = ns["R"], ns["cvd"]

raw = json.loads(gzip.decompress((HERE.parent / "cbond-bs-dl-forward-2026-12-06/inputs-stock-closes.json.gz").read_bytes()))
stock = {}
for code, (di, ci) in raw["stocks"].items():
    d = x = 0
    m = {}
    for dd, cc in zip(di, ci):
        d += dd
        x += cc
        m[raw["dates"][d]] = x / 100
    stock[code] = m
days = ns["days"]


def sigma_cp(c, k):
    cv = cvd[c]
    sc = str(R.lst.get(c, {}).get("CONVERT_STOCK_CODE") or "")
    sm = stock.get(sc, {})
    lo = max(0, k - 120)
    cps, last = {}, None
    for t in range(lo, k + 1):
        s = sm.get(days[t])
        if cv[t] is not None and cv[t] > 0 and s is not None and s > 0:
            last = 100 * s / cv[t]
        cps[t] = last
    xs = []
    for t in range(lo + 1, k + 1):
        if cv[t] is None or cv[t - 1] is None or cv[t] <= 0 or cv[t - 1] <= 0 or cps[t] is None or cps[t - 1] is None:
            continue
        if abs(cps[t] / cps[t - 1] - 1) > 0.001:
            continue
        xs.append(math.log(cv[t] / cv[t - 1]))
    if len(xs) < 60:
        return None
    mu = sum(xs) / len(xs)
    return math.sqrt(sum((x - mu) ** 2 for x in xs) / (len(xs) - 1)) * math.sqrt(252)


ns["sigma"] = sigma_cp  # theory() 按名字在模块命名空间里找 sigma
sels = [ns["c1_sel"](t) for t, _ in R.PTS]
nav_c1 = R.run(sels)
nav_h = R.bench(R.h832)
rep = {"C1": R.metrics(nav_c1), "H": R.metrics(nav_h), "C1_from2020": R.metrics(nav_c1, "2020-01-02"),
       "C1_firstHalf": R.metrics(nav_c1, None, R.HALF), "C1_secondHalf": R.metrics(nav_c1, R.HALF)}
lag = [sels[0]] + [[c for c in sels[p - 1] if R.bonds[c]["alive"] or R.bonds[c]["kl"] - R.PTS[p][1] >= 10] for p in range(1, len(sels))]
rep["C1_lag"] = R.metrics(R.run(lag))
rep["C1_cost2"] = R.metrics(R.run(sels, kappa=0.003))

res = json.loads((HERE / "rerun-cp.json").read_text())
st, g = res["stats"], res["C1"]["gates"]
pairs = [
    ("C1.cagr", rep["C1"]["cagr"], st["C1"]["cagr"]), ("C1.mdd", rep["C1"]["mdd"], st["C1"]["mdd"]),
    ("C1.sharpe", rep["C1"]["sharpe"], st["C1"]["sharpe"]), ("H.cagr", rep["H"]["cagr"], st["H"]["cagr"]),
    ("C1.from2020", rep["C1_from2020"]["cagr"], st["C1"]["from2020"]), ("C1.firstHalf", rep["C1_firstHalf"]["cagr"], st["C1"]["firstHalf"]),
    ("C1.secondHalf", rep["C1_secondHalf"]["cagr"], st["C1"]["secondHalf"]),
    ("C1.R2.cagrDiff", rep["C1_lag"]["cagr"] - rep["H"]["cagr"], g["R2"]["cagrDiff"]),
    ("C1.R5.cagrDiff", rep["C1_cost2"]["cagr"] - rep["H"]["cagr"], g["R5"]["cagrDiff"]),
]
rows = [{"name": n, "replicate": a, "main": b, "absDiff": abs(a - b)} for n, a, b in pairs]
mx = max(r["absDiff"] for r in rows)
out = {"rows": rows, "maxAbsDiff": mx, "agree": mx < 1e-4}
(HERE / "replication-cp.json").write_text(json.dumps(out, ensure_ascii=False, indent=1))
for r in rows:
    print(f"{r['name']:16s} {r['replicate']:10.5f} {r['main']:10.5f} {r['absDiff']:.2e}")
print("maxAbsDiff", mx)
sys.exit(0 if out["agree"] else 1)
