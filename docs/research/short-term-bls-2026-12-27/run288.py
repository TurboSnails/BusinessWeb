"""L-288. Public macro announcements. All per-trade returns in basis points."""

import gzip
import json
from datetime import date, timedelta
from pathlib import Path
from statistics import mean

import numpy as np

ROOT = Path(__file__).resolve().parent
DATA = ROOT.parent / "short-term-bond-end-2026-12-25" / "data"
START = "2003-01-01"
STOP = "2026-11-27"
NMONTH = 287
TICKERS = ("SPY", "IEF", "TLT")
REPORTS = ("jobs", "cpi")


def load(name):
    with gzip.open(DATA / (name + ".json.gz")) as f:
        return json.load(f)


def releases():
    src = {
        k: set(r["days"])
        for k, r in json.loads((ROOT / "dates.json").read_text()).items()
    }
    events = {
        "jobs": src["jobs"] & src["PAYEMS"] & src["UNRATE"],
        "cpi": src["cpi"] & src["CPIAUCNS"],
    }
    return events, {k: sorted(src[k] - days) for k, days in events.items()}


def net(gross, cost=5):
    return (gross * (1 - cost / 10000) - 2 * cost) / (1 + cost / 10000)


def make_panel():
    calendar = load("calendar")["days"]["XNYS"]
    cash = load("cash")
    px = {k: load(k) for k in TICKERS}
    div = {
        k: dict(px[k]["events"]["dividends"]) if k == "SPY" else cash[k]["div"]
        for k in TICKERS
    }
    rows = {}
    for i, d in enumerate(calendar):
        if not START <= d <= STOP:
            continue
        prev = calendar[i - 1]
        nxt = calendar[i + 1] if d < STOP else None
        row = {"next": nxt}
        for k in TICKERS:
            quotes = px[k]["rows"]
            a, b, hi, lo, vol, _ = quotes[d]
            assert 0 < lo <= min(a, b) <= max(a, b) <= hi and vol > 0
            last = quotes[prev][1]
            dist = div[k].get(d, 0)
            gap = (a + dist - last) / last * 10000
            fwd = (quotes[nxt][1] + div[k].get(nxt, 0) - b) / b * 10000 if nxt else None
            row[k] = {
                "gap": gap,
                "day": (b - a) / a * 10000,
                "forward": fwd,
                "ex": bool(dist),
                "exNext": bool(div[k].get(nxt, 0)),
                "closeChange": (b + dist - last) / last * 10000,
            }
        rows[d] = row
    return rows


def conditions(r, k, mode):
    if mode == "day":
        return True
    other = "TLT" if k == "SPY" else "SPY"
    return (
        r["next"] is not None
        and r[k]["gap"] > 0
        and (r[other]["gap"] > 0) == (mode == "both")
    )


def no_ex(r, k, mode):
    return not r[k]["ex"] and (mode == "day" or not r[k]["exNext"])


def gross(r, k, mode):
    return r[k]["day" if mode == "day" else "forward"]


def pair(rows, days, all_events, k, mode):
    book = []
    for d in sorted(days & rows.keys()):
        r = rows[d]
        if not conditions(r, k, mode):
            continue
        val = gross(r, k, mode)
        dt = date.fromisoformat(d)
        comps = []
        for j in range(-13, 14):
            p = (dt + timedelta(weeks=j)).isoformat()
            if p not in all_events and p in rows and conditions(rows[p], k, mode):
                comps.append(p)
        matched = [gross(rows[p], k, mode) for p in comps]
        clean = [gross(rows[p], k, mode) for p in comps if no_ex(rows[p], k, mode)]
        x = {
            "d": d,
            "sell": d if mode == "day" else r["next"],
            "gap": r[k]["gap"],
            "gross": val,
            "net": net(val),
            "control": comps,
        }
        if matched:
            x.update(
                base=mean(matched),
                diff=net(val) - mean(matched),
                double=net(val, 10) - mean(matched),
                same=net(val) - mean(map(net, matched)),
            )
            if clean and no_ex(r, k, mode):
                x["noEx"] = net(val) - mean(clean)
        book.append(x)
    return book


def sample_blocks():
    rng = np.random.default_rng(288)
    offsets = rng.integers(0, NMONTH, (19999, (NMONTH + 6) // 7), dtype=np.int32)
    return ((offsets[:, :, None] + np.arange(7, dtype=np.int32)) % NMONTH).reshape(
        len(offsets), -1
    )[:, :NMONTH]


def inference(matched, blocks):
    d = np.array([r["diff"] for r in matched])
    avg = d.mean()
    months = np.array(
        [(int(r["d"][:4]) - 2003) * 12 + int(r["d"][5:7]) - 1 for r in matched]
    )
    score = np.bincount(months, weights=d - avg, minlength=NMONTH)
    count = np.bincount(months, minlength=NMONTH)
    var = score @ score + 2 * sum(
        (1 - j / 7) * (score[j:] @ score[:-j]) for j in range(1, 7)
    )
    se = np.sqrt(var) / len(d)
    n = count[blocks].sum(axis=1)
    assert n.min() > 0
    null = score[blocks].sum(axis=1) / n
    return {
        "se": float(se),
        "t": float(avg / se),
        "p": float((1 + (null >= avg).sum()) / (len(null) + 1)),
        "ci": [float(avg - q) for q in np.quantile(null, [0.975, 0.025])],
    }


def holm(ps):
    out = {}
    high = 0
    for j, k in enumerate(sorted(ps, key=ps.get)):
        high = max(high, min(1, ps[k] * (len(ps) - j)))
        out[k] = high
    return out


def account(book):
    equity = peak = 1
    dd = 0
    end = ""
    for r in book:
        assert r["d"] > end
        equity *= 1 + r["net"] / 10000
        peak = max(peak, equity)
        dd = min(dd, equity / peak - 1)
        end = r["sell"]
    years = (date.fromisoformat(STOP) - date.fromisoformat(START)).days / 365.25
    return {"ret": equity - 1, "ann": equity ** (1 / years) - 1, "dd": dd}


def summarize(book, blocks):
    m = [r for r in book if "diff" in r]
    early = [r["diff"] for r in m if r["d"] < "2015"]
    late = [r["diff"] for r in m if r["d"] >= "2015"]
    clean = [r["noEx"] for r in m if "noEx" in r]
    result = {
        k: mean(r[k] for r in m)
        for k in ("gap", "gross", "net", "diff", "double", "base", "same")
    }
    result.update(
        trades=len(book),
        matched=len(m),
        allNet=mean(r["net"] for r in book),
        win=mean(r["net"] > 0 for r in book),
        meanCount=mean(len(r["control"]) for r in m),
        nEarly=len(early),
        early=mean(early),
        nLate=len(late),
        late=mean(late),
        nClean=len(clean),
        noEx=mean(clean),
        cut=mean(sorted(r["diff"] for r in m)[:-5]),
        **inference(m, blocks),
        **account(book),
    )
    return result


def passed(z):
    return (
        z["matched"] >= 50
        and min(z["nEarly"], z["nLate"]) >= 15
        and z["diff"] >= 10
        and z["t"] >= 3
        and z["holm"] <= 0.05
        and min(z[k] for k in ["net", "early", "late", "noEx", "double", "cut", "ret"])
        > 0
    )


def run():
    rows = make_panel()
    ev, ignored = releases()
    all_events = ev["jobs"] | ev["cpi"]
    blocks = sample_blocks()
    books = {}
    report = {}
    audit = {}
    for name, days in ev.items():
        audit[name] = {
            "excluded": ignored[name],
            "closed": sorted(days - rows.keys()),
            "eligible": len(days & rows.keys()),
        }
        for mode in ["day", "both", "solo"]:
            for k in TICKERS if mode == "day" else ["SPY", "TLT"]:
                label = f"{name}-{k}-{mode}"
                books[label] = pair(rows, days, all_events, k, mode)
                report[label] = summarize(books[label], blocks)
                if mode == "day":
                    report[label]["closeChange"] = mean(
                        rows[r["d"]][k]["closeChange"] for r in books[label]
                    )
    adj = holm({k: v["p"] for k, v in report.items()})
    for k, z in report.items():
        z["holm"] = adj[k]
        z["watch"] = passed(z)
    return {"dates": audit, "rules": report}, books


if __name__ == "__main__":
    result, books = run()
    (ROOT / "results.json").write_text(
        json.dumps(result, indent=2, allow_nan=False) + "\n"
    )
    (ROOT / "trades.json.gz").write_bytes(
        gzip.compress(
            json.dumps(books, separators=(",", ":"), allow_nan=False).encode(), mtime=0
        )
    )
    for k, z in result["rules"].items():
        print(
            k,
            *[
                round(z[p], 3)
                for p in [
                    "trades",
                    "matched",
                    "gap",
                    "gross",
                    "net",
                    "base",
                    "diff",
                    "early",
                    "late",
                    "t",
                    "p",
                    "holm",
                    "ann",
                    "dd",
                    "watch",
                ]
            ],
        )
