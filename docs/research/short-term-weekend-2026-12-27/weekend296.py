"""Weekly paired trades, rates in 0.001 percentage point, returns in bp, accounts in CNY."""

import hashlib
import json
import sys
from datetime import date, timedelta
from pathlib import Path

import numpy as np
import pandas as pd

HERE = Path(__file__).resolve().parent
H = HERE.parent / "short-term-haven-2026-12-25"
R = HERE.parent / "short-term-repo-clock-2026-12-26"
sys.path[:0] = [str(H), str(R)]
# isort: split
import data201 as data
from clock265 import correction, interest

PANEL = R / "panel.csv.gz"
TESTS = [a + s for a in "GT" for s in ["buy", "sell"]]


def digest():
    files = [
        PANEL,
        data.TAPE,
        data.QUOTES,
        data.BOND / "511260.json.gz",
        data.BOND / "cash.json.gz",
        HERE / "PLAN.md",
        Path(__file__),
        H / "data201.py",
        R / "clock265.py",
    ]
    return hashlib.sha256(b"".join(f.read_bytes() for f in files)).hexdigest()


def weeks(panel):
    for d in panel.index:
        t = date.fromisoformat(d)
        if t.weekday() != 1:
            continue
        days = [str(t + timedelta(days=i)) for i in [0, 1, 2, 3, 6, 7]]
        if days[-1] > "2026-11-27" or not set(days) <= set(panel.index):
            continue
        for i, n in [(0, 1), (2, 3), (3, 1)]:
            r = panel.loc[days[i]]
            assert (r.usable, r.withdraw, r.span) == (days[i + 1], days[i + 2], n)
        yield days


def tapes():
    panel = pd.read_csv(PANEL, index_col="day")
    assert panel.index.is_unique and panel.index.is_monotonic_increasing
    raw = data.read(data.TAPE)
    out = []
    for k, (prices, div) in data.daily().items():
        prev = {
            d: prices[p][1] - div.get(d, 0)
            for p, d in zip(sorted(prices), sorted(prices)[1:])
        }
        bars = raw[data.ASSETS[k]]
        hourly = {x[0]: x for x in bars["60"]}
        half = {x[0]: x for x in bars["30"]}

        def pair(
            d,
            e,
            tag,
            late,
            prices=prices,
            prev=prev,
            k=k,
            hourly=hourly,
            half=half,
            div=div,
        ):
            assert min(z for z in prices if z > d) == e
            book, clock = (half, " 11:30") if late else (hourly, " 11:30")
            x, y = book[d + clock], book[e + clock]
            for a, b in [(d, x), (e, y)]:
                assert b[-1] > 0 and 0 < b[3] <= b[1] <= b[2]
                assert abs(b[1] / prev[a] - 1) < 0.095, (a, k, b[1], prev[a])
                assert prices[a][3] - 0.0011 <= b[1] <= prices[a][2] + 0.0011
                if late:
                    assert half[a + " 11:00"][1] == hourly[a + " 11:30"][1]
            return {
                "asset": k,
                "entry": d,
                "exit": e,
                "slot": tag,
                "late": late,
                "buy": x[1],
                "sell": y[1],
                "div": div.get(e, 0),
                "mark": hourly[d + " 10:30"][4],
                "entryVol": x[-1],
                "exitVol": y[-1],
                "rate": int(panel.loc[d, "H13"]),
                "valid": bool(panel.loc[d, "Hdaily"]),
            }

        for t, w, h, f, m, _ in weeks(panel):
            for late in [False, True]:
                if late and t < data.START[30]:
                    continue
                for d, e, tag in [(t, w, "mid"), (f, m, "weekend")]:
                    out.append(
                        dict(
                            friday=f,
                            thursdayRate=int(panel.loc[h, "H13"]),
                            **pair(d, e, tag, late),
                        )
                    )
    return pd.DataFrame(out)


def edge(df, sell, fee=3):
    carry = interest(df.rate, 1) / 1000
    gross = 10000 * ((df.sell + df["div"]) / df.buy - 1)
    cost = fee * (1 + df.sell / df.buy)
    return -gross - cost + carry * (1 - fee / 10000) if sell else gross - cost - carry


def repo(cash, rate):
    principal = int(cash / 1000.01) * 1000
    return interest(rate, 1, principal) / 100


def lot(cash, mark):
    return int(cash / (mark * 1.05 * 1.0003 * 100)) * 100


def replay(df, sell):
    cash, ref = (20000.0, 20000.0) if sell else (100000.0, 100000.0)
    size = lot(100000.0, df.iloc[0].mark)
    held = 0.0
    divs = data.daily()[df.iloc[0].asset][1]
    last = df.iloc[0].entry
    remaining = size
    reserve = 0.0
    missing = 0.0
    stop = None
    base = 0.0
    ledger = []
    for r in df.itertuples():
        q = size if sell else lot(cash, r.mark)
        start = r.buy * q
        buy = start * 1.0003
        if sell:
            due = sum(v for d, v in divs.items() if last < d <= r.entry)
            reserve += remaining * due
            ref += size * (due + r.div)
            last = r.exit
            if stop:
                q = gain = 0
                reserve += remaining * r.div
            else:
                proceeds = start * 0.9997
                gain = repo(proceeds, r.rate)
                cash += proceeds + gain
                price = r.sell * 1.0003
                if cash < q * price:
                    missing = q * price - cash
                    stop = r.friday
                    remaining = int(cash / (price * 100)) * 100
                cash -= remaining * price
            held = remaining * r.sell + reserve
            base = size * r.sell
        else:
            if buy > cash:
                q = 0
            gain = repo(ref, r.rate)
            ref += gain
            cash += q * (r.sell * 0.9997 - r.buy * 1.0003 + r.div)
        assert cash >= 0
        ledger.append(
            {
                "friday": r.friday,
                "qty": q,
                "remaining": remaining if sell else 0,
                "repo": gain,
                "free": cash,
                "nav": cash + held,
                "base": ref + base,
                "delta": cash + held - ref - base,
                "share": q / min(r.entryVol, r.exitVol),
            }
        )
    log = pd.DataFrame(ledger)

    def draw(col):
        nav = np.r_[size * df.iloc[0].buy + 20000 if sell else 100000, log[col]]
        return float(min(nav / np.maximum.accumulate(nav) - 1))

    return log, {
        "delta": cash + held - ref - base,
        "nav": cash + held,
        "base": ref + base,
        "minFree": log.free.min(),
        "missing": missing,
        "stop": stop,
        "dd": draw("nav"),
        "baseDD": draw("base"),
        "peak": log.share.max(),
        "skips": int(sum(log.qty == 0)),
    }


def sampling(n):
    rng = np.random.default_rng(296)
    return (rng.integers(n, size=(19999, (n + 4) // 5, 1)) + np.arange(5)).reshape(
        19999, -1
    )[:, :n] % n


def stats(y, idx):
    x = np.asarray(y, float)
    n = len(x)
    avg = x.mean()
    z = x - avg
    se = (
        np.sqrt(z @ z + 2 * sum((1 - i / 5) * (z[i:] @ z[:-i]) for i in range(1, 5)))
        / n
    )
    r = x[idx].mean(axis=1)
    return {
        "mean": avg,
        "t": avg / se,
        "p": (1 + int(sum(r - avg >= avg))) / 20000,
        "ci": np.quantile(r, [0.025, 0.975]).tolist(),
        "wins": int(sum(x > 0)),
        "worst": min(x),
        "best": max(x),
    }


def summarize(d, k):
    sell = k.endswith("sell")

    def side(tag, late=False):
        return d[(d.asset == k[0]) & (d.slot == tag) & (d.late == late)].set_index(
            "friday", drop=False
        )

    w, m = side("weekend"), side("mid")
    assert w.index.equals(m.index)
    a = edge(w, sell)
    b = a - edge(m, sell)
    idx = sampling(len(w))
    res = {
        "n": len(w),
        "nLate": len(side("mid", True)),
        "A": stats(a, idx),
        "B": stats(b, idx),
        "mid": edge(m, sell).mean(),
        "raw": (((w.sell + w["div"]) / w.buy - 1) * 1e4).mean(),
        "carry": (w.rate / 3650 - 0.1).mean(),
    }

    def pair(late, fee):
        x = edge(side("weekend", late), sell, fee)
        return [x.mean(), (x - edge(side("mid", late), sell, fee)).mean()]

    res["checks"] = {
        "early": [y[y.index < "2025"].mean() for y in [a, b]],
        "recent": [y[y.index >= "2025"].mean() for y in [a, b]],
        "trim": [y.sort_values()[:-5].mean() for y in [a, b]],
        "double": pair(False, 6),
        "delay": pair(True, 3),
    }
    log, acct = replay(w, sell)
    log["rule"] = k
    log["A"] = a.to_numpy()
    log["B"] = b.to_numpy()
    res["account"] = acct
    res["years"] = {
        s: {"n": len(g), "A": g.A.mean(), "B": g.B.mean()}
        for s, g in log.groupby(log.friday.str[:4])
    }
    return res, log


def run():
    d = tapes()
    tests, logs = {}, []
    for k in TESTS:
        res, log = summarize(d, k)
        tests[k] = res
        logs.append(log)
    for k, p in correction(
        {k: max(v["A"]["p"], v["B"]["p"]) for k, v in tests.items()}
    ).items():
        v = tests[k]
        v["holm"] = p
        v["watch"] = bool(
            p <= 0.05
            and v["n"] >= 150
            and v["nLate"] >= 80
            and v["account"]["delta"] > 0
            and not v["account"]["missing"]
            and not v["account"]["skips"]
            and all(v[key]["mean"] >= 5 and v[key]["t"] >= 3 for key in "AB")
            and min(map(min, v["checks"].values())) > 0
        )
    for name, df in [("tape", d), ("trades", pd.concat(logs))]:
        df.to_csv(
            HERE / (name + ".csv.gz"),
            index=False,
            compression={"method": "gzip", "mtime": 0},
        )
    (HERE / "results.json").write_text(
        json.dumps(
            {"hash": digest(), "tests": tests},
            indent=2,
            allow_nan=False,
            default=lambda x: x.item(),
        )
        + "\n"
    )


if __name__ == "__main__":
    run()
