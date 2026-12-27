"""On matched PA orders change just the sale, repurchase, or both prints."""

from collections import Counter

import numpy as np

from path284 import HERE, NEW, UNIT, m, trade

SCALES = (60, 15, 5)


def labels(scale):
    return [
        f"{v // 60:02d}:{v % 60:02d}"
        for start in (570, 780)
        for v in range(start + scale, start + 121, scale)
    ]


def inspect(r, scale, rows):
    out = {
        key: r[key]
        for key in ("id", "day", "code", "net", "flag", "n", "open", "close")
    }
    out["minutes"] = scale
    if not rows:
        return dict(out, status="absent")
    want = labels(scale)
    unit = 10 if r["code"].startswith("11") else 1
    bars = {z[0]: z for z in rows if z[0] in want}
    ratio = sum(z[-1] for z in rows) * unit / r["vol"]
    out.update(ratio=ratio, extra=len(rows) - len(bars))
    flags = []
    if list(bars) != want or len(bars) != sum(z[0] in want for z in rows):
        flags.append("incomplete")
    if want[0] in bars and abs(m.mill(bars[want[0]][1]) - r["open"]) > 1:
        flags.append("price")
    if abs(ratio - 1) > 0.03000000001:
        flags.append("volume")
    for key in (want[0], want[1], want[-1]):
        if key in bars:
            _, o, h, l, c, v = bars[key]
            if v <= 0 or not 0 < l <= min(o, c) <= max(o, c) <= h:
                flags.append("invalid")
                break
    if flags:
        return dict(out, status=flags[0], flags=flags)
    first, second, last = (bars[t] for t in (want[0], want[1], want[-1]))
    a = m.mill(second[1])
    b = m.mill(last[1])
    out.update(
        status="ok",
        late=a,
        early=b,
        start_fraction=r["n"] / (first[-1] * unit),
        end_fraction=r["n"] / (last[-1] * unit),
    )
    for label, o, c in [("sale", a, r["close"]), ("buy", r["open"], b), ("both", a, b)]:
        flag, value, _ = trade(r, r["before"], o, c)
        out[label] = value / UNIT
        out[label + "_status"] = flag
        out[label + "_stale"] = flag == "blocked" and r["end"] != r["mark"]
    return out


def sumup(rows):
    totals = {"n": len(rows), "days": len({x["day"] for x in rows})}
    for key in ["net", "sale", "buy", "both"]:
        z = Counter()
        for x in rows:
            z[x["day"]] += x[key]
        v = sum(z.values())
        totals[key] = v
        totals[key + "_ex5"] = (
            v - sum(a for _, a in z.most_common(5)) if len(z) > 5 else None
        )
    return totals


def interval(rows):
    # Resample calendar months including zeros, rescale to the original span.
    idx = (
        (np.random.default_rng(284).integers(68, size=(19999, 17, 1)) + np.arange(4))
        % 68
    ).reshape(19999, 68)
    vec = np.zeros((68, 3))
    for x in rows:
        month = (int(x["day"][:4]) - 2018) * 12 + int(x["day"][5:7]) - 2
        vec[month] += [x[k] - x["net"] for k in ["sale", "buy", "both"]]
    sums = vec[idx].sum(axis=1)
    return dict(
        zip(
            ["sale", "buy", "both"],
            np.quantile(sums, [0.025, 0.975], axis=0).T.tolist(),
            strict=True,
        )
    )


def summarize(data):
    t = [x for x in data if x["status"] == "ok"]
    z = {
        "status": dict(Counter(x["status"] for x in data)),
        "flags": dict(Counter(f for x in data for f in x.get("flags", []))),
        "total": sumup(t),
        "other": sum(x["net"] for x in data if x["status"] != "ok"),
    }
    if not t:
        return z
    z["bands"] = interval(t)
    z["ranges"] = {
        key: np.quantile([x[key] for x in t], [0, 0.5, 1]).tolist()
        for key in ["start_fraction", "end_fraction", "ratio"]
    }
    z["by_status"] = {
        key: dict(Counter(x[key + "_status"] for x in t))
        for key in ["sale", "buy", "both"]
    }
    z["stale"] = sum(x[k + "_stale"] for x in t for k in ["sale", "buy", "both"])
    for name in ["new", "old", "sh", "sz"]:
        z[name] = sumup(
            [
                x
                for x in t
                if (
                    (x["day"] >= NEW) == (name == "new")
                    if name in ("new", "old")
                    else x["code"].startswith("11") == (name == "sh")
                )
            ]
        )
    return z


def main():
    base = m.read(HERE / "base.json.gz")
    vendor = m.read(HERE / "bars.json.gz")
    assert len(vendor) == 402
    tables = {}
    results = {}
    shared = {x["id"] for x in base}
    for scale in SCALES:
        data = [
            inspect(r, scale, vendor[str(scale) + "-" + r["code"]]["days"][r["day"]])
            for r in base
        ]
        tables[str(scale)] = data
        shared &= {x["id"] for x in data if x["status"] == "ok"}
        z = summarize(data)
        results[str(scale)] = z
        print(scale, z["status"], z["total"], z.get("new"), z.get("ranges"))
    results["shared"] = {
        k: sumup([x for x in table if x["id"] in shared]) for k, table in tables.items()
    }
    print(results["shared"])
    m.write(HERE / "trades.json.gz", tables)
    m.write(HERE / "summary.json", results)


if __name__ == "__main__":
    main()
