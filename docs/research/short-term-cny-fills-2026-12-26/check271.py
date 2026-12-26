"""Independent cash-flow check and ETF attribution for L-271."""

import csv
import gzip
import json
from datetime import date
from decimal import ROUND_HALF_UP
from decimal import Decimal as D
from pathlib import Path
from statistics import mean

ROOT = Path(__file__).resolve().parent
LAB = ROOT.parent


def read(path):
    return json.loads(
        gzip.decompress(path.read_bytes())
        if path.suffix == ".gz"
        else path.read_bytes()
    )


def compute(prices):
    a, b, c, d = prices
    gross = (c - a) * 200 - (d - b) * 300
    fee = (
        sum(
            (D(k) * D(str(p)) / 10000).quantize(D(".01"), rounding=ROUND_HALF_UP)
            for p, k in zip(prices, [200, 300, 200, 300], strict=True)
        )
        + 400
    )
    return (
        round(gross, 2),
        round(gross - float(fee), 2),
        round(gross - 2 * float(fee), 2),
    )


def independent(keys, data, daily):
    columns = []
    for j, key in enumerate(keys):
        code, day = key.split("-")
        lo, hi, op = daily[key]
        rows = data[code + "-15"][day]
        if not rows or code in ("IC1906", "IF1906"):
            columns.append(
                {
                    "daily": op,
                    "wideLow": hi if j in (0, 3) else lo,
                    "wideHigh": lo if j in (0, 3) else hi,
                }
            )
            continue
        first = [r for r in rows if r[0][11:] <= "09:45:00" and int(r[5])]
        sec = next(r for r in rows if r[0][11:] == "10:00:00")
        opening = float(first[0][1])
        delayed = float(sec[1])
        mx = max(float(r[2]) for r in first)
        mn = min(float(r[3]) for r in first)
        upper = hi if hi != max(float(r[2]) for r in rows) else max(op, mx)
        lower = lo if lo != min(float(r[3]) for r in rows) else min(op, mn)
        buy = j in (0, 3)
        columns.append(
            {
                "daily": op,
                "feed": opening,
                "end15": float(first[-1][4]),
                "second": delayed,
                "end30": float(sec[4]),
                "lateIC": delayed if code.startswith("IC") else opening,
                "lateIF": delayed if code.startswith("IF") else opening,
                "worst": mx if buy else mn,
                "best": mn if buy else mx,
                "wideLow": upper if buy else lower,
                "wideHigh": lower if buy else upper,
            }
        )
    out = {
        key: compute([c[key] for c in columns])
        for key in set.intersection(*[set(c) for c in columns])
    }
    if "worst" in out:
        out["oneBad"] = min(
            (
                compute(
                    [
                        c["worst" if i in (a, b) else "daily"]
                        for i, c in enumerate(columns)
                    ]
                )
                for a in [0, 1]
                for b in [2, 3]
            ),
            key=lambda r: r[1],
        )
    return out


def fund(code, start, end, time, j, tape, divs):
    px = []
    for day in (start, end):
        o, h, l, c, v, amt = tape[code][day][time]
        if not (
            v > 0
            and 0 < l <= min(o, c) <= max(o, c) <= h
            and (l - 1) * v <= 10 * amt <= (h + 1) * v
        ):
            return None
        px.append((o, h, l, c)[j])
    payout = sum(
        r["per10"] * 100 for r in divs[code]["dividends"] if start < r["ex"] <= end
    )
    return (px[1] + payout) / px[0] - 1


def explain(y, tape, divs):
    w = y["windows"]["cny"]
    start, end = [
        date.fromisoformat(w["keys"][i].split("-")[1]).isoformat() for i in (0, 2)
    ]
    result = {}
    for mode, t, j in [
        ("end15", "09:45", 3),
        ("second", "09:46", 0),
        ("end30", "10:00", 3),
    ]:
        x, z = [
            fund(code, start, end, t, j, tape, divs) for code in ("510500", "510300")
        ]
        obj = {"etf500": x, "etf300": z}
        if x is not None and z is not None:
            obj["spread"] = x - z
            if w["valid"]:
                trade = w["variants"][mode]
                a, b, c, d = trade["prices"]
                ic = a * 20
                fu = b * 30
                obj["style"] = ic * (x - z)
                obj["residual"] = ic * (c / a - d / b - x + z)
                obj["sizing"] = (ic - fu) * (d / b - 1)
                obj["cost"] = trade["net"] - trade["gross"]
                obj["net"] = trade["net"]
                assert (
                    abs(
                        sum(obj[k] for k in ["style", "residual", "sizing", "cost"])
                        - obj["net"]
                    )
                    < 1e-6
                )
        result[mode] = obj
    return result


def verify():
    src = read(ROOT / "results.json")
    data = read(ROOT / "bars.json.gz")
    tape = read(LAB / "short-term-cny-minute-2026-12-25/minute.json.gz")
    divs = read(LAB / "etf-adjust-audit-2026-11-30/inputs-raw.json.gz")["fhsp"]
    with gzip.open(
        LAB / "short-term-futures-basis-2026-12-26/contracts.csv.gz", "rt"
    ) as f:
        daily = {
            r["code"] + "-" + r["day"]: tuple(
                float(r[k]) for k in ("low", "high", "open")
            )
            for r in csv.DictReader(f)
        }
    dailies = read(LAB / "short-term-cny-spread-2026-12-26/results.json")["runs"][
        "open"
    ]["rows"]
    checked = 0
    pairs = {}
    for y, orig in zip(src["rows"], dailies, strict=True):
        assert orig["year"] == y["year"]
        for tag, w in y["windows"].items():
            a, b = orig["windows"][tag]["legs"]
            keys = [
                leg["contract"] + "-" + leg[f]
                for f in ["start", "end"]
                for leg in [a, b]
            ]
            assert keys == w["keys"]
            ref = independent(keys, data, daily)
            assert ref.keys() == w["variants"].keys()
            for k, m in w["variants"].items():
                assert ref[k] == (m["gross"], m["net"], m["double"]), (
                    keys,
                    k,
                    ref[k],
                    m,
                )
                checked += 1
        pairs[y["year"]] = explain(y, tape, divs)
    volume = {}
    for y in src["rows"]:
        for key in y["windows"]["cny"]["keys"]:
            q = src["contracts"][key]
            if q["status"] != "ok":
                continue
            code, day = key.split("-")
            alt = [
                r
                for r in data[code + "-30"][day]
                if r[0][11:] <= "10:00:00" and int(r[5])
            ]
            assert alt and alt[-1][0].endswith("10:00:00")
            nums = [
                float(alt[0][1]),
                max(float(t[2]) for t in alt),
                min(float(t[3]) for t in alt),
                float(alt[-1][4]),
            ]
            volume[key] = {
                "ohlc": [round(n * 10) for n in nums] == q["half"][:4],
                "volume": sum(int(t[5]) for t in alt) == q["half"][4],
            }
            assert all(volume[key].values()) == q["match30"]
    return {"runs": checked, "etf": pairs, "bars30": volume}


if __name__ == "__main__":
    audit = verify()
    (ROOT / "check.json").write_text(
        json.dumps(audit, indent=1, allow_nan=False) + "\n"
    )
    print(
        audit["runs"],
        len(audit["bars30"]),
        sum(r["ohlc"] for r in audit["bars30"].values()),
    )
    for k in ["end15", "second", "end30"]:
        pairs = [z[k] for z in audit["etf"].values() if "net" in z[k]]
        print(k, len(pairs), {j: round(mean(v[j] for v in pairs), 4) for j in pairs[0]})
    print(
        {
            d: round(100 * a["second"]["spread"], 2)
            if "spread" in a["second"]
            else None
            for d, a in audit["etf"].items()
        }
    )
