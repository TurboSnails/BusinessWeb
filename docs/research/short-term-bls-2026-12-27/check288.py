"""Independent vectorized quote, pairing and standard-error checks. No strategy search."""

import gzip
import json
from pathlib import Path
from statistics import mean

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parent
LAB = ROOT.parent
DATA = LAB / "short-term-bond-end-2026-12-25/data"


def read(k):
    return json.loads(gzip.decompress((DATA / (k + ".json.gz")).read_bytes()))


def inputs():
    idx = pd.DatetimeIndex(read("calendar")["days"]["XNYS"])
    agenda = json.loads((ROOT / "dates.json").read_bytes())

    def common(*names):
        return pd.DatetimeIndex(
            sorted(set.intersection(*(set(agenda[k]["days"]) for k in names)))
        )

    events = {
        "jobs": common("PAYEMS", "jobs", "UNRATE"),
        "cpi": common("cpi", "CPIAUCNS"),
    }
    fed = json.loads(
        (LAB / "options-calendar-frontier-2026-12-06/fomc-dates.json").read_bytes()
    )["dates"]
    f = pd.DataFrame(index=idx)
    f["fed"] = idx.isin(pd.DatetimeIndex(fed)) & (idx != pd.Timestamp("2003-09-15"))
    f["nextFed"] = f.fed.shift(-1, fill_value=False)
    for k, days in events.items():
        f[k] = idx.isin(days)
    f["weekday"] = idx.dayofweek
    f["next"] = idx.to_series().shift(-1)
    funds = read("cash")
    official = json.loads(
        (LAB / "short-term-mix-rebalance-2026-12-26/spy.json").read_bytes()
    )["cash"]
    for ticker in ("SPY", "TLT", "IEF", "official"):
        sym = "SPY" if ticker == "official" else ticker
        data = read(sym)
        fund = pd.DataFrame.from_dict(data["rows"], orient="index")
        fund.index = pd.to_datetime(fund.index)
        dividend = (
            dict(data["events"]["dividends"]) if sym == "SPY" else funds[sym]["div"]
        )
        if ticker == "official":
            dividend = {
                **{
                    d: a
                    for d, a in dividend.items()
                    if d < min(official) or d > max(official)
                },
                **official,
            }
        v = pd.Series(dividend)
        v.index = pd.to_datetime(v.index)
        o, c = fund[0], fund[1]
        v = v.reindex(o.index, fill_value=0)
        f[ticker + "G"] = ((o + v) / c.shift() - 1) * 1e4
        f[ticker + "D"] = (c / o - 1) * 1e4
        f[ticker + "N"] = ((o.shift(-1) + v.shift(-1)) / c - 1) * 1e4
        f[ticker + "I"] = (c.shift(-1) - o.shift(-1)) / c * 1e4
        f[ticker + "F"] = f[ticker + "N"] + f[ticker + "I"]
    f = f.loc["2003-01-01":"2026-11-27"]
    return f


def break_even(gross):
    return gross / (2 + gross / 10000)


def check(f, label, book=None, official=False, skip_fed=False):
    name, sym, mode = label.split("-")
    day = mode == "day"
    spy = "official" if official else "SPY"
    asset = spy if sym == "SPY" else sym
    mask = np.ones(len(f), dtype=bool)
    if not day:
        mask &= (f[asset + "G"] > 0).values & f.next.notna().values
        other = "TLT" if sym == "SPY" else spy
        mask &= ((f[other + "G"] > 0) == (mode == "both")).values
    if skip_fed:
        mask &= (~f.fed & (day | ~f.nextFed)).values
    dates = f.index[mask & f[name].values]
    if book is not None:
        assert list(dates.strftime("%Y-%m-%d")) == [r["d"] for r in book]
    pool = mask & ~(f.jobs | f.cpi).values
    ret = f[asset + ("D" if day else "F")].values
    net = ((1 + ret / 10000) * 0.9995 / 1.0005 - 1) * 1e4
    nearest = []
    distances = []
    md = []
    differences = {}
    nights = []
    sessions = []
    ng = []
    ig = []
    single = 0
    miss = []
    gaps = f[[spy + "G", "TLTG"]].values
    when = f.index
    weekday = f.weekday.values
    ordinal = when.to_numpy(dtype="datetime64[D]").astype(np.int64)
    for j, d in enumerate(dates):
        i = f.index.get_loc(d)
        match = np.flatnonzero(
            pool & (weekday == d.weekday()) & (np.abs(ordinal - ordinal[i]) <= 91)
        )
        if book is not None:
            r = book[j]
            assert abs(net[i] - r["net"]) < 1e-7 and abs(ret[i] - r["gross"]) < 1e-7
            assert list(when[match].strftime("%Y-%m-%d")) == r["control"]
            assert (d if day else f.next.iloc[i]).strftime("%Y-%m-%d") == r["sell"]
        if not len(match):
            miss.append(str(d.date()))
            continue
        single += int(len(match) == 1)
        diff = net[i] - ret[match].mean()
        if book is not None:
            assert abs(diff - r["diff"]) < 1e-7
        differences[d] = float(diff)
        if not day:
            dist = np.linalg.norm(gaps[match] - gaps[i], axis=1)
            nearest.append(net[i] - ret[match[dist.argmin()]])
            distances.append(dist.mean())
            md.append(dist.min())
            n = f[asset + "N"].values
            u = f[asset + "I"].values
            nights.append(n[i])
            sessions.append(u[i])
            ng.append(n[i] - n[match].mean())
            ig.append(u[i] - u[match].mean())
    result = {"n": len(differences), "mean": mean(differences.values())}
    if book is None:
        return result
    avg = result["mean"]
    scores = (
        pd.Series(differences)
        .sub(avg)
        .groupby(pd.DatetimeIndex(differences).to_period("M"))
        .sum()
        .reindex(pd.period_range("2003-01", "2026-11", freq="M"), fill_value=0)
        .values
    )
    # Sum squares of seven-month moving sums, zero-padded at both ends.
    se = np.linalg.norm(np.convolve(scores, np.ones(7))) / np.sqrt(7) / len(differences)
    result.update(
        se=se,
        top={
            str(d.date()): differences[d]
            for d in sorted(differences, key=differences.get, reverse=True)[:5]
        },
        single=single,
        missing=miss,
        breakEven=break_even(ret[when.isin(dates)].mean()),
    )
    if not day:
        result.update(
            nearest=mean(nearest),
            distance=mean(distances),
            minDistance=mean(md),
            overnight=mean(nights),
            session=mean(sessions),
            nightDelta=mean(ng),
            sessionDelta=mean(ig),
        )
    return result


def run():
    f = inputs()
    output = {
        "days": len(f),
        "spySwitches": list(
            f.index[(f.SPYG > 0) != (f.officialG > 0)].strftime("%Y-%m-%d")
        ),
        "rules": {},
    }
    result = json.loads((ROOT / "results.json").read_bytes())["rules"]
    books = json.loads(gzip.decompress((ROOT / "trades.json.gz").read_bytes()))
    for k, z in result.items():
        a = check(f, k, books[k])
        assert abs(z["se"] - a["se"]) < 1e-7 and abs(z["diff"] - a["mean"]) < 1e-7
        a["official"] = check(f, k, official=True)
        a["withoutFed"] = check(f, k, skip_fed=True)
        output["rules"][k] = a
    return output


if __name__ == "__main__":
    out = run()
    (ROOT / "audit.json").write_text(json.dumps(out, indent=2, allow_nan=False) + "\n")
    print(out["days"], out["spySwitches"][:6])
    for k, z in out["rules"].items():
        print(
            k,
            *[
                round(z.get(p, 0), 2)
                for p in [
                    "mean",
                    "nearest",
                    "overnight",
                    "session",
                    "distance",
                    "minDistance",
                    "single",
                    "breakEven",
                ]
            ],
            z["missing"],
            round(z["official"]["mean"], 2),
            round(z["withoutFed"]["mean"], 2),
        )
