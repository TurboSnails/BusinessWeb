"""Descriptive implementation audit of L-161. No tuning. Prices in adjusted units after entry."""
import json
from collections import Counter
import numpy as np
import pandas as pd
from audit import gap
from scan import CUT, H, HERE, Market, store


def fee(value, rate):
    return value * (rate - .00025) + max(5., value * .00025)


def lots(budget, ceiling, board):
    # Round down using a limit known before the opening auction, including a 1% fee reserve.
    qty = int(budget / 1.01 / ceiling / 100) * 100
    return 0 if board.startswith(("688", "689")) and qty < 200 else qty


def simulate(m, z, ref, op, delay=0, slip=1):
    """Same list, fixed cash budget per order. Delay is a stress test, never a second signal."""
    start = m.days.searchsorted("2010-01-04")
    orders = {}
    for t, x in z.groupby("t"):
        j = x.j.to_numpy()
        rank = np.lexsort((j, -m.adv[t,j]))
        orders[t+1+delay] = j[rank[:5]]
    cash = nav = 1_000_000.
    portfolio, series, pnl = {}, [], []
    cnt = Counter()
    for i in range(start, m.last+1):
        picks = orders.get(i, [])
        budget = min(.02*nav, cash/max(len(picks), 1))
        for j in picks:
            cnt["orders"] += 1
            if j in portfolio or not m.buy[i,j]:
                cnt["unfilled"] += 1
                continue
            code = str(m.codes[j])
            ceiling = np.floor(ref[i,j]*1.05*100)/100
            if op[i,j] > ceiling:
                cnt["above_limit"] += 1
                continue
            qty = lots(budget, ceiling, code)
            if not qty:
                cnt["too_small"] += 1
                continue
            value = qty*op[i,j]
            cost = value*(1+slip*m.slip[i,j]) + fee(value,m.rb[i])
            assert cost <= budget and cost <= cash
            cash -= cost
            portfolio[j] = (i+H, value/m.o[i,j], cost)
            cnt["buys"] += 1
        for j, (due, units, cost) in list(portfolio.items()):
            if i < due or m.next_sell[i,j] != i:
                continue
            if i > due:
                cnt["delayed_sells"] += 1
            proceeds = units*m.o[i,j]
            received = proceeds*(1-slip*m.slip[i,j])-fee(proceeds,m.rs[i])
            cash += received
            pnl.append(received-cost)
            del portfolio[j]
        exposure = sum(units*m.close_ff[i,j] for j, (_,units,_) in portfolio.items())
        nav = cash + exposure
        assert nav > 0 and cash >= 0
        series.append((nav, exposure/nav))
    frame = pd.DataFrame(series, index=m.days[start:m.last+1], columns=["nav","exposure"])
    if not portfolio:
        assert abs(cash-1e6-sum(pnl)) < .01
    years = (frame.index[-1]-frame.index[0]).days/365.25
    annual = frame.nav.groupby(frame.index.year).last()
    return dict(counts=dict(cnt), end_positions=len(portfolio), nav=nav, cagr=(nav/1e6)**(1/years)-1,
                maxdd=(frame.nav/frame.nav.cummax()-1).min(), mean_exposure=frame.exposure.mean(),
                peak_exposure=frame.exposure.max(), win=float((np.array(pnl)>0).mean()),
                top10_profit=sum(sorted(pnl)[-10:]), net_profit=nav-1e6,
                by_year=(annual/annual.shift(1, fill_value=1e6)-1).to_dict())


def run():
    m = Market()
    z = gap(m)
    z = z[z.strict & (z.seen <= z.t+1)]
    raw = pd.read_parquet(store.market_dir("cn")/"prices.parquet", columns=["date","code","ref_close","open"],
                          filters=[("date", ">=", m.days[0]),("date","<",CUT)])
    ref, op = [raw.pivot(index="date", columns="code", values=k).reindex(
        index=m.days, columns=m.codes).to_numpy(float) for k in ("ref_close", "open")]
    out = dict(n=len(z), first=str(z.announce_date.min().date()), last=str(z.announce_date.max().date()))
    for delay, slip in [(0,1),(1,1),(0,2),(1,2)]:
        out[f"delay{delay}_slip{slip}"] = simulate(m,z,ref,op,delay,slip)
    (HERE/"account.json").write_text(json.dumps(out, indent=2, allow_nan=False, default=float)+"\n")


if __name__ == "__main__":
    run()
