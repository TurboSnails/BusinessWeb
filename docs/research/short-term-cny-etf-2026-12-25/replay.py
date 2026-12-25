"""L-163. Audit L-096 C2 using listed funds, without changing the six-session window."""
import gzip
import json
from pathlib import Path

import numpy as np
import pandas as pd

HERE = Path(__file__).resolve().parent
INPUT = HERE.parent/"etf-adjust-audit-2026-11-30"/"inputs-raw.json.gz"
DATES = HERE.parent/"calendar-cn-2026-11-30"/"inputs.json"
CODES = ["510300", "512100", "510500"]
# First ex-split session verified in unadjusted quotes. 512100 was suspended on Sep 2.
SPLITS = {"510500": ("2022-08-29", 1.1454), "512100": ("2022-09-05", .3656)}


def prices(raw, code):
    q = pd.DataFrame(raw["kline"][code+"_fqt0"], columns=["date","open","close","high","low"])
    q = q[q.date >= "2016-12-01"].set_index("date")
    assert q.index.is_unique and q.index.is_monotonic_increasing
    factor = pd.Series(1., q.index)
    if code in SPLITS:
        d, ratio = SPLITS[code]
        factor.loc[d] = ratio
    prev = q.close.shift()/factor
    for div in raw["fhsp"][code]["dividends"]:
        if div["ex"] >= q.index[0]:
            prev.loc[div["ex"]] -= div["per10"]/10
    relative = (q.close/prev).fillna(1.)
    assert relative.between(.89,1.11).all()
    close = relative.cumprod()
    return pd.DataFrame({"close":close, "open":close*q.open/q.close})


def windows(days, cny):
    starts = []
    for d in cny:
        if d < days[0] or d > days[-1]:
            continue
        a = days.searchsorted(d)  # first session after holiday
        assert days[a-1] < d < days[a] and a >= 4 and a+3 < len(days)
        starts.append(a-4)
    return np.asarray(starts)


def stats(edge):
    return dict(mean=edge.mean(), median=np.median(edge), wins=int((edge>0).sum()), worst=edge.min(),
                minus_best=np.sort(edge)[:-1].mean(), first5=edge[:5].mean(), last5=edge[5:].mean())


def audit(base, target, cny):
    days = base.index
    a = windows(days, cny)
    assert len(a) == 10
    def growth(p, col, shift, at=a):
        px = p[col].reindex(days).to_numpy()
        return px[at+6+shift]/px[at+shift]
    b = growth(base, "close", 0)
    g = growth(target, "close", 0)
    # Selling large, buying small, selling small, buying large. Same cost per side.
    def net_edge(col="close", shift=0, cost=.001, at=a):
        return growth(target,col,shift,at)*((1-cost)/(1+cost))**2 - growth(base,col,shift,at)
    net, stress, late, nxt = net_edge(), net_edge(cost=.002), net_edge(shift=1), net_edge("open", 1)
    assert np.isfinite([net, stress, late, nxt]).all()
    years = np.array([d[:4] for d in days])
    rng = np.random.default_rng(163)
    sims = np.zeros(50000)
    ranks = []
    for i, t in enumerate(a):
        # One independent random start per year, same horizon and same four fees.
        choices = np.flatnonzero(years[:-6] == years[t])
        choices = choices[(years[choices+6] == years[t]) & (abs(choices-t)>6)]
        mask = target.reindex(days).close.notna().rolling(7).sum().to_numpy()[choices+6] == 7
        alt = net_edge(at=choices[mask])
        sims += rng.choice(alt, size=len(sims))
        ranks.append(float((net[i] > alt).mean()))
    per_year = [dict(entry=days[t], exit=days[t+6], base=b[i]-1, target=g[i]-1, net=net[i],
                     double=stress[i], delay=late[i], next_open=nxt[i], rank=ranks[i]) for i,t in enumerate(a)]
    return dict(gross=stats(g-b), net=stats(net), double=stats(stress), delay=stats(late),
                next_open=stats(nxt), cash_net=stats(g*(1-.001)/(1+.001)-1),
                placebo_tail=(1+int((sims>=net.sum()).sum()))/(1+len(sims)), years=per_year)


if __name__ == "__main__":
    raw = json.loads(gzip.decompress(INPUT.read_bytes()))
    cny = json.loads(DATES.read_text())["cny"]["dates"]
    quotes = {c:prices(raw,c) for c in CODES}
    out = {c:audit(quotes["510300"], quotes[c], cny) for c in CODES[1:]}
    (HERE/"results.json").write_text(json.dumps(out, indent=2, allow_nan=False)+"\n")
