"""Post-hoc diagnostics, no new candidate selection. Keep the original results immutable."""
import json
import numpy as np
import pandas as pd
from scan import HERE, CUT, Market, H, boot, store, signals, report_features


def gap(m):
    """Rebuild the earlier jump pattern, including L-161's historical financial input convention."""
    f = pd.read_parquet(store.market_dir("cn")/"fin_pit.parquet",
                        filters=[("item", "==", "net_income_parent"), ("avail_date", "<", CUT)])
    f = f[f.report_period.dt.is_quarter_end].sort_values(
        ["code", "report_period", "avail_date", "version"]).drop_duplicates(["code", "report_period"])
    clean = (~f.is_restated) & (f.doc_type == "periodic") & (f.announce_rule != "statutory_deadline")
    f["q"] = f.report_period.dt.year*4 + f.report_period.dt.quarter - 1
    def at(col, lag):
        return f.set_index(["code", "q"])[col].reindex(pd.MultiIndex.from_arrays([f.code, f.q-lag])).to_numpy()
    f["quarter"] = f.value - np.where(f.q%4 == 0, 0, at("value", 1))
    f["diff"] = f.quarter - at("quarter", 4)
    sd = f.groupby("code")["diff"].transform(lambda x: x.rolling(8, min_periods=6).std())
    z = f[clean & (f["diff"] / sd > 1) & f.announce_date.between("2010-01-04", "2023-08-15")].copy()
    z["t"], z["j"] = m.days.searchsorted(z.announce_date), m.codes.get_indexer(z.code)
    z = z[z.j >= 0].sort_values("q").drop_duplicates(["t", "j"], keep="last")
    limits = pd.read_parquet(store.market_dir("cn")/"prices.parquet", columns=["date", "code", "limit_up"],
                             filters=[("date", ">=", pd.Timestamp("2010-01-04")), ("date", "<", CUT),
                                      ("limit_up", "==", True)])
    lu = pd.MultiIndex.from_frame(limits[["date", "code"]])
    t, j = z.t.to_numpy(), z.j.to_numpy()
    up = pd.MultiIndex.from_arrays([m.days[t], z.code]).isin(lu)
    z = z[m.pool[t, j] & (m.o[t,j]/m.close_ff[t-1,j]-1 >= .02) & (m.c[t,j] >= m.o[t,j]) & ~up].copy()
    z["seen"] = m.days.searchsorted(z.avail_date)
    fresh = report_features(f)
    verified = fresh[fresh.score > 1].set_index(["code", "q"]).index
    z["strict"] = z.set_index(["code", "q"]).index.isin(verified)
    return z


def measure(x, cal):
    s = x.groupby("day").mean(numeric_only=True)
    out = dict(n=len(x), days=len(s))
    for col in s:
        u = s[col].dropna()
        if len(u):
            out[col] = boot(u, pd.Series(1., index=u.index), cal, H) | dict(
                pre=u[u.index.year < 2017].mean(), post=u[u.index.year >= 2017].mean(),
                no_top10=u.drop(u.nlargest(10).index).mean(), years_positive=int((u.groupby(u.index.year).mean()>0).sum()))
    return out


def timing(m, z):
    # Hold the original opportunity set fixed. Both baskets move together when execution is delayed.
    frames = []
    for t, e in z.groupby("t"):
        j = np.flatnonzero(m.pool[t])
        a = pd.DataFrame(index=j)
        for delay in [0, 1]:
            g, n, s, st = m.legs(t+delay, j, t+delay+1+H)
            a[f"net{delay}"] = n
            for name, lab in [("size", m.group), ("sector", m.ind)]:
                c = pd.Series(g).groupby(lab[t,j])
                count = c.transform("size").to_numpy()-1
                ctrl = (c.transform("sum").to_numpy()-g)/np.where(count >= 5, count, np.nan)
                a[f"{name}{delay}"] = n-ctrl
                a[f"{name}_stress{delay}"] = s-ctrl
        a = a.loc[e.j].copy()
        a["day"] = m.days[t]
        a["strict"] = e.strict.to_numpy()
        a["late_report"] = e.seen.to_numpy() > t
        frames.append(a)
    x = pd.concat(frames, ignore_index=True).dropna()
    x["change"] = x.net1-x.net0
    strict = x.pop("strict")
    late = x.pop("late_report")
    return dict(late_report=int(late.sum()), all=measure(x, m.days),
                strict=measure(x[strict], m.days), need_wait=measure(x[late], m.days))


def avoid(m, ev):
    rows = []
    for t, e in ev.groupby("t"):
        j = np.flatnonzero(m.pool[t])
        g, n, _, _ = m.legs(t, j, t+H+1)
        for rule, picks in e.groupby("rule"):
            hit = np.isin(j, picks.j)
            # What does excluding this set add to an already planned equally weighted purchase list?
            rows.append(dict(day=m.days[t], rule=rule, share=hit.mean(),
                             avoid_gross=g[~hit].mean()-g.mean(), avoid_net=n[~hit].mean()-n.mean(),
                             omitted=g[hit].mean(), remaining=g[~hit].mean()))
    return {k: measure(x, m.days) for k, x in pd.DataFrame(rows).groupby("rule")}


if __name__ == "__main__":
    m = Market()
    events = signals(m)
    # Check frozen counts before the timing and broad-pool exclusion diagnostics.
    results = json.loads((HERE/"results.json").read_text())["rules"]
    assert events.rule.value_counts().to_dict() == {k:v["signals"] for k,v in results.items()}
    z = gap(m)
    print(len(z), "gap signals", flush=True)
    out = dict(gap=timing(m, z), avoid=avoid(m, events[events.rule.isin(["V","D"])]))
    (HERE/"audit.json").write_text(json.dumps(out, indent=2, allow_nan=False)+"\n")
