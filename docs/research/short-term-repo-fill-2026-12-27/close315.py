"""L-315. Store rates as integers in 0.001 percentage points and net cash in cents."""

import csv
import gzip
import json
import sys
from decimal import Decimal
from hashlib import sha256
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
CLOCK = HERE.parent / "short-term-repo-clock-2026-12-26"
CODES = {"H": "sh204001", "S": "sz131810"}
NEW = {f"2026-12-{d}": n for d, n in zip(range(21, 26), [1, 1, 1, 3, 1])}
POINTS = [780, 885, 895, 900, 905, 915]


def tick(s):
    x = Decimal(s) * 1000
    assert x == int(x)
    return int(x)


def stamp(time):
    return int(time[:2]) * 60 + int(time.replace(":", "")[2:4])


def parse_sina(rows):
    out = {}
    for stampstr, o, c, h, l, v in rows:
        day, tm = stampstr.split()
        key = stamp(tm)
        z = out.setdefault(day, {})
        assert key not in z
        z[key] = [tick(i) for i in [o, c, h, l]] + [int(v)]
    return out


def archive(folder):
    data = {}
    for m, sym in CODES.items():
        sec = ("1." if m == "H" else "0.") + sym[2:]
        urls = {
            "trend": "https://push2his.eastmoney.com/api/qt/stock/trends2/get?secid="
            + sec
            + "&fields1=f1,f2,f3,f4,f5,f6,f7,f8&fields2=f51,f52,f53,f54,f55,f56,f57,f58&ndays=5&iscr=0",
            "day": "https://web.ifzq.gtimg.cn/appstock/app/day/query?code=" + sym,
            "5": "https://money.finance.sina.com.cn/quotes_service/api/json_v2.php/CN_MarketData.getKLineData?symbol="
            + sym
            + "&scale=5&ma=no&datalen=5000",
        }
        raw = {k: (folder / (sym + k)).read_bytes() for k in urls}
        out = {
            "urls": urls,
            "sha256": {k: sha256(v).hexdigest() for k, v in raw.items()},
        }
        out["em"] = json.loads(raw["trend"])["data"]["trends"]
        out["qq"] = {
            x["date"]: x["data"] for x in json.loads(raw["day"])["data"][sym]["data"]
        }
        out["sina"] = [
            [r[k] for k in ["day", "open", "close", "high", "low", "volume"]]
            for r in json.loads(raw["5"])
            if r["day"][:10] in NEW
        ]
        data[m] = out
    (HERE / "minutes.json.gz").write_bytes(
        gzip.compress(json.dumps(data).encode(), mtime=0)
    )


def net(q, n):
    if q <= 0 or n < 1:
        raise ValueError((q, n))
    return (q * 100000 * n + 182500) // 365000 - 100


def trade(rows, n):
    def get(t, col=0):
        o, c, h, l, v = r = rows[t + 5]
        assert 0 < l <= min(o, c) <= max(o, c) <= h and v > 0
        return r[col]

    def leg(t, col=0):
        return net(get(t, col), n)

    b = leg(885) - leg(895)
    d = leg(895) - leg(905)
    a = leg(905) - leg(915)
    return {
        "n": n,
        "B": b,
        "D": d,
        "A": a,
        "J": d - (b + a) / 2,
        "early": leg(895),
        "late": leg(905),
        "noon": leg(780) - leg(900),
        "noon_low": leg(780, 3) - leg(900, 2),
        "delayed": leg(900) - leg(910),
        "slip": net(get(895) - 20, n) - leg(905),
        "low": leg(895, 3) - leg(905, 2),
        "rates": [get(t) for t in POINTS],
    }


def bp(x, n):
    return float(np.sum(x) * 0.365 / np.sum(n))


def blocks(n):
    start = np.random.default_rng(315).integers(0, n, (49999, (n + 4) // 5))
    return (start[:, :, None] + np.arange(5)).reshape(len(start), -1)[:, :n] % n


def stats(x, n, idx):
    r = bp(x, n)
    e = 0.365 * x - r * n
    v = e @ e + 2 * sum((1 - k / 5) * (e[k:] @ e[:-k]) for k in range(1, 5))
    sample = 0.365 * x[idx].sum(axis=1) / n[idx].sum(axis=1)
    return {
        "bp": r,
        "yuan": float(x.sum() / 100),
        "t": float(r * n.sum() / np.sqrt(v)),
        "p": float((1 + np.count_nonzero(sample - r >= r)) / (1 + len(idx))),
        "interval": np.quantile(sample, [0.025, 0.975]).tolist(),
    }


def summary(days, idx):
    x = {
        k: np.array([r[k] for r in days.values()])
        for k in next(iter(days.values()))
        if k != "rates"
    }
    n, d = x["n"], x["D"]
    res = {k: stats(x[k], n, idx) for k in ("D", "J")}
    stress = {k: bp(x[k], n) for k in ("delayed", "slip", "low")}
    for k, sel in [
        ("trim", np.argsort(-d, kind="stable")[5:]),
        ("short", n <= 3),
        ("first", slice(None, len(d) // 2)),
        ("second", slice(len(d) // 2, None)),
    ]:
        stress[k] = bp(d[sel], n[sel])
    return dict(
        **res,
        count=len(d),
        span=int(n.sum()),
        stress=stress,
        signs=[int((np.sign(d) == s).sum()) for s in [1, 0, -1]],
        extra={k: bp(x[k], n) for k in ("B", "A", "noon", "noon_low")},
        p=max(res["D"]["p"], res["J"]["p"]),
    )


def adjust(summary):
    floor = 0
    for i, row in enumerate(sorted(summary.values(), key=lambda r: r["p"])):
        floor = min(1, max(floor, (len(summary) - i) * row["p"]))
        row["holm"] = floor
        row["watch"] = bool(
            row["count"] >= 80
            and row["D"]["bp"] >= 3
            and min(row[k]["t"] for k in ("D", "J")) >= 3
            and floor <= 0.05
            and min(row["stress"].values()) > 0
        )


def diff(z, qq, n, a, b):
    def delta(h, i, j):
        l, r = z[a + h][i], z[b + h][j]
        if l is None or r is None:
            return None
        return net(l, n) - net(r, n)

    return {
        "opens": [delta(h, 0, 0) for h in range(1, 6)],
        "closes": [delta(h, 1, 1) for h in range(1, 6)],
        "qq": [net(qq[a + h], n) - net(qq[b + h], n) for h in range(1, 6)],
        "stress": delta(1, 3, 2),
    }


def minute_check(data, past):
    em = {}
    for line in data["em"]:
        ts, o, c, h, l, v, *_ = line.split(",")
        d, tm = ts.split()
        em.setdefault(d, {})[stamp(tm)] = [
            tick(q) if tick(q) > 0 else None for q in [o, c, h, l]
        ] + [int(v)]
    new = parse_sina(data["sina"])
    results = {}
    for d, n in NEW.items():
        z = em[d]
        qq = {
            stamp(s.split()[0]): tick(s.split()[1])
            for s in data["qq"][d.replace("-", "")]
        }
        bars = new[d]
        assert len(z) == 271 and len(qq) == 272 and len(bars) == 54
        ok = [0] * 4
        valid = [0] * 4
        # Only the afternoon. No opening auction / lunch boundary ambiguity.
        for t in range(785, 931, 5):
            r = [z[i] for i in range(t - 4, t + 1)]
            assert all(v[4] > 0 and v[3] <= v[1] <= v[2] for v in r)
            for j, val in enumerate(
                [r[0][0], r[-1][1], max(v[2] for v in r), min(v[3] for v in r)]
            ):
                if val is not None:
                    valid[j] += 1
                    ok[j] += int(val == bars[t][j])

        results[d] = {
            "sina": trade(bars, n),
            "same_old": (bars == past[d]) if d in past else None,
            "zero": sum(not v[0] for v in z.values()),
            "ok": ok,
            "valid": valid,
            "same_close": sum(z[t][1] == qq[t] for t in z),
            "D": diff(z, qq, n, 895, 905),
            "noon": diff(z, qq, n, 780, 900),
        }
    return results


def main():
    def load(path):
        return json.loads(gzip.decompress(path.read_bytes()))

    data = load(HERE / "minutes.json.gz")
    bars = load(CLOCK / "bars.json.gz")
    with gzip.open(CLOCK / "panel.csv.gz", "rt") as f:
        base = {
            r["day"]: int(r["span"]) for r in csv.DictReader(f) if r["both5"] == "True"
        }
    assert len(base) == 89 and min(base) == "2026-08-12" and max(base) == "2026-12-22"
    idx = blocks(len(base))
    results = {"summary": {}, "days": {}, "minutes": {}}
    for m in CODES:
        past = parse_sina(bars[m + "5"]["rows"])
        assert set(base) == {d for d, x in past.items() if len(x) == 54}
        days = {d: trade(past[d], n) for d, n in base.items()}
        results["summary"][m] = summary(days, idx)
        results["days"][m] = days
        results["minutes"][m] = minute_check(data[m], past)
    adjust(results["summary"])
    (HERE / "results.json").write_text(
        json.dumps(results, indent=2, allow_nan=False) + "\n"
    )


if __name__ == "__main__":
    if len(sys.argv) > 1:
        archive(Path(sys.argv[1]))
    main()
