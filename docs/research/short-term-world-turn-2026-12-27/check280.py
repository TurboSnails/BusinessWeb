"""Post-screen attribution, no eligibility changes."""

import hashlib
import itertools
import sys
from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo

import numpy as np

from world280 import (
    MARKETS,
    MONTHS,
    avg,
    bisect_right,
    clean,
    hac,
    json,
    net,
    ok,
    read,
    write,
)


def archive(folder):
    extra = {}
    for name in ("^BSESN", "^NSEI"):
        raw = (Path(folder) / (name + ".json")).read_bytes()
        info = json.loads(raw)["chart"]["result"][0]
        assert info["meta"]["symbol"] == name
        q = info["indicators"]["quote"][0]
        zone = ZoneInfo(info["meta"]["exchangeTimezoneName"])
        bars = {
            datetime.fromtimestamp(t, zone).date().isoformat(): [
                q["open"][i],
                q["close"][i],
            ]
            for i, t in enumerate(info["timestamp"])
        }
        extra[name] = {"sha256": hashlib.sha256(raw).hexdigest(), "bars": bars}
    write("india", extra)


def ratios(r):
    c, p, r = r
    return [c, p, r, r - (c + p) / 2, r - c]


def positions(m, days):
    t = bisect_right(days, m + "-31") - 1
    if t < 16 or t + 3 >= len(days) or days[t][:7] != m:
        return []
    return [t - i for i in (16, 10, 4, -2)]


def historical(bars, days, etf):
    price = {d: b[1] for d, b in bars.items() if b[1] and (not etf or ok(b))}
    moves = [(d, v) for d, v in price.items() if d < "2014-02"]
    jumps = [
        [q, d, w / v - 1]
        for (q, v), (d, w) in itertools.pairwise(moves)
        if abs(w / v - 1) > 0.15
    ]
    report = {"first": min(price), "large_moves": jumps}
    for cal, ds in [("planned", days), ("tape", sorted(price))]:
        rows = {}
        for y in range(2002, 2014):
            for j in range(1, 13):
                m = f"{y}-{j:02d}"
                pts = [ds[i] for i in positions(m, ds)]
                if not pts or any(d not in price for d in pts):
                    continue
                vals = np.array([price[d] for d in pts])
                gains = vals[1:] / vals[:-1] - 1
                rows[m] = {
                    "days": pts,
                    "gross": ratios(gains),
                    "span": (
                        datetime.fromisoformat(pts[-1]) - datetime.fromisoformat(pts[0])
                    ).days,
                }
        z = np.array([r["gross"] for r in rows.values()])
        report[cal] = {
            "n": len(z),
            "bp": avg(z),
            "max_span": max(r["span"] for r in rows.values()),
            "rows": rows,
        }
        if etf:
            report[cal].update(
                net_bp=avg([ratios(net(r[:3])) for r in z]),
                net_vs_gross=avg(z[:, 3:] + (net(z[:, 2]) - z[:, 2])[:, None]),
            )
    return report


def attribution(ds, quotes, etf):
    rows = {}
    for m in MONTHS:
        pts = positions(m, ds)
        if not all(ds[j] in quotes for i in pts for j in [i, i + 1]):
            continue
        a = np.array([quotes[ds[i]][1] for i in pts])
        b = np.array([quotes[ds[i + 1]][0] for i in pts])
        cc = a[1:] / a[:-1] - 1
        oc = a[1:] / b[:-1] - 1
        oo = b[1:] / b[:-1] - 1
        raw = np.array([ratios(z) for z in (cc, oc, oo)])
        paid = np.array([ratios(net(z)) for z in (cc, oc, oo)]) if etf else raw
        rows[m] = {
            "gross": raw.tolist(),
            "paid": paid.tolist(),
            "gaps": (b / a - 1).tolist(),
        }
    gross, paid = [
        np.mean([v[k] for v in rows.values()], axis=0) * 1e4 for k in ["gross", "paid"]
    ]
    return {
        "n": len(rows),
        "gaps": avg([v["gaps"] for v in rows.values()]),
        "gross": gross.tolist(),
        "both": paid.tolist(),
        "entry_bp": (paid[1] - paid[0]).tolist(),
        "exit_bp": (paid[2] - paid[1]).tolist(),
        "rows": rows,
    }


def main():
    db = read("markets.json.gz")
    extra = read("india.json.gz")
    cal = read("calendar.json.gz")["days"]
    result = {}
    old = {}
    for k, (name, _, c) in MARKETS.items():
        t = db[name]
        bars = clean(k, t)[0]
        ds = cal[c]
        if k == "IN":
            ds = sorted(
                set(ds) | {d for d, z in t["bars"].items() if z[4] and z[4] > 0}
            )
            old[name] = historical(t["bars"], ds, True)
            for symbol, u in extra.items():
                q = u["bars"]
                old[symbol] = historical(q, ds, False)
                result[symbol] = attribution(
                    ds, {d: z for d, z in q.items() if all(z) and min(z) > 0}, False
                )
        result[k] = attribution(
            ds, {d: [z[0] * z[5] / z[1], z[5]] for d, z in bars.items() if ok(z)}, True
        )
    # Direct replay of the 12x154 means and block-free HAC from saved fills.
    cases = read("windows.json.gz")["results"]
    same = []
    for k, data in cases.items():
        s = np.array([[t["n"] for t in g] for g in data["main"]])
        same.append([ratios(x) for x in s])
    panel = np.mean(same, axis=0)
    obj = {
        "old": old,
        "attribution": result,
        "symmetric": {"bp": avg(panel), "t": hac(panel).tolist()},
    }
    write("checks", obj)
    for k, s in old.items():
        print(k, s["first"], s["large_moves"][:5])
        for tag in ["planned", "tape"]:
            r = s[tag]
            print(
                tag,
                r["n"],
                np.round(r["bp"], 2),
                r["max_span"],
                np.round(r.get("net_vs_gross", []), 2),
            )
    for k in ["CN", "IN", "^NSEI", "^BSESN"]:
        s = result[k]
        print(k, s["n"], np.round(s["gaps"], 2), np.round(s["both"], 2))
    print(obj["symmetric"])


if __name__ == "__main__":
    if len(sys.argv) > 1:
        archive(sys.argv[1])
    main()
