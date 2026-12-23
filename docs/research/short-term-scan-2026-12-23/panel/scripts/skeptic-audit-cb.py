"""独立复算 C 的毛收益：直接读新浪日线、L-093 快照、强赎公告，不调用 cb_signal / run_cb。行情止于 2023-10-31。"""
import gzip, json, math, re
from collections import Counter
import numpy as np, pandas as pd
R = "../docs/research/"; CUT = pd.Timestamp("2023-10-31")
sp = json.load(gzip.open(R + "cbond-double-low-2026-11-30/inputs.json.gz", "rt")); info = {r["SECURITY_CODE"]: r for r in sp["cb_list"]}
q = pd.read_parquet("factor-data/cn/cb/sina_daily.parquet"); q["date"] = pd.to_datetime(q.date); assert q.date.max() <= CUT
nt = json.load(open(R + "full-rebacktest-2026-12-22/alt/inputs/cb-redemption-notices.json"))["data"]
stk = pd.read_parquet("factor-data/cn/prices.parquet", columns=["date", "code", "close_adj"], filters=[("date", ">=", pd.Timestamp("2017-01-01")), ("date", "<=", CUT)])
days = pd.DatetimeIndex(np.sort(stk.date.unique())); S = stk.pivot(index="date", columns="code", values="close_adj")
dts = pd.to_datetime(sp["dates"]); B = {}
for c, g in q.groupby("code"):
    if c not in info or c not in sp["cb_daily_cols"]: continue
    v = sp["cb_daily_cols"][c]; ld = pd.Timestamp(info[c]["LISTING_DATE"][:10])
    d = g.drop_duplicates("date").set_index("date")[["open", "close", "volume"]].reindex(days); d[days < ld] = np.nan
    def dec(xs, k):
        s, o = 0, []
        for z in xs:
            if z is None: o.append(np.nan)
            else: s += z; o.append(s / k)
        return o
    ix = dts[np.cumsum(v["d"]).astype(int)]; f = pd.DataFrame({"sc": dec(v["c"], 1000), "pr": dec(v["r"], 100)}, index=ix).reindex(days); f[days < ld] = np.nan
    d["cv"], d["pr"] = f.sc / (1 + f.pr / 100), f.pr
    st = str(info[c]["CONVERT_STOCK_CODE"]); d["s"] = S[st] if st in S else np.nan
    n = len(re.findall(r"\d+(?:\.\d+)?\s*[%％]", info[c].get("INTEREST_RATE_EXPLAIN") or "")); vd = info[c].get("VALUE_DATE")
    mat = pd.Timestamp(vd[:10]) + pd.DateOffset(years=n) if vd and n >= 3 else pd.Timestamp("2099-01-01")
    call = pd.Timestamp(nt[c][0]) if c in nt and nt[c][0] else pd.Timestamp("2099-01-01")
    tr = d.volume.fillna(0) > 0
    d["rb"], d["rs"] = (d.close / d.close.shift(1) - 1).where(tr), d.cv / d.cv.shift(1) - 1
    m = d.rb.notna() & d.rs.notna(); a, b = d.rs.where(m), d.rb.where(m); w = dict(window=60, min_periods=40)
    beta = ((a * b).rolling(**w).mean() - a.rolling(**w).mean() * b.rolling(**w).mean()) / ((a * a).rolling(**w).mean() - a.rolling(**w).mean() ** 2)
    d["score"] = d.close / d.close.shift(5) - 1 - beta.shift(1) * (d.cv / d.cv.shift(5) - 1)
    d["ok"] = tr & (d.close.notna().cumsum() >= 60) & (d.close >= 90) & d.pr.notna() & np.isfinite(d.score) & (d.s / d.s.shift(5)).notna() & (days < call) & (days + pd.Timedelta(days=30) < mat)
    B[c] = d
sc = pd.DataFrame({c: d.score.where(d.ok) for c, d in B.items()}).sort_index(axis=1)
we = pd.Series(np.arange(len(days)), days).groupby(days.to_period("W")).last().to_numpy(); rows = []; stat = Counter()
L22 = pd.Timestamp("2022-08-01")
for t in we:
    if days[t] < pd.Timestamp("2018-01-01") or t < 61: continue
    x = sc.iloc[t].dropna(); n = len(x)
    if n < 10: continue
    for c in x.sort_values(kind="stable").index[:min(max(math.ceil(.1 * n), 10), 20)]:
        if t + 6 + 20 >= len(days): stat["末尾留不满"] += 1; continue
        d = B[c]; o, k, v = d.open.to_numpy(), d.close.to_numpy(), np.nan_to_num(d.volume.to_numpy()); pc = d.close.shift(1).to_numpy()
        can = lambda i, s: v[i] > 0 and np.isfinite(o[i]) and np.isfinite(k[i]) and not (days[i] >= L22 and (o[i] >= pc[i] * 1.2 - .005 if s > 0 else o[i] <= pc[i] * .8 + .005))
        if not can(t + 1, 1): rows.append((t, 0., 0.)); stat["买不进"] += 1; continue
        i = next((i for i in range(t + 6, t + 27) if can(i, -1)), None)
        z = o[i] if i else k[[u for u in range(t + 1, t + 27) if v[u] > 0][-1]]; stat["按时" if i == t + 6 else "顺延" if i else "无成交"] += 1
        rows.append((t, z / o[t + 1] - 1, z / o[t + 1] - 1.003))
r = pd.DataFrame(rows, columns=["t", "g", "n"]); d = r.groupby("t").mean()
print(f"C {len(r)} 笔 {len(d)} 天，最后信号 {days[r.t.max()].date()}；毛 {d.g.mean():.5f} 扣费 {d.n.mean():.5f}", dict(stat))
