"""L-136 冻结前数据核对：只查覆盖、缺口与对齐，不算任何组合或策略收益。→ data-check.json"""
import gzip, json, os
import pandas as pd

HERE = os.path.dirname(os.path.abspath(__file__))
d = json.loads(gzip.open(os.path.join(HERE, "inputs.json.gz")).read())


def s(key, col=1):
    x = pd.Series({pd.Timestamp(r[0]): r[col] for r in d[key] if r[col] not in (None, "", "-")}).sort_index().astype(float)
    return x


out = {}
for k in ["hsi", "h00300", "sp500tr", "dexchus", "dexhkus", "bond000012", "au9999", "ndx", "qqq_close", "cyb399606", "i000300", "i000922"]:
    x = s(k)
    me = x.groupby(x.index.to_period("M")).last()
    full = pd.period_range("2004-12", "2026-10", freq="M")
    miss = [str(p) for p in full if p not in me.index and p >= me.index[0]]
    # 最大日间隔（交易日缺口）
    gaps = x.index.to_series().diff().dt.days
    out[k] = {"first": str(x.index[0].date()), "last": str(x.index[-1].date()), "rows": len(x),
              "missing_month_ends_2004_12_to_2026_10": miss, "max_gap_days": int(gaps.max()),
              "max_gap_at": str(gaps.idxmax().date())}
# 盈富分红推导：后复权 − 不复权 的增量应全为正
p0, p2 = s("p2800_fqt0"), s("p2800_fqt2")
adj = (p2 - p0).round(6).diff()
adj = adj[adj.abs() > 1e-6]
out["p2800_div_events"] = {"n": int(len(adj)), "all_positive": bool((adj > 0).all()), "first": str(adj.index[0].date()), "last": str(adj.index[-1].date())}
cn = pd.Series({pd.Timestamp(r[0]).to_period("M"): r[1] for r in d["cn3m"]})
out["cn3m"] = {"first": str(cn.index[0]), "last": str(cn.index[-1]), "missing": [str(p) for p in pd.period_range("2004-12", cn.index[-1], freq="M") if p not in cn.index]}
json.dump(out, open(os.path.join(HERE, "data-check.json"), "w"), ensure_ascii=False, indent=1)
for k, v in out.items():
    print(k, v)
