"""对比主实现 results.json 与第二实现 replication.json → replication-compare.json。
results.json 的百分数四舍五入到 4 位小数、比例到 6 位，所以「一致」的容差是舍入误差（5e-5 个百分点 / 5e-7）。"""
import json
import os

HERE = os.path.dirname(os.path.abspath(__file__))
R = json.load(open(os.path.join(HERE, "results.json")))["etfs"]
P = json.load(open(os.path.join(HERE, "replication.json")))["etfs"]
MAP = {
    "price_ann": lambda w: w["price_ann"], "price_mdd": lambda w: w["price_mdd"], "nav_ann": lambda w: w["nav_ann"],
    "nav_mdd": lambda w: w["nav_mdd"],
    "vs_h20915_price_diff": lambda w: w["vs_h20915_price"]["diff_pp"], "vs_h20915_price_te": lambda w: w["vs_h20915_price"]["te_weekly"],
    "vs_h20914mid_price_diff": lambda w: w["vs_h20914mid_price"]["diff_pp"],
    "own_td": lambda w: (w.get("own_index") or {}).get("td_pp"), "own_te": lambda w: (w.get("own_index") or {}).get("te_weekly"),
    "own_mid_td": lambda w: (w.get("own_index_mid") or {}).get("td_pp"), "own_mid_te": lambda w: (w.get("own_index_mid") or {}).get("te_weekly"),
    "index_excess": lambda w: w["index_excess"]["excess_pp"],
    "excess_vs_159920": lambda w: (w.get("vs_159920") or {}).get("price", {}).get("excess_pp"),
    "retention": lambda w: (w.get("vs_159920") or {}).get("price", {}).get("retention"),
    "premium_mean": lambda w: w["premium"]["mean"],
}
rows, worst = [], {"abs_diff": 0}
for c, ws in P.items():
    for w, rep in ws.items():
        for k, f in MAP.items():
            a, b = f(R[c][w]), rep.get(k)
            if a is None and b is None:
                continue
            d = abs(a - b) if a is not None and b is not None else None
            tol = 5e-7 if k == "retention" else 5e-5
            rows.append({"code": c, "window": w, "metric": k, "main": a, "second": b, "abs_diff": d, "within_rounding": d is not None and d <= tol + 1e-12})
            if d is not None and d > worst["abs_diff"]:
                worst = rows[-1]
out = {"checked": len(rows), "mismatch_beyond_rounding": [r for r in rows if not r["within_rounding"]], "max_abs_diff": worst, "rows": rows}
json.dump(out, open(os.path.join(HERE, "replication-compare.json"), "w"), ensure_ascii=False, indent=1)
print("checked", len(rows), "beyond rounding", len(out["mismatch_beyond_rounding"]), "max", worst)
for r in out["mismatch_beyond_rounding"][:20]:
    print(r)
