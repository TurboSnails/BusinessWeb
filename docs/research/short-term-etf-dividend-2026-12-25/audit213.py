"""Post hoc diagnostic for the pre-specified open-price stress result."""

import gzip
import json

import pandas as pd

from events213 import FEE, Q, payout
from minute213 import need
from source213 import HERE, read, write
from stats213 import infer

DAILY = HERE.parent / "etf-adjust-audit-2026-11-30/inputs-raw.json.gz"


def net(b, s, c):
    return (s * (1 - FEE) + c) / (b * (1 + FEE)) - 1


def summarize(z, key):
    data = z.dropna(subset=[key])
    d = data.groupby("entry")[key].mean()
    worst = min(
        (data[data.code != k].groupby("entry")[key].mean().mean(), k)
        for k in data.code.unique()
    )
    return dict(
        n=len(data),
        days=len(d),
        mean=d.mean(),
        **infer(d),
        before=d[d.index < "2025"].mean(),
        after=d[d.index >= "2025"].mean(),
        trim=d.sort_values().iloc[:-5].mean(),
        leave_one=list(worst),
        years=d.groupby(d.index.str[:4]).agg(["size", "mean"]).to_dict("index"),
    )


def audit():
    tape = read("minute.json.gz")
    with gzip.open(DAILY) as stream:
        raw = json.load(stream)["kline"]
    daily = {
        k: {d: v[:2] for d, *v in raw[k + "_fqt0"]} for k in Q if k + "_fqt0" in raw
    }
    rows = []
    bars = set()
    details = []
    bridge = []
    for e in read("events.json.gz")["cross"]["events"]:
        a, d, k = e["entry"], e["ex"], e["code"]
        bars.update([(k, a), (k, d)])
        t = e["trades"]["open"]
        assert t["end"] == d and t["qty"]
        c = payout(k, d)
        b, s = t["buy"], t["sell"]
        assert abs(net(b, s, c) - t["net"]) < 1e-10
        y = e["controls"]["open"]["gross"] if e["peer"] else None
        close = e["trades"]["base"]
        if close["qty"] and close["end"] == d:
            mid = net(b, close["sell"], c)
            bridge.append(
                {
                    "entry": a,
                    "close": close["net"],
                    "buy": mid - close["net"],
                    "sell": t["net"] - mid,
                    "opening": t["net"],
                }
            )
        tick = net(b + 0.001, s - 0.001, c)
        rows.append(
            {
                "entry": a,
                "code": k,
                "net": t["net"],
                "tick": tick,
                "diff": t["net"] - y if y is not None else None,
                "tickdiff": tick - y if y is not None else None,
            }
        )
        if k not in tape or a not in tape[k]["bars"]:
            continue
        u, v = [tape[k]["bars"][i] for i in [a, d]]
        r = {
            "code": k,
            "entry": a,
            "exit": d,
            "qty": t["qty"],
            "opening": t["net"],
            "aligned": False,
        }
        details.append(r)
        if not all(
            "09:30" in p and "09:31" in p and p["09:30"][4] > 0 and p["09:31"][4] > 0
            for p in [u, v]
        ):
            continue
        if u["09:30"][0] != b or v["09:30"][0] != s:
            continue
        volume = min(u["09:30"][4], v["09:30"][4])
        nb, ns = [p["09:31"][3] for p in [u, v]]
        r.update(
            aligned=True,
            volume=volume,
            small=t["qty"] <= 0.05 * volume,
            buy=net(nb, s, c) - t["net"],
            sell=net(nb, ns, c) - net(nb, s, c),
            later=net(nb, ns, c),
        )
    z = pd.DataFrame(rows)
    ok = pd.DataFrame([r for r in details if r["aligned"]])
    matched = sorted((k, d) for k, d in bars if d in daily.get(k, {}))
    bad = [
        [k, d, daily[k][d], Q[k]["bars"][d][:2]]
        for k, d in matched
        if daily[k][d] != Q[k]["bars"][d][:2]
    ]
    out = {k: summarize(z, k) for k in ["net", "diff", "tick", "tickdiff"]}
    out.update(
        bars=len(bars),
        checked=len(matched),
        bad=bad,
        eligible=sum(len(v) for v in need().values()) // 2,
        minute_n=len(details),
        aligned=len(ok),
        small=int(ok.small.sum()),
        minute=ok.groupby("entry")[["opening", "buy", "sell", "later"]]
        .mean()
        .mean()
        .to_dict(),
        details=details,
    )
    linked = pd.DataFrame(bridge).groupby("entry").mean()
    out["bridge"] = {
        "n": len(bridge),
        "days": len(linked),
        "all": linked.mean().to_dict(),
        "recent": linked[linked.index >= "2025"].mean().to_dict(),
    }
    write("audit.json", out)
    print(
        out["bars"],
        out["checked"],
        len(bad),
        out["minute_n"],
        out["aligned"],
        out["small"],
        out["minute"],
    )
    for k in ["net", "diff", "tick", "tickdiff"]:
        print(k, {x: v for x, v in out[k].items() if x != "years"})


if __name__ == "__main__":
    audit()
