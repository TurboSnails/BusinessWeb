"""L-313: post-announcement XLE. Returns and differences in basis points."""

import gzip
import hashlib
import json
from bisect import bisect_right
from collections import defaultdict
from datetime import UTC, date, datetime
from decimal import Decimal
from math import floor, sqrt
from pathlib import Path
from statistics import mean

import numpy as np

ROOT = Path(__file__).resolve().parent
LAB = ROOT.parent
F = {
    "eia": ROOT / "table1.json.gz",
    "xle": LAB / "sector-rotation-2026-11-26/inputs/raw/XLE_yahoo_chart.json",
    "xdiv": LAB / "short-term-cash-demand-2026-12-27/inputs.json.gz",
    "spy": LAB / "short-term-bond-end-2026-12-25/data/SPY.json.gz",
    "cal": LAB / "short-term-bond-end-2026-12-25/data/calendar.json.gz",
    "sdiv": LAB / "short-term-mix-rebalance-2026-12-26/spy.json",
}
END = "2026-11-25"
GROUPS = ["DD", "DU", "UD", "UU"]
SPLIT = "2025-12-05"


def read(k):
    p = F[k]
    return json.loads(
        gzip.decompress(p.read_bytes()) if p.suffix == ".gz" else p.read_bytes()
    )


def group(crude, products):
    return ("D" if crude < 0 else "U") + ("D" if products < 0 else "U")


def news():
    src = read("eia")
    out = []
    for d, (_, table) in src["reports"].items():
        if d == "2019-07-03":
            # The CSV repeats the previous issue. See the same issue's archived Table 1 PDF.
            table = src["pdf"][d][1]
        h, *rows = table
        w, prev = [
            datetime.strptime(
                s, "%m/%d/%y" if len(s.split("/")[-1]) == 2 else "%m/%d/%Y"
            ).date()
            for s in h[1:3]
        ]
        assert (
            (w - prev).days == 7
            and w.weekday() == 4
            and 4 <= (date.fromisoformat(d) - w).days <= 10
        ), (d, h)
        if out:
            gap = (w - date.fromisoformat(out[-1]["week"])).days
            assert gap == (14 if d in ["2022-06-29", "2023-11-15"] else 7), (d, gap)
        delta = []
        for line in rows:
            a, b, c = (Decimal(n) * 1000 for n in line[1:4])
            if d == "2023-12-28" and line[0] == "Commercial (Excluding SPR)":
                assert a - b - c == -203
            else:
                assert abs(a - b - c) <= 100, (d, line)
            assert int(c) == c
            delta.append(int(c))
        oil, gas, dist = delta
        q = (int(d[:4]) - 2012) * 4 + (int(d[5:7]) - 1) // 3
        out.append(
            {
                "day": d,
                "week": str(w),
                "q": q,
                "oil": oil,
                "gas": gas,
                "dist": dist,
                "group": group(oil, gas + dist),
            }
        )
    assert len(out) == src["expected"]
    return out


def market():
    x = read("xle")["chart"]["result"][0]
    assert x["meta"]["symbol"] == "XLE"
    o = x["indicators"]["quote"][0]
    adj = x["indicators"]["adjclose"][0]["adjclose"]
    cash = read("xdiv")
    sdiv = read("sdiv")
    assert sdiv["sha256"] == cash["source"][0][1]
    sy = read("spy")["rows"]
    cal = [d for d in read("cal")["days"]["XNYS"] if "2011-12" <= d <= END]
    xe = {}
    for j, t in enumerate(x["timestamp"]):
        d = datetime.fromtimestamp(t, UTC).date().isoformat()
        if "2011-12" <= d <= END:
            scale = 2 if d < SPLIT else 1
            assert d not in xe and o["volume"][j] > 0
            xe[d] = (
                o["open"][j] * scale,
                o["close"][j] * scale,
                o["volume"][j] / scale,
                adj[j],
            )
    assert sorted(xe) == cal == sorted(d for d in sy if "2011-12" <= d <= END)
    data = {}
    for name in ["xle", "spy"]:
        b = []
        for d in cal:
            if name == "xle":
                op, cl, vol, ac = xe[d]
                dv, pay = cash["cash"]["XLE"].get(d, [0, None])
            else:
                op, cl, _, _, vol, ac = sy[d]
                dv, pay = sdiv["cash"].get(d, 0), None
            assert min(op, cl, vol, ac) > 0
            b.append(
                {
                    "d": d,
                    "o": op,
                    "c": cl,
                    "vol": vol,
                    "adj": ac,
                    "div": dv,
                    "pay": pay,
                    "split": 2 if name == "xle" and d == SPLIT else 1,
                }
            )
        data[name] = b
    return cal, data


def leg(b, i, lag=0):
    a = i + lag
    z = a + 2
    qty = 1
    cash = 0
    for t in b[a + 1 : z + 1]:
        qty *= t["split"]
        cash += qty * t["div"]
    p = b[a]
    value = qty * b[z]["c"]

    def net(fee):
        return ((value * (1 - fee) + cash) / (p["o"] * (1 + fee)) - 1) * 10000

    return {
        "gross": net(0),
        "net": net(0.0005),
        "double": net(0.001),
        "adj": (b[z]["adj"] * p["c"] / p["adj"] / p["o"] - 1) * 10000,
        "entry": p["o"],
        "exit": b[z]["c"],
        "qty": qty,
        "div": cash,
    }


def build():
    cal, books = market()
    rows = []
    late = []
    for e in news():
        j = bisect_right(cal, e["day"])
        if j + 3 >= len(cal):
            late.append(e["day"])
            continue
        assert cal[j - 1] == e["day"]
        x, s = [leg(b, j) for b in books.values()]
        y, delay_spy = [leg(b, j, 1) for b in books.values()]
        pre = (
            (
                (books["xle"][j - 1]["c"] + books["xle"][j - 1]["div"])
                * books["xle"][j - 1]["split"]
                / books["xle"][j - 2]["c"]
            )
            * (
                (x["entry"] + books["xle"][j]["div"])
                * books["xle"][j]["split"]
                / books["xle"][j - 1]["c"]
            )
            - 1
        ) * 10000
        # Post-result attribution only. Express every leg on original entry capital.
        intraday = []
        overnight = []
        shares = 1
        for i in range(j, j + 3):
            t = books["xle"][i]
            if i > j:
                previous = shares * books["xle"][i - 1]["c"]
                shares *= t["split"]
                overnight.append(
                    (shares * (t["o"] + t["div"]) - previous) * 10000 / x["entry"]
                )
            intraday.append(shares * (t["c"] - t["o"]) * 10000 / x["entry"])
        assert abs(sum(intraday) + sum(overnight) - x["gross"]) < 1e-8
        rows.append(
            dict(
                intraday=intraday,
                overnight=overnight,
                **e,
                start=cal[j],
                end=cal[j + 2],
                j=j,
                x=x,
                s=s,
                net=x["net"],
                pre=pre,
                gross=x["gross"] - s["gross"],
                A=x["net"] - s["gross"],
                doubleA=x["double"] - s["gross"],
                delayA=y["net"] - delay_spy["gross"],
                delayGross=y["gross"] - delay_spy["gross"],
                adjA=((1 + x["adj"] / 10000) * 0.9995 / 1.0005 - 1) * 10000 - s["adj"],
                adjGross=x["adj"] - s["adj"],
            )
        )
    for r in rows:
        other = [z for z in rows if z["q"] == r["q"] and r["group"] != z["group"]]
        assert other
        for key, basis in [
            ("", "gross"),
            ("double", "gross"),
            ("delay", "delayGross"),
            ("adj", "adjGross"),
        ]:
            r[key + "B"] = r[key + "A"] - mean(z[basis] for z in other)
    return rows, late, books["xle"]


def simulate(b, rs):
    by = {r["j"] for r in rs}
    cash = peak = 100000
    qty = 0
    pending = defaultdict(float)
    exitday = None
    curve = []
    skipped = []
    volume = dd = 0
    for j, v in enumerate(b):
        if v["d"] < "2012":
            continue
        cash += pending.pop(v["d"], 0)
        qty *= v["split"]
        if qty and v["div"]:
            assert v["pay"] >= v["d"]
            pending[v["pay"]] += v["div"] * qty
        if j in by:
            if qty:
                skipped.append(v["d"])
            else:
                qty = floor(cash / (v["o"] * 1.0005))
                assert qty > 0
                cash -= qty * v["o"] * 1.0005
                exitday = j + 2
                volume = max(volume, qty / v["vol"])
        if j == exitday:
            volume = max(volume, qty / v["vol"])
            cash += qty * v["c"] * 0.9995
            qty = 0
        assert cash >= -1e-7
        nav = cash + qty * v["c"] + sum(pending.values())
        peak = max(peak, nav)
        dd = min(dd, nav / peak - 1)
        curve.append([v["d"], round(nav, 6)])
    assert qty == 0
    return {
        "end": nav,
        "dd": dd,
        "volume": volume,
        "skip": skipped,
        "count": len(rs) - len(skipped),
    }, curve


def infer(rs, k, ix):
    x = np.array([r[k] for r in rs])
    q = [r["q"] for r in rs]
    n = np.bincount(q, minlength=60)
    score = np.bincount(q, x - x.mean(), minlength=60)
    var = score @ score + 2 * sum(
        (1 - j / 4) * (score[:-j] @ score[j:]) for j in range(1, 4)
    )
    t = x.sum() / sqrt(var)
    boot = score[ix].sum(1) / n[ix].sum(1)
    return dict(
        avg=x.mean(),
        t=t,
        p=(1 + int((boot >= x.mean()).sum())) / (1 + len(boot)),
        ci=(x.mean() - np.quantile(boot, [0.975, 0.025])).tolist(),
        early=mean(r[k] for r in rs if r["day"] < "2019"),
        late=mean(r[k] for r in rs if r["day"] >= "2019"),
        trim=mean(sorted(x)[:-5]),
        **{s: mean(r[s + k] for r in rs) for s in ("adj", "double", "delay")},
    )


def holm(ps):
    p = 0
    out = {}
    for i, k in enumerate(sorted(ps, key=ps.get)):
        p = max(p, min(1.0, ps[k] * (len(ps) - i)))
        out[k] = p
    return out


def analyze():
    rows, late, b = build()
    rng = np.random.Generator(np.random.PCG64(313))
    ix = ((rng.integers(0, 60, (49999, 15, 1)) + np.arange(4)) % 60).reshape(-1, 60)
    stats = {}
    curves = {}
    for g in GROUPS:
        rs = [r for r in rows if r["group"] == g]
        account, curves[g] = simulate(b, rs)
        stats[g] = {
            "count": len(rs),
            "account": account,
            "wins": sum(r["net"] > 0 for r in rs),
            "net": mean(r["net"] for r in rs),
            "pre": mean(r["pre"] for r in rs),
            "trim": mean(sorted(r["net"] for r in rs)[:-5]),
            "gross": mean(r["x"]["gross"] for r in rs),
            "spy": mean(r["s"]["gross"] for r in rs),
            "A": infer(rs, "A", ix),
            "B": infer(rs, "B", ix),
        }
    corrected = holm({g: max(s["A"]["p"], s["B"]["p"]) for g, s in stats.items()})
    for g, r in stats.items():
        r["holm"] = corrected[g]
        r["keep"] = bool(
            r["count"] >= 100
            and r["net"] > 0
            and r["account"]["end"] > 100000
            and r["holm"] <= 0.05
            and all(
                r[k]["avg"] >= 10
                and r[k]["t"] >= 3
                and all(
                    r[k][s] > 0
                    for s in ("early", "late", "double", "delay", "adj", "trim")
                )
                for k in ["A", "B"]
            )
        )
    return (
        {
            "sources": {
                k: hashlib.sha256(p.read_bytes()).hexdigest() for k, p in F.items()
            },
            "late": late,
            "stats": stats,
        },
        rows,
        curves,
    )


if __name__ == "__main__":
    out, rows, curves = analyze()
    (ROOT / "results.json").write_text(
        json.dumps(out, indent=2, allow_nan=False) + "\n"
    )
    for name, d in [("events", rows), ("accounts", curves)]:
        (ROOT / (name + ".json.gz")).write_bytes(
            gzip.compress(
                json.dumps(d, allow_nan=False, separators=(",", ":")).encode(), mtime=0
            )
        )
