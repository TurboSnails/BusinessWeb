"""独立复算 T1、B、财报三格：直接读 prices.parquet 与 fin_pit.parquet，不调用 run_stock / engine / events。行情只读到 2023-10-31。
用法：cd research-py && .venv/bin/python -B ../docs/research/short-term-scan-2026-12-23/panel/scripts/skeptic-audit-stock.py"""
import numpy as np, pandas as pd
from pathlib import Path
D = Path("factor-data/cn"); CUT = pd.Timestamp("2023-11-01")
cols = ["open", "high", "close", "close_adj", "open_adj", "ref_close", "amount", "volume", "mcap_float", "limit_up", "limit_up_oneword", "limit_down", "is_st", "is_suspended", "adj_factor"]
x = pd.read_parquet(D / "prices.parquet", columns=["date", "code"] + cols, filters=[("date", ">=", pd.Timestamp("2005-01-01")), ("date", "<", CUT)])
days, codes = pd.DatetimeIndex(np.sort(x.date.unique())), pd.Index(np.sort(x.code.astype(str).unique()))
ti, ji = days.get_indexer(x.date), codes.get_indexer(x.code.astype(str)); T, N = len(days), len(codes)
A = {}
for c in cols:
    b = c.startswith(("limit", "is_"))
    a = np.zeros((T, N), bool) if b else np.full((T, N), np.nan)
    a[ti, ji] = x[c].fillna(False).astype(bool) if b else x[c]
    A[c] = a
del x
o, c, ca, oa, ref = (A[k] for k in ("open", "close", "close_adj", "open_adj", "ref_close"))
C6 = codes.str
r20 = np.zeros((T, N), bool); r20[:, C6.startswith(("688", "689"))] = True
r20[np.ix_(days >= "2020-08-24", C6.startswith(("300", "301")))] = True
lim = np.where(r20, 20, np.where(A["is_st"], 5, 10)); lim[:, C6.startswith(("8", "4", "92"))] = 30
cents = np.round(ref * 100)
UP, DN = np.floor(cents * (100 + lim) / 100 + .5), np.floor(cents * (100 - lim) / 100 + .5)      # 分
O, K, H = (np.round(A[k] * 100) for k in ("open", "close", "high"))
live = np.isfinite(oa) & np.isfinite(ca)
buy, sell = live & (O < UP), live & (O > DN)
adv = pd.DataFrame(A["amount"]).rolling(20, min_periods=10).median().shift(1).to_numpy()
ok = (np.cumsum(np.isfinite(ca), 0) >= 120) & ~A["is_st"] & ~A["is_suspended"] & (np.nan_to_num(A["volume"]) > 0) & np.isfinite(ca) & (np.nan_to_num(adv) >= 3e6) & np.isfinite(A["mcap_float"])
for i in range(T):
    if ok[i].sum() > 50: ok[i] &= A["mcap_float"][i] >= np.quantile(A["mcap_float"][i, ok[i]], .3)
ff = pd.DataFrame(ca).ffill().to_numpy()
last = days.searchsorted(CUT - pd.Timedelta(days=31), side="right") - 1
lo, hi = days.searchsorted(pd.Timestamp("2010-01-04")), last - 32                                   # 信号行号范围（含）
seg = np.zeros((T, 1), bool); seg[lo:hi + 1] = True
nxs = np.full((T + 1, N), T); nxl = nxs.copy()
for i in range(T - 1, -1, -1):
    nxs[i], nxl[i] = np.where(sell[i], i, nxs[i + 1]), np.where(live[i], i, nxl[i + 1])
sellcost = np.array([.00026 + (.001 if d < pd.Timestamp("2023-08-28") else .0005) for d in days])
tier = lambda a: np.select([a >= 1e9, a >= 2e8, a >= 5e7], [.0005, .001, .002], .004)
def trade(t, j, h):
    b = buy[t + 1, j]; p = t + 1 + h; q = nxs[p, j]; st = q > p + 20; q = np.where(st, p + 20, q)
    g = np.where(st, ff[q, j], oa[q, j]) / oa[t + 1, j] - 1
    n = (1 + g) * np.where(st, 1, 1 - sellcost[q] - tier(np.nan_to_num(adv[q, j]))) / (1 + .00026 + tier(np.nan_to_num(adv[t + 1, j]))) - 1
    return np.where(b, g, 0.), np.where(b, n, 0.)
dm = lambda t, v: pd.Series(v).groupby(t).mean()
if __name__ == "__main__":
    print("信号区间", days[lo].date(), days[hi].date())
    LU = A["limit_up"]; luf = pd.DataFrame(np.where(live, LU, np.nan)).ffill().shift(1).to_numpy() == 1
    fb = LU & live & ~luf & ~A["limit_up_oneword"] & ok & seg
    L = np.vstack([(O[1:] <= np.floor(cents[1:] * 98 / 100)) & live[1:], np.zeros((1, N), bool)])
    t, j = np.where(fb & L)
    h = np.full(len(t), 5)
    for a in range(len(t)):
        for k in range(5):
            if not LU[t[a] + 1 + k, j[a]]: h[a] = k + 1; break
    g, n = trade(t, j, h)
    print(f"T1 {len(t)} 笔 {len(np.unique(t))} 天；毛 {dm(t, g).mean():.5f} 扣费 {dm(t, n).mean():.5f}；买入当天开到收 {(ca[t+1, j] / oa[t+1, j] - 1).mean():.5f}；平均持有 {h.mean():.4f}")
    # B
    c6 = np.asarray(codes); sh = C6.startswith("6"); sz = C6.startswith(("0", "3"))
    auc = sz[None] | (sh[None] & np.asarray(days >= "2018-08-20")[:, None])
    r1 = ca / np.vstack([np.full((1, N), np.nan), ff[:-1]]) - 1
    big = ok & seg & (adv >= 2e8) & auc & np.isfinite(r1)
    grp = {"收跌": big & (r1 <= -.01) & (K > DN), "收涨": big & (r1 >= .01) & ~LU, "全部": big}
    for nm, m in grp.items():
        t, j = np.where(m); k = nxl[t + 1, j]; z = k <= last; t, j, k = t[z], j[z], k[z]
        v = 1 - oa[k, j] / ca[t, j]; w1 = k == t + 1
        rv = 1 - o[k, j] / ref[k, j]                                             # 原始价对除权参考价，不用复权
        ex = np.abs(ref[k, j] / c[np.maximum(k - 1, 0), j] - 1) > 1e-6; ex &= w1     # 次日除权除息
        def q(v, u):
            y = pd.DataFrame({"t": t[u], "v": v[u]}).groupby("t").v.agg(["mean", "size"]); return y[(y["size"] >= 20) | (nm == "全部")]["mean"]
        al = np.ones(len(t), bool); s = q(v, al)
        print(f"B {nm} {len(t)} 笔 {len(s)} 天：复权 {s.mean()*100:.4f}；参考价口径（只留次日有成交）{q(rv, w1).mean()*100:.4f}，同样本复权 {q(v, w1).mean()*100:.4f}；"
              f"剔除次日除权 {q(v, w1 & ~ex).mean()*100:.4f}；次日除权占 {ex.mean():.2%}；若误用未复权价 {q(1 - o[k, j] / c[t, j], w1).mean()*100:.4f}；|v|>12% 笔数 {(np.abs(v) > .12).sum()}；去掉它们 {q(v, np.abs(v) <= .12).mean()*100:.4f}；逐日中位数的平均 {pd.Series(v).groupby(t).median().mean()*100:.4f}")
    # 财报
    f = pd.read_parquet(D / "fin_pit.parquet", filters=[("item", "==", "net_income_parent"), ("avail_date", "<", CUT)]).reset_index(drop=True)
    f = f[f.report_period.dt.is_quarter_end].sort_values(["code", "report_period", "avail_date", "version"])
    f = f.groupby(["code", "report_period"], as_index=False).first()
    f["qi"] = f.report_period.dt.year * 4 + f.report_period.dt.quarter - 1
    ev = []
    for code, y in f.groupby("code"):
        cum = dict(zip(y.qi, y.value)); av = dict(zip(y.qi, y.avail_date)); sg, used = {}, {}
        for q_ in y.qi:
            if q_ % 4 == 0: sg[q_] = cum[q_]
            elif q_ - 1 in cum: sg[q_] = cum[q_] - cum[q_ - 1]
        df = {q_: sg[q_] - sg[q_ - 4] for q_ in y.qi if q_ in sg and q_ - 4 in sg}
        qs = list(y.qi)
        for a, row in enumerate(y.itertuples()):
            w = [z for z in qs[max(a - 7, 0): a + 1]]; vals = [df[z] for z in w if z in df and np.isfinite(df[z])]
            if row.qi not in df or len(vals) < 6: continue
            sd = np.std(vals, ddof=1)
            if not (sd > 0 and df[row.qi] / sd > 1): continue
            need = {u for z in w if z in df for u in (z, z - 1 if z % 4 else z, z - 4, z - 5 if z % 4 else z - 4)}
            late = max((av[u] for u in need if u in av), default=row.avail_date)
            ev.append((code, row.report_period, row.announce_date, row.avail_date, df[row.qi] / sd, row.is_restated, str(row.doc_type), str(row.announce_rule), str(row.value_basis), str(row.source), late))
    ev = pd.DataFrame(ev, columns=["code", "rp", "ann", "avail", "sue", "restated", "doc", "rule", "basis", "source", "late"])
    ev["t"], ev["j"] = days.searchsorted(ev.ann), codes.get_indexer(ev.code)
    ev = ev[(ev.t < T) & (ev.j >= 0)]
    a, b = ev.t.to_numpy(), ev.j.to_numpy()
    pv = np.vstack([np.full((1, N), np.nan), ff[:-1]])
    ev["gap"], ev["body"], ev["lu"], ev["ok"] = oa[a, b] / pv[a, b] - 1, ca[a, b] / oa[a, b] - 1, LU[a, b], ok[a, b] & (a >= lo) & (a <= hi)
    ev["clean"] = ~ev.restated & (ev.doc == "periodic") & (ev.rule != "statutory_deadline")
    hit = ev.ok & (ev.gap >= .02) & (ev.body >= 0)
    print("财报：SUE>1 且在池", int(ev.ok.sum()), "；跳空收阳", int(hit.sum()), "；其中不干净", int((hit & ~ev.clean).sum()), "；干净里封涨停", int((hit & ev.clean & ev.lu).sum()), "；计算 SUE 用到公告后才有的数值", int((hit & ev.clean & ~ev.lu & (ev.late > ev.avail)).sum()))
    e = ev[hit & ev.clean & ~ev.lu].sort_values("ann").copy()
    print("同日同股两份报告", int(e.duplicated(["t", "j"]).sum())); e = e.drop_duplicates(["t", "j"])
    e["g"], e["n"] = trade(e.t.to_numpy(), e.j.to_numpy(), 10)
    e["day"] = days[e.t]
    print(f"财报 {len(e)} 笔 {e.t.nunique()} 天；毛 {dm(e.t.values, e.g.values).mean():.5f} 扣费 {dm(e.t.values, e.n.values).mean():.5f}")
    e.to_pickle("/tmp/aud/earn.pkl"); ev.to_pickle("/tmp/aud/ev.pkl")
    np.savez("/tmp/aud/px.npz", days=days.values, codes=np.asarray(codes, str), ok=ok, ff=ff, oa=oa, ca=ca, adv=adv, mcap=A["mcap_float"], lu=LU, buy=buy, nxs=nxs.astype(np.int32), r20=r20, live=live, lo=lo, hi=hi)
