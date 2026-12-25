"""L-170. Run with research-py/.venv/bin/python. No downloads or fitting."""
import hashlib
import json
from math import erfc, sqrt
from pathlib import Path

import numpy as np
import pandas as pd

HERE = Path(__file__).resolve().parent
RAW = HERE.parent / "sector-rotation-2026-11-26/inputs/raw"
SYMBOLS = "XLB XLE XLF XLI XLK XLP XLU XLV XLY".split()
FEE = .0005
HOLD = 5
START = "2001-01-01"


def quotes(data, symbol):
    chart = data["chart"]["result"][0]
    if chart["meta"]["symbol"] != symbol:
        raise ValueError("symbol mismatch")
    dates = (pd.to_datetime(chart["timestamp"], unit="s", utc=True)
             .tz_convert("America/New_York").tz_localize(None).normalize())
    if not dates.is_unique or not dates.is_monotonic_increasing or (dates.weekday > 4).any():
        raise ValueError("invalid calendar")
    indicators = chart["indicators"]
    q = pd.DataFrame(indicators["quote"][0], index=dates)
    q["adj"] = indicators["adjclose"][0]["adjclose"]
    q = q.loc[:"2026-11", ["open", "high", "low", "close", "adj", "volume"]].astype(float)
    if not np.isfinite(q).all().all() or (q.drop(columns="volume") <= 0).any().any():
        raise ValueError("missing or nonpositive price")
    if ((q[["open", "close"]].min(axis=1) < q.low) |
            (q[["open", "close"]].max(axis=1) > q.high)).any():
        raise ValueError("inconsistent OHLC")
    q["adj_open"] = q.open * (q.adj / q.close)
    return q


def load():
    manifest = json.loads((RAW / "MANIFEST.json").read_text())
    panels, audit = {}, {}
    for symbol in SYMBOLS:
        path = RAW / f"{symbol}_yahoo_chart.json"
        data = path.read_bytes()
        digest = hashlib.sha256(data).hexdigest()
        if digest != manifest["sha256"][path.name]:
            raise ValueError(f"snapshot mismatch {symbol}")
        q = quotes(json.loads(data), symbol)
        if panels and not q.index.equals(panels[SYMBOLS[0]].index):
            raise ValueError("calendar mismatch, do not compress trading days")
        # 252 preceding dispersions plus the close before their first return.
        start = q.index.searchsorted(START)
        if start < 253 or (q.volume.iloc[start - 253:] <= 0).any():
            raise ValueError("insufficient valid quotes for signals or warmup")
        panels[symbol] = q
        audit[symbol] = dict(sha256=digest, rows=len(q),
                             nonpositive_volume=q.index[q.volume <= 0].strftime("%F").tolist(),
                             flat=q.index[q.high == q.low].strftime("%F").tolist(),
                             max_abs_gap=float((q.adj_open / q.adj.shift() - 1).abs().max()),
                             max_abs_return=float(q.adj.pct_change(fill_method=None).abs().max()))
    close = pd.DataFrame({k: v.adj for k, v in panels.items()})
    opened = pd.DataFrame({k: v.adj_open for k, v in panels.items()})
    return close, opened, audit


def signals(close):
    r = close.pct_change(fill_method=None)
    sigma = r.std(axis=1, ddof=0, skipna=False)
    cutoff = sigma.shift(1).rolling(252, min_periods=252).quantile(.90, interpolation="linear")
    mean = r.mean(axis=1, skipna=False)
    return r, pd.DataFrame(dict(mean=mean, sigma=sigma, cutoff=cutoff,
                                trigger=sigma > cutoff, up=mean > 0,
                                year=close.index.year), index=close.index)


def pick(returns, side):
    # Input columns are in ticker order. Stable sorting breaks either tie in ascending order.
    scores = returns if side == "weak" else -returns
    return np.argsort(scores, axis=1, kind="stable")[:, :2]


def matched_control(frame):
    """Ex-post comparison only. Non-events are defined before filtering on sign."""
    raw = frame.gross.where(~frame.trigger)
    groups = raw.groupby([frame.year, frame.up])
    if groups.transform("count").eq(0).any():
        raise ValueError("empty control stratum")
    return groups.transform("mean")


def net(gross, fee):
    return (1 + gross) * (1 - fee) / (1 + fee) - 1


def window(s, returns, op, side, lag):
    first = s.index.searchsorted(START)
    days = np.arange(first, len(s) - lag - HOLD)
    f = s.iloc[days].copy()
    if f[["mean", "sigma", "cutoff"]].isna().any().any():
        raise ValueError("incomplete warmup")
    f["day"] = days
    f["entry"] = days + lag
    f["exit"] = days + lag + HOLD
    choices = pick(returns[days], side)
    f[["i", "j"]] = choices
    gross = op[days + lag + HOLD] / op[days + lag] - 1
    f["gross"] = np.take_along_axis(gross, choices, axis=1).mean(axis=1)
    f["A"] = gross.mean(axis=1)
    f["B"] = matched_control(f)
    f["net"] = net(f.gross, FEE)
    return f


def hac(diff, days):
    """Bartlett HAC(10) for the event mean, zero score on intervening trading days."""
    mu = float(np.mean(diff))
    z = np.zeros(days[-1] - days[0] + 1)
    z[days - days[0]] = diff - mu
    v = z @ z + 2 * sum((1 - k / 11) * (z[k:] @ z[:-k]) for k in range(1, 11))
    se = sqrt(v) / len(diff)
    t = mu / se
    return dict(mean=mu, se=se, t=t, p=.5 * erfc(t / sqrt(2)))


def holm(p):
    order = np.argsort(p)
    adjusted = np.empty(len(p))
    adjusted[order] = np.minimum(1, np.maximum.accumulate(
        np.asarray(p)[order] * np.arange(len(p), 0, -1)))
    return adjusted.tolist()


def account(events, op, close, lo, hi, fee):
    """Five independent sleeves. Mark holdings at each close and settle at exit open."""
    nav = np.zeros(hi - lo + 1)
    for slot in range(HOLD):
        sleeve = events[events.entry % HOLD == slot]
        a = sleeve.entry.to_numpy() - lo
        b = a + HOLD
        if (np.diff(a) < HOLD).any() or (a < 0).any() or (b >= len(nav)).any():
            raise ValueError("invalid sleeve schedule")
        # Apply realized proceeds on exit days, before a possible same-open purchase.
        factors = np.ones(len(nav))
        factors[b] = 1 + sleeve.net.to_numpy()
        wealth = .2 * np.cumprod(factors)
        assets = sleeve[["i", "j"]].to_numpy()
        basis = op[(lo + a)[:, None], assets]
        invested = wealth[a] / (1 + fee)
        for offset in range(HOLD):
            mark = close[(lo + a + offset)[:, None], assets]
            wealth[a + offset] = invested * (mark / basis).mean(axis=1)
        nav += wealth
    return np.r_[1., nav]


def metrics(events, panel, lo, hi, fee):
    dates, op, close = panel
    hi = max(hi, int(events.exit.max()))
    nav = account(events, op, close, lo, hi, fee)
    years = (dates[hi] - dates[lo]).days / 365.2425
    out = dict(n=len(events), net=float(events.net.mean()), win=float((events.net > 0).mean()),
               start=dates[lo].strftime("%F"), end=dates[hi].strftime("%F"),
               terminal=float(nav[-1]), cagr=float(nav[-1] ** (1 / years) - 1),
               mdd=float((nav / np.maximum.accumulate(nav) - 1).min()))
    for ref in ("A", "B"):
        out[ref] = dict(gross=float(events[ref].mean()),
                        **hac((events.net - events[ref]).to_numpy(), events.day.to_numpy()))
    return out


def evaluate(base, late, group, panel):
    dates = panel[0]
    lo, hi = dates.searchsorted(START), len(dates) - 1
    split = dates.searchsorted("2013-01-01")

    def select(frame):
        e = frame[frame.trigger]
        return e if group == "all" else e[e.up == (group == "up")]

    e = select(base)
    cases = dict(base=metrics(e, panel, lo, hi, FEE),
                 pre2013=metrics(e[e.year < 2013], panel, lo, split - 1, FEE),
                 since2013=metrics(e[e.year >= 2013], panel, split, hi, FEE),
                 double_fee=metrics(e.assign(net=net(e.gross, 2 * FEE)), panel, lo, hi, 2 * FEE),
                 delayed=metrics(select(late), panel, lo, hi, FEE))
    for ref in ("A", "B"):
        annual = (e.net - e[ref]).groupby(e.year).mean()
        best = int(annual.idxmax())
        cases["omit_" + ref] = dict(omit_year=best, removed_mean=float(annual.max()),
                                     **metrics(e[e.year != best], panel, lo, hi, FEE))
    return dict(cases=cases, p=max(cases["base"][r]["p"] for r in ("A", "B")))


def gates(row):
    cases = row["cases"]
    base = cases["base"]
    passed = dict(n=base["n"] >= 100, positive_net=base["net"] > 0, holm=row["holm"] <= .05)
    for ref in ("A", "B"):
        passed["t_" + ref] = base[ref]["t"] >= 3
        for case in ("pre2013", "since2013", "double_fee", "delayed", "omit_" + ref):
            passed[case + "_" + ref] = cases[case][ref]["mean"] > 0
    return passed


def run():
    close, opened, audit = load()
    returns, s = signals(close)
    dates = close.index
    panel = dates, opened.to_numpy(), close.to_numpy()
    sample = s.loc[START:]
    summary = dict(plan_sha256=hashlib.sha256((HERE / "PLAN.md").read_bytes()).hexdigest(),
                   inputs=audit, first_raw=str(dates[0].date()), last_raw=str(dates[-1].date()),
                   warmup_closes=int(dates.searchsorted(START)),
                   sample_days=len(sample), raw_triggers=int(sample.trigger.sum()),
                   windows={}, candidates={})
    details = {}
    rows = summary["candidates"]
    for side in ("weak", "strong"):
        base, late = (window(s, returns.to_numpy(), panel[1], side, lag) for lag in (1, 2))
        for name, frame in (("base", base), ("delayed", late)):
            summary["windows"].setdefault(name, dict(
                first=str(frame.index[0].date()), last=str(frame.index[-1].date()),
                n=len(frame), triggers=int(frame.trigger.sum())))
            strata = frame[~frame.trigger].groupby(["year", "up"]).gross.agg(["size", "mean"])
            key = side + "_" + name
            summary["windows"][name][side] = [
                [int(year), bool(up), int(n), float(mean)]
                for (year, up), (n, mean) in zip(strata.index, strata.values)]
            # Include non-events to make the B controls independently reproducible.
            controls = frame.loc[~frame.trigger, ["up", "gross"]].copy()
            controls.insert(0, "date", controls.index.strftime("%F"))
            details[key + "_controls"] = dict(columns=controls.columns.tolist(),
                                              rows=list(controls.itertuples(index=False, name=None)))
            detail = frame[frame.trigger].copy()
            for col in ("i", "j"):
                detail[col] = np.asarray(SYMBOLS)[detail[col]]
            for col in ("entry", "exit"):
                detail[col] = dates[detail[col]].strftime("%F")
            detail["date"] = detail.index.strftime("%F")
            detail["double_fee_net"] = net(frame.gross, 2 * FEE)
            details[key] = dict(columns=detail.columns.tolist(), rows=list(detail.itertuples(
                index=False, name=None)))
        for group in ("all", "up", "nonpositive"):
            rows[group + "_" + side] = evaluate(base, late, group, panel)
    for row, p in zip(rows.values(), holm([r["p"] for r in rows.values()])):
        row["holm"] = p
        row["gates"] = gates(row)
        row["observe"] = all(row["gates"].values())
    return summary, details


if __name__ == "__main__":
    result, daily = run()
    (HERE / "results.json").write_text(json.dumps(result, indent=2, allow_nan=False) + "\n")
    with (HERE / "windows.json").open("w") as output:
        output.write("{\n")
        for i, (key, table) in enumerate(daily.items()):
            if i:
                output.write(",\n")
            output.write(json.dumps(key) + ':{"columns":' + json.dumps(table["columns"]) + ',"rows":[\n')
            output.write(",\n".join(json.dumps(row, allow_nan=False, separators=(",", ":"))
                                    for row in table["rows"]))
            output.write("]}")
        output.write("\n}\n")
    for name, row in result["candidates"].items():
        print(name, row["cases"]["base"]["n"], row["holm"], row["observe"])
