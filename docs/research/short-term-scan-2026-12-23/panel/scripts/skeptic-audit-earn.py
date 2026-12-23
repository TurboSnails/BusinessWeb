"""独立复算财报格的两个对照与 t，并做诊断（聚类、集中度、退市股、cn_sue 重叠）。先跑 skeptic-audit-stock.py。诊断不是新格子，不登记。"""
import numpy as np, pandas as pd, sys
sys.path.insert(0, ".")
from factorlab.fundamentals_cn import surprise_fields
Z = np.load("/tmp/aud/px.npz"); days = pd.DatetimeIndex(Z["days"]); codes = pd.Index(Z["codes"]); ok, ff, oa, ca, adv, mcap, lu, buy, nxs, r20, live = (Z[k] for k in ("ok", "ff", "oa", "ca", "adv", "mcap", "lu", "buy", "nxs", "r20", "live"))
T, N = ok.shape; lo, hi = int(Z["lo"]), int(Z["hi"]); CUT = pd.Timestamp("2023-11-01")
e = pd.read_pickle("/tmp/aud/earn.pkl").reset_index(drop=True); ev = pd.read_pickle("/tmp/aud/ev.pkl")
a0 = pd.read_parquet("factor-data/cn/fin_pit.parquet", filters=[("item", "in", ["net_income_parent", "revenue"]), ("avail_date", "<", CUT)])
ni = a0[a0["item"] == "net_income_parent"]
ann = np.zeros((T, N), bool); i, j = days.searchsorted(ni.announce_date), codes.get_indexer(ni.code.astype(str)); k = (i < T) & (j >= 0); ann[i[k], j[k]] = True
quiet = ~ann; quiet[1:] &= ~ann[:-1]
band = np.where(r20, 20, 10); band[:, codes.str.startswith(("8", "4", "92"))] = 30
gross = lambda t, j, h=10: np.where(buy[t + 1, j], np.where(nxs[t + 1 + h, j] > t + 21 + h, ff[np.minimum(nxs[t + 1 + h, j], t + 21 + h), j], oa[np.minimum(nxs[t + 1 + h, j], T - 1), j]) / oa[t + 1, j] - 1, 0.)
basis = lambda z: np.concatenate([z, z ** 2, z * np.abs(z), np.tanh(1.5 * z)], 1)
def ctrl(cand, feats):
    out = np.full(len(e), np.nan)
    for t, g in e.groupby("t"):
        r = lambda n: ff[t] / ff[t - n] - 1
        F = {"size": np.log(mcap[t]), "r1": r(1), "r5": r(5), "r20": r(20), "tov": np.log(adv[t] / mcap[t]), "jump": oa[t] / ff[t - 1] - 1, "body": ca[t] / oa[t] - 1}
        X = np.column_stack([F[f] for f in feats]); good = np.isfinite(X).all(1)
        pool = ok[t] & good & cand[t]; pool[g.j] = False
        for b in np.unique(band[t, g.j]):
            s = g[band[t, g.j] == b]; c = np.where(pool & (band[t] == b))[0]
            if len(c) < 100: continue
            m, sd = X[c].mean(0), X[c].std(0); z = lambda v: np.clip((v - m) / sd, -6, 6)
            zc, ze = z(X[c]), z(X[s.j]); y = gross(np.full(len(c), t), c)
            beta = np.linalg.lstsq(np.c_[np.ones(len(c)), basis(zc)], y, rcond=None)[0][1:]
            for ix, q in zip(s.index, ze):
                n = np.argsort(((zc - q) ** 2).sum(1))[:20]
                out[ix] = y[n].mean() + (basis(q[None])[0] - basis(zc[n]).mean(0)) @ beta
    return out
def hac(d, L):
    d = d.sort_index(); mu = d.mean(); u = np.zeros(d.index[-1] - d.index[0] + 1); u[d.index - d.index[0]] = d - mu
    return mu, mu / np.sqrt(u @ u + 2 * sum((1 - q / (L + 1)) * (u[q:] @ u[:-q]) for q in range(1, L + 1))) * len(d)
def clus(v, day, lab):                                  # 天均值；影响按 lab 聚类
    d = pd.Series(v).groupby(day).mean(); l = pd.Series(lab).groupby(day).first(); u = (d - d.mean()).groupby(l).sum(); return d.mean(), d.mean() / np.sqrt((u ** 2).sum()) * len(d), len(u)
e["near"] = e.n - ctrl(~lu, ["size", "r1", "r5", "r20", "tov"]); e["quiet"] = e.n - ctrl(~lu & quiet, ["size", "r5", "r20", "tov", "jump", "body"])
qt = np.asarray(days[e.t].to_period("Q").astype(str))
cnt = e.groupby("t").size()
for k in ("near", "quiet"):
    d = e.groupby("t")[k].mean(); mu, t = hac(d, 30); _, tq, nq = clus(e[k].values, e.t.values, qt)
    top = d.drop(d.nlargest(10).index).mean(); busy = d.drop(cnt.nlargest(10).index).mean()
    s = d.groupby(np.asarray(days[d.index].to_period("Q").astype(str))).agg(["mean", "size"])
    p = e[k] - e[k].mean(); tp = e[k].mean() / np.sqrt((p.groupby(qt).sum() ** 2).sum()) * len(e)
    print(f"{k}: 天均 {mu:.5f} t(HAC30) {t:.3f}；按季度聚类 t {tq:.2f}（{nq} 季）；每季等权 {s['mean'].mean():.5f}，季度为正 {(s['mean'] > 0).mean():.0%}；按笔 {e[k].mean():.5f}（季聚类 t {tp:.2f}）；中位 {e[k].median():.5f}；跑赢占 {(e[k] > 0).mean():.1%}")
    print(f"   去掉最赚的 10 天 {top:.5f}（占全部优势 {1 - d.drop(d.nlargest(10).index).sum() / d.sum():.0%}）；去掉笔数最多的 10 天 {busy:.5f}；当天 1 笔的 {d[cnt == 1].mean():.5f}（{(cnt == 1).sum()} 天）、2–3 笔 {d[(cnt > 1) & (cnt < 4)].mean():.5f}、≥4 笔 {d[cnt >= 4].mean():.5f}（{(cnt >= 4).sum()} 天）")
    print("   逐年", {int(y): round(float(v) * 100, 1) for y, v in d.groupby(days[d.index].year).mean().items()})
print("笔数最多的 10 天占笔数", round(cnt.nlargest(10).sum() / len(e), 4))
o = e.sort_values(["j", "t"]); gp = o.groupby("j").t.diff(); print("同股 10 日内重复", int((gp <= 10).sum())); 
act = np.zeros(T); [act.__setitem__(slice(t + 1, t + 11), act[t + 1:t + 11] + 1) for t in e.t]; print("有持仓的日子同时持有中位 / 最多", np.median(act[act > 0]), act.max())
m = pd.Series(days[e.t].month).value_counts(normalize=True).sort_index(); print("月份占比", m.round(2).to_dict()); print("报告季", (e.rp.dt.quarter.value_counts(normalize=True).sort_index()).round(2).to_dict())
# 退市股
sec = pd.read_parquet("factor-data/cn/securities.parquet"); dc = [c for c in sec.columns if "delist" in c.lower()]; print("securities 列", list(sec.columns), dc)
dl = sec.loc[pd.to_datetime(sec[dc[0]], errors="coerce").notna() if dc else [], "code"].astype(str) if dc else []
isd = codes.isin(dl); w = np.zeros(T, bool); w[lo:hi + 1] = True
f1 = ni[ni.report_period.dt.is_quarter_end].sort_values(["avail_date", "version"]).drop_duplicates(["code", "report_period"]); cl = f1[~f1.is_restated & (f1.doc_type.astype(str) == "periodic") & (f1.announce_rule.astype(str) != "statutory_deadline") & (f1.announce_date >= "2010-01-04") & (f1.announce_date <= days[hi])]
for nm, q in (("退市", isd), ("其他", ~isd)):
    yrs = ok[w][:, q].sum() / 242; n = cl.code.astype(str).isin(codes[q]).sum(); print(f"{nm}股：池内 {yrs:.0f} 股年，干净首版 {n}（每股年 {n / yrs:.2f}），信号 {e.j.isin(np.where(q)[0]).sum()}（每千股年 {e.j.isin(np.where(q)[0]).sum() / yrs * 1000:.1f}）")
# cn_sue 重叠：信号日之后第一个月末、之前最近月末，SUE 是否在合格池前 20%
me = pd.Series(np.arange(T), index=days).groupby(days.to_period("M")).last().to_numpy(); me = me[(me >= lo - 25) & (me <= hi + 25)]
S = surprise_fields(a0, days[me], codes)["fin_ni_sue"].to_numpy(); R = pd.DataFrame(np.where(ok[me], S, np.nan)).rank(axis=1, pct=True).to_numpy()
nx, pr = np.searchsorted(me, e.t.values), np.searchsorted(me, e.t.values, side="left") - 1
a, b = R[nx, e.j], R[pr, e.j]
print(f"cn_sue 前 20%：下一个月末 {np.nanmean(a > .8):.1%}（可比 {np.isfinite(a).sum()}），前 40% {np.nanmean(a > .6):.1%}；上一个月末 {np.nanmean(b > .8):.1%}（可比 {np.isfinite(b).sum()}）；离下个月末的交易日中位 {np.median(me[nx] - e.t.values):.0f}；持有期内跨过月末的 {np.mean(me[nx] < e.t.values + 11):.0%}")
e.to_pickle("/tmp/aud/earn2.pkl")
