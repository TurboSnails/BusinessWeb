"""Six-session, arithmetic attribution. All stored returns are fractions."""

import gzip
import hashlib
import json
from bisect import bisect_left
from collections import Counter
from pathlib import Path
from statistics import mean

import numpy as np

ROOT = Path(__file__).resolve().parent
LAB = ROOT.parent
FILES = {
    "nav": ROOT / "nav.json.gz",
    "exchange": LAB / "etf-adjust-audit-2026-11-30/inputs-raw.json.gz",
    "tr": LAB / "etf-volume-2026-11-25/inputs.json",
    "dates": LAB / "calendar-cn-2026-11-30/inputs.json",
    "cross": LAB / "short-term-cny-cross-2026-12-25/results.json",
    "minutes": LAB / "short-term-cny-minute-2026-12-25/orders.json.gz",
}
CODES = ("510300", "510500")


def read(k):
    p = FILES[k]
    return json.loads(
        gzip.decompress(p.read_bytes()) if p.suffix == ".gz" else p.read_bytes()
    )


def close(x, y):
    assert abs(x - y) < 1e-11, (x, y)


def agreed(feeds, d):
    counter = Counter(float(v[d]) for v in feeds.values() if d in v)
    value, n = counter.most_common(1)[0]
    assert n >= 2 and value > 0, (d, counter)
    return value


def panel():
    raw, vals, tr = read("exchange"), read("nav")["nav"], read("tr")["targets"]
    pair = []
    checks = {}
    for c, i in zip(CODES, ("H00300", "H00905"), strict=True):
        q = raw["fhsp"][c]
        cash = {r["ex"]: r["per10"] / 10 for r in q["dividends"]}
        idx = {d: v for d, v, *_ in tr[i]["rows"]}
        price = {
            d: p
            for d, _, p, *_ in raw["kline"][c + "_fqt0"]
            if "2014" <= d[:4] <= "2026" and d[5:7] <= "03"
        }
        assert not any(r["date"] in price for r in q["splits"])
        feeds = vals[c]
        book = {
            d: {
                "price": p,
                "nav": agreed(feeds, d),
                "cash": cash.get(d, 0),
                "index": idx[d],
            }
            for d, p in price.items()
        }
        pair.append(book)
        checks[c] = {
            "days": len(price),
            "covered": {k: len(set(v) & set(price)) for k, v in feeds.items()},
            "extra": {k: sorted(set(v) - set(price)) for k, v in feeds.items()},
            "exceptions": feeds["eastmoney"],
            "precision": dict(
                Counter(
                    str(len(v.split(".")[-1]))
                    for d, v in feeds["ths"].items()
                    if d in price
                )
            ),
            "maxDeviation": max(abs(r["price"] / r["nav"] - 1) for r in book.values()),
        }
    assert pair[0].keys() == pair[1].keys()
    return pair, checks


def leg(book, ds):
    a, b = book[ds[0]], book[ds[-1]]
    div = sum(book[d]["cash"] for d in ds[1:])

    def nav(e):
        return (b["nav"] + div - e) / (a["nav"] + e) - 1

    return {
        "entry": a["price"],
        "exit": b["price"],
        "navIn": a["nav"],
        "navOut": b["nav"],
        "div": div,
        "premiumIn": a["price"] / a["nav"] - 1,
        "premiumOut": b["price"] / b["nav"] - 1,
        "price": (b["price"] + div) / a["price"] - 1,
        "nav": nav(0),
        "low": nav(0.00005),
        "high": nav(-0.00005),
        "index": b["index"] / a["index"] - 1,
    }


def window(pair, ds):
    assert len(ds) == 7
    legs = [leg(book, ds) for book in pair]
    base, mid = legs
    price = mid["price"] - base["price"]
    nav = mid["nav"] - base["nav"]
    index = mid["index"] - base["index"]
    ratio = 0.999 / 1.001
    net = (mid["exit"] * ratio**2 + mid["div"] * ratio / 1.001) / mid["entry"] - (
        1 + base["price"]
    )
    fields = {
        "index": index,
        "tracking": nav - index,
        "nav": nav,
        "midEffect": mid["price"] - mid["nav"],
        "baseEffect": base["nav"] - base["price"],
        "effect": price - nav,
        "price": price,
        "cost": net - price,
        "net": net,
        "without": net - (price - nav),
        "low": mid["low"] - base["high"],
        "high": mid["high"] - base["low"],
    }
    close(fields["effect"], fields["midEffect"] + fields["baseEffect"])
    return fields, legs


def phases(pair, ds, total):
    previous = dict.fromkeys(("index", "nav", "price", "effect"), 0)
    phases = []
    for i in (3, 4, 6):
        b, m = [leg(q, ds[: i + 1]) for q in pair]
        now = {k: m[k] - b[k] for k in ("index", "nav", "price")}
        now["effect"] = now["price"] - now["nav"]
        phases.append({k: v - previous[k] for k, v in now.items()})
        previous = now
    for k, v in previous.items():
        close(v, total[k])
    return phases


def account(r, ev):
    w = r["weight"]
    other = r["parts"].copy()
    close(other.pop("style"), w * ev["price"])
    components = dict(nav=w * ev["nav"], effect=w * ev["effect"], **other)
    close(sum(components.values()), r["net"])
    close((r["active"] - r["passive"]) / r["capital"], r["net"])
    return dict(
        **components,
        net=r["net"],
        without=r["net"] - components["effect"],
        weight=w,
        sync=ev["net"],
        unfilled=(w - 1) * ev["price"],
    )


def summarize(rows, rng):
    ix = rng.integers(0, len(rows), (100000, len(rows)))

    def field(k):
        x = np.array([row[k] for row in rows])
        return {
            "mean": mean(x),
            "positive": int((x > 0).sum()),
            "trim": mean(sorted(x)[:-2]),
            "early": mean(x[:-7]),
            "late": mean(x[-7:]),
            "interval": np.quantile(x[ix].mean(axis=1), [0.025, 0.975]).tolist(),
        }

    return {k: field(k) for k in rows[0]}


def audit():
    pair, checks = panel()
    minute = {r["start"]: r for r in read("minutes")["annual"]["main"]}
    old = read("cross")["510500"]["rows"]
    anchors = [d for d in read("dates")["cny"]["dates"] if "2014" <= d[:4] <= "2026"]
    assert len(old) == len(anchors) == 13 and sorted(minute) == [
        r["start"] for r in old[1:]
    ]
    rows = []
    controls = []
    for anchor, prior in zip(anchors, old, strict=True):
        days = sorted(d for d in pair[0] if d[:4] == anchor[:4])
        k = bisect_left(days, anchor) - 4
        ds = days[k : k + 7]
        assert [ds[i] for i in (0, 3, 4, 6)] == [
            prior[n] for n in ("start", "last", "resume", "end")
        ]
        ev, legs = window(pair, ds)
        for name, l in zip(("base", "mid"), legs, strict=True):
            for key in ("entry", "exit", "div"):
                close(l[key], prior[name][key])
            close(l["price"], prior[name]["gross"])
        for key in ("net", "gross"):
            close(ev["net" if key == "net" else "price"], prior[key])
        ordinary = []
        for j in range(len(days) - 6):
            if abs(j - k) <= 6:
                continue
            t = days[j : j + 7]
            f, _ = window(pair, t)
            close(f["net"], prior["controls"][str(j - k)])
            ordinary.append(f)
            controls.append(dict(start=t[0], end=t[6], **f))
        assert len(ordinary) == len(prior["controls"])
        avg = {n: mean(r[n] for r in ordinary) for n in ev}
        close(avg["net"], prior["quarter"])
        delta = {n: v - avg[n] for n, v in ev.items() if n not in ("low", "high")}
        rec = minute.get(ds[0])
        if rec:
            assert rec["exit"] == ds[-1]
        rows.append(
            {
                "year": int(anchor[:4]),
                "days": ds,
                "base": legs[0],
                "mid": legs[1],
                "event": ev,
                "control": avg,
                "count": len(ordinary),
                "delta": delta,
                "phase": phases(pair, ds, ev),
                "minute": account(rec, ev) if rec else None,
            }
        )
    rng = np.random.Generator(np.random.PCG64(312))
    stats = {
        k: summarize([r[k] for r in rows if r[k]], rng)
        for k in ("event", "control", "delta", "minute")
    }
    phases_by_year = [summarize([r["phase"][i] for r in rows], rng) for i in range(3)]
    return {
        "sha256": {
            k: hashlib.sha256(p.read_bytes()).hexdigest() for k, p in FILES.items()
        },
        "checks": checks,
        "stats": stats,
        "phase": phases_by_year,
        "rows": rows,
    }, controls


if __name__ == "__main__":
    result, controls = audit()
    (ROOT / "results.json").write_text(
        json.dumps(result, indent=2, allow_nan=False) + "\n"
    )
    (ROOT / "controls.json.gz").write_bytes(
        gzip.compress(json.dumps(controls, allow_nan=False).encode(), mtime=0)
    )
    print(result["checks"], len(controls))
    for k, s in result["stats"].items():
        print(k, {n: round(r["mean"] * 100, 5) for n, r in s.items()})
