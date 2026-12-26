"""Independent replay of the cash math and additional quote quality checks."""

import csv
import gzip
import hashlib
import json
import sys
from collections import defaultdict
from datetime import date, datetime
from decimal import ROUND_HALF_UP, Decimal
from pathlib import Path
from statistics import mean

HERE = Path(__file__).resolve().parent
REPO = HERE.parent / "short-term-repo-2026-12-25"
TIMES = {"10": "11:30", "13": "14:00", "14": "15:00", "15": "16:00"}
FIXED = [m + t for m in "HS" for t in ["10", "13", "14"]]


def read(file):
    return json.loads(gzip.decompress(file.read_bytes()))


def archive(folder):
    doc = {}
    for m, c in zip("HS", ["sh204001", "sz131810"], strict=True):
        for n in [15, 60]:
            sina = n == 15
            raw = (folder / (f"{c}_15" if sina else f"{c}_60qq")).read_bytes()
            payload = json.loads(raw)
            if sina:
                url = f"https://money.finance.sina.com.cn/quotes_service/api/json_v2.php/CN_MarketData.getKLineData?symbol={c}&scale=15&ma=no&datalen=5000"
                rows = [
                    [r[f] for f in ["day", "open", "close", "high", "low", "volume"]]
                    for r in payload
                ]
            else:
                url = f"https://ifzq.gtimg.cn/appstock/app/kline/mkline?param={c},m60,,5000"
                rows = [
                    [
                        datetime.strptime(r[0], "%Y%m%d%H%M").strftime(
                            "%Y-%m-%d %H:%M:%S"
                        ),
                        *r[1:6],
                    ]
                    for r in payload["data"][c]["m60"]
                ]
            doc[m + str(n)] = {
                "url": url,
                "sha": hashlib.sha256(raw).hexdigest(),
                "rows": [r for r in rows if r[0][:10] <= "2026-12-22"],
            }
    (HERE / "extra.json.gz").write_bytes(
        gzip.compress(json.dumps(doc, separators=(",", ":")).encode(), mtime=0)
    )


def group(v):
    out = defaultdict(dict)
    for stamp, *fields in v["rows"]:
        d, h = stamp.split()
        assert h[:5] not in out[d]
        out[d][h[:5]] = list(map(Decimal, fields))
    return dict(out)


def read_csv(name):
    with gzip.open(HERE / name, "rt") as f:
        return list(csv.DictReader(f))


def money(rate, span, amount=100000):
    value = Decimal(amount) * rate * span / 365
    return int(value.quantize(Decimal(1), rounding=ROUND_HALF_UP)) - amount // 1000


def valid(d, bars, n):
    for m in "HS":
        g = bars[m].get(d, {})
        if len(g) != (5 if n == 60 else 270 // n):
            return False
        if not all(
            v > 0 and 0 <= l <= min(o, c) <= max(o, c) <= h
            for o, c, h, l, v in g.values()
        ):
            return False
    return True


def replay(raw, em, ledger, cb):
    dates = sorted(em["H"])
    excluded = {}
    for i, d in enumerate(dates[:-2]):
        if d < "2022-11-14":
            continue
        assert valid(d, raw, 60)
        for m in "HS":
            z = raw[m][d]
            obs = [
                z["10:30"][0],
                max(v[2] for v in z.values()),
                min(v[3] for v in z.values()),
            ]
            for j, k in enumerate(["open", "high", "low"]):
                if obs[j] != em[m][d][j]:
                    excluded.setdefault(d, []).append(
                        [m, k, str(obs[j]), str(em[m][d][j])]
                    )
    assert [r["day"] for r in ledger] == [
        d for d in dates[:-2] if d >= "2022-11-14" and d not in excluded
    ]
    for r in ledger + cb:
        d = r["day"]
        i = dates.index(d)
        u, w = dates[i + 1 : i + 3]
        assert r["usable"] == u and r["withdraw"] == w
        span = (date.fromisoformat(w) - date.fromisoformat(u)).days
        assert int(r["span"]) == span
        quotes = {m + t: raw[m][d][slot][0] for m in "HS" for t, slot in TIMES.items()}
        for t, when in [("13", "11:30"), ("15", "14:00")]:
            choice = max("HS", key=lambda m: raw[m][d][when][1]) + t
            quotes["X" + t] = quotes[choice]
            if "principal" not in r:
                assert r["X" + t] == choice
        for k, val in quotes.items():
            assert int(r[k + "_cents"]) == money(
                val, span, int(Decimal(r.get("principal", 100000)))
            )
            if "principal" not in r:
                assert int(r[k + "_ticks"]) == val * 1000
    return excluded


def spread(g, one, two):
    delta = sum(int(r[one + "_cents"]) - int(r[two + "_cents"]) for r in g)
    return {
        "n": len(g),
        "gain": delta / 100,
        "bp": delta * 0.365 / sum(int(r["span"]) for r in g),
    }


def compare(bars, raw, g, n):
    """Use printed end labels and match the same daily calendars."""
    take = [r for r in g if valid(r["day"], bars, n)]
    assert take
    result = {"n": len(take), "start": take[0]["day"], "end": take[-1]["day"]}
    if n == 60:
        for m in "HS":
            result[m + "different"] = {
                t: sum(
                    raw[m][r["day"]][slot][0]
                    != bars[m][r["day"]]["15:30" if t == "15" else slot][0]
                    for r in take
                )
                for t, slot in TIMES.items()
            }
    for k in FIXED:
        m = k[0]
        key = k[1:]
        begin = {"10": 630, "13": 780, "14": 840}[key]

        def tag(i):
            return f"{i // 60:02d}:{i % 60:02d}"

        def diff(r, mode, m=m, key=key, begin=begin, tag=tag):
            z = bars[m][r["day"]]
            if n == 60:
                x, y = z[TIMES[key]][0], z["15:30"][0]
            elif mode == "bound":
                x, y = z[tag(begin + n)][3], z[tag(900 + n)][2]
            elif mode == "delay":
                x, y = z[tag(begin + 2 * n)][0], z[tag(900 + min(30, 2 * n))][0]
            else:
                x, y = z[tag(begin + n)][0], z[tag(900 + n)][0]
            span = int(r["span"])
            return money(x, span) - money(y, span)

        result[k] = {
            mode: sum(diff(r, mode) for r in take)
            * 0.365
            / sum(int(r["span"]) for r in take)
            for mode in (["first"] if n == 60 else ["first", "delay", "bound"])
        }
    return result


def check():
    q = read(HERE / "bars.json.gz")
    ext = read(HERE / "extra.json.gz")
    em = read(REPO / "rates.json.gz")
    daily = {
        m: {
            r[0]: [Decimal(r[i]) for i in [1, 3, 4]]
            for r in em["em_" + m + "1"]["rows"]
        }
        for m in "HS"
    }
    raw = {m: group(q[m + "60"]) for m in "HS"}
    ledger = read_csv("ledger.csv.gz")
    cb = read_csv("overlay.csv.gz")
    s = json.loads((HERE / "results.json").read_text())
    out = {"excluded": replay(raw, daily, ledger, cb)}
    for k, r in s["strategies"].items():
        assert abs(sum(int(v[k + "_cents"]) for v in ledger) / 100 - r["gain"]) < 0.001
        assert abs(sum(int(v[k + "_cents"]) for v in cb) / 100 - r["cb"]) < 0.001
    for n in [5, 15, 30, 60]:
        bars = {m: group((q if n in [5, 30] else ext)[m + str(n)]) for m in "HS"}
        out[str(n)] = compare(bars, raw, ledger, n)
        if n == 30:
            mismatches = []
            for r in ledger:
                d = r["day"]
                if not valid(d, bars, 30):
                    continue
                for m in "HS":
                    rows = list(bars[m][d].values())
                    for i, tag in enumerate(raw[m][d]):
                        w = rows[2 * i : 2 * i + 2]
                        values = [
                            w[0][0],
                            w[-1][1],
                            max(v[2] for v in w),
                            min(v[3] for v in w),
                            sum(v[4] for v in w),
                        ]
                        for field, x, y in zip(
                            ["open", "close", "high", "low", "volume"],
                            values,
                            raw[m][d][tag],
                            strict=True,
                        ):
                            if x != y:
                                mismatches.append([d, m, tag, field, str(x), str(y)])
            out["mismatch30"] = mismatches
            out["clean30"] = compare(
                bars,
                raw,
                [r for r in ledger if r["day"] not in {a[0] for a in mismatches}],
                30,
            )
    out["fixed"] = {}
    for k in FIXED:
        ref = k[0] + "15"
        a = s["tests"][k][ref]
        assert abs(spread(ledger, k, ref)["bp"] - a["bp"]) < 1e-10
        for n in (5, 30):
            assert abs(out[str(n)][k]["delay"] - a["delay" + str(n)]) < 1e-10
        out["fixed"][k] = {
            "one": spread([r for r in ledger if r["span"] == "1"], k, ref),
            "short": spread([r for r in ledger if int(r["span"]) <= 3], k, ref),
            "per_order": mean(
                (int(r[k + "_cents"]) - int(r[ref + "_cents"])) / 100 for r in ledger
            ),
            "cb_year": {
                y: spread([r for r in cb if r["day"].startswith(y)], k, ref)["gain"]
                for y in sorted({r["day"][:4] for r in cb})
            },
        }
    out["midday"] = {
        k: {
            year: spread(
                [r for r in ledger if r["day"].startswith(year)], k[0] + "13", k
            )
            for year in ["", "2022", "2023", "2024", "2025", "2026"]
        }
        for k in FIXED
        if k[1:] != "13"
    }
    (HERE / "verify.json").write_text(json.dumps(out, indent=2, allow_nan=False) + "\n")


if __name__ == "__main__":
    if len(sys.argv) > 1:
        archive(Path(sys.argv[1]))
    check()
