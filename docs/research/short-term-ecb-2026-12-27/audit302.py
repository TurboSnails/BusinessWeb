"""Independent workbook parsing, DST rules, matching and cash-flow verification."""

import gzip
import hashlib
import json
from datetime import date, timedelta
from pathlib import Path
from statistics import fmean
from xml.etree import ElementTree as ET
from zipfile import ZipFile

import numpy as np

ROOT = Path(__file__).resolve().parent
INPUT = ROOT.parent / "short-term-bond-end-2026-12-25" / "data"
TABS = {"open": 2, "close": 4}
FILE = Path("/tmp/bw302/ecb.xlsx")


def xml():
    assert (
        hashlib.sha256(FILE.read_bytes()).hexdigest()
        == "f417fb861a305e3cbb871a7571c4899ba6bca003d9e087024d2f3f0744426cef"
    )
    with ZipFile(FILE) as wb:
        ss = [
            "".join(n.itertext())
            for n in ET.fromstring(wb.read("xl/sharedStrings.xml"))
        ]
        result = {}
        for stage, i in TABS.items():
            sheet = ET.fromstring(wb.read(f"xl/worksheets/sheet{i}.xml"))
            records = {}
            for r in sheet.findall(".//{*}row"):
                n = r.get("r")
                if n == "1":
                    continue
                cells = {v.get("r"): v for v in r.findall("{*}c")}
                a = cells.get("A" + n)
                if a is None or a.findtext("{*}v") is None:
                    continue
                raw = int(a.findtext("{*}v"))
                if a.get("t") == "s":
                    day, month, year = map(int, ss[raw].split("/"))
                    when = date(year, month, day)
                else:
                    when = date(1899, 12, 30) + timedelta(days=raw)
                if when.year >= 2003:
                    records[str(when)] = [
                        float(cells[j + n].findtext("{*}v")) for j in ("F", "AP")
                    ]
            result[stage] = records
    return result


def lead(d, stage):
    y = d.year

    def sunday(month, n):
        first = date(y, month, 1)
        return first + timedelta(days=(6 - first.weekday()) % 7 + 7 * (n - 1))

    def last(month):
        z = date(y, month + 1, 1) - timedelta(days=1)
        return z - timedelta(days=(1 + z.weekday()) % 7)

    eu = last(3) <= d < last(10)
    us = (
        (sunday(3, 2) <= d < sunday(11, 1))
        if y >= 2007
        else sunday(4, 1) <= d < last(10)
    )
    new = d >= date(2022, 7, 1)
    end = (880 if new else 850) if stage == "open" else (965 if new else 950)
    return (570 if stage == "open" else 780) - end + 60 * (6 + eu - us)


def load(name):
    return json.loads(gzip.decompress((INPUT / (name + ".json.gz")).read_bytes()))


def run():
    events = json.loads((ROOT / "events.json").read_text())
    summary = json.loads((ROOT / "results.json").read_text())
    raw = xml()
    traded = json.loads(gzip.decompress((ROOT / "trades.json.gz").read_bytes()))
    days = [t for t in load("calendar")["days"]["XNYS"] if t <= "2025-10-31"]
    signals = {}
    for stage, records in raw.items():
        assert list(events[stage]) == list(records)
        signals[stage] = {}
        for t, values in records.items():
            e = events[stage][t]
            assert e["rate"] == values[0] and e["stock"] == values[1]
            minutes = lead(date.fromisoformat(t), stage)
            assert minutes == e["minutes"]
            if (
                t not in days
                or t == "2008-10-08"
                or minutes < (15 if stage == "open" else 30)
                or not all(round(v, 8) for v in values)
            ):
                continue
            signals[stage][t] = "".join("+" if v > 0 else "-" for v in values)
    moves = {}
    for k in ["SPY", "TLT"]:
        src = load(k)
        cash = (
            dict(src["events"]["dividends"]) if k == "SPY" else load("cash")[k]["div"]
        )
        for i, d in enumerate(days[:-1]):
            if d < "2003":
                continue
            pr, nxt = days[i - 1], days[i + 1]
            y = src["rows"][pr][1]
            a, b = src["rows"][d][:2]
            o, z = src["rows"][nxt][:2]
            m = cash.get(d, 0)
            q = cash.get(nxt, 0)
            for stage in TABS:
                cost, exit_value, extra = (
                    (a, b, a + m) if stage == "open" else (b, z + q, b + m)
                )
                moves[d, k, stage] = [
                    cost,
                    exit_value,
                    extra / y - 1,
                    (exit_value / cost - 1) * 1e4,
                    (a + m) / y - 1,
                    (b + m) / (a + m) - 1,
                    (o + q) / b - 1,
                    (z + q) / (o + q) - 1,
                ]
    expected = {(t, k, g) for g in TABS for t in signals[g] for k in ("SPY", "TLT")}
    assert len(expected) == len(traded) and expected == {
        (r["d"], r["asset"], r["stage"]) for r in traded
    }
    errors = []
    detail = []
    for r in traded:
        d, k, g = r["d"], r["asset"], r["stage"]
        assert signals[g][d] == r["state"]
        a, b, prev, gross, *parts = moves[d, k, g]
        current = date.fromisoformat(d)
        dates = [str(current + timedelta(days=i * 7)) for i in range(-13, 14)]
        group = [v for v in dates if (v, k, g) in moves and v not in raw[g]]
        after = (b * 0.9995 / (a * 1.0005) - 1) * 10000
        errors.extend(
            [
                abs(after - r["net"]),
                abs(gross - r["gross"]),
                abs(prev * 1e4 - r["before"]),
            ]
        )
        for label in ("A", "B"):
            ref = [
                v
                for v in group
                if label == "A" or (moves[v, k, g][2] > 0) == (prev > 0)
            ]
            assert r[label + "dates"] == ref
            if len(ref) >= 3:
                errors.append(
                    abs(
                        r[label]["diff"] - after + fmean(moves[v, k, g][3] for v in ref)
                    )
                )
        if k == "SPY" and g == "close" and r["state"] == "++":
            assert abs((1 + parts[0]) * (1 + parts[1]) - 1 - prev) < 1e-10
            assert abs(((1 + parts[2]) * (1 + parts[3]) - 1) * 1e4 - gross) < 1e-8
            detail.append(
                {
                    "date": d,
                    "openState": signals["open"].get(d),
                    "net": after,
                    **{
                        label: v * 1e4
                        for label, v in zip(
                            ["gap", "intraday", "nextGap", "nextDay"],
                            parts,
                            strict=True,
                        )
                    },
                }
            )

    def qualifies(name, state):
        if name.endswith("both_up"):
            return state == "++"
        if name.endswith("both_down"):
            return state == "--"
        if name.endswith("ease"):
            return state == "-+"
        return state[1] == "+" if name.endswith("up") else state[0] == "-"

    for name, row in summary["rules"].items():
        stage, k, _ = name.split("_", 2)
        book = [
            r
            for r in traded
            if r["asset"] == k and r["stage"] == stage and qualifies(name, r["state"])
        ]
        nav = 100000
        for r in book:
            a, b = moves[r["d"], k, stage][:2]
            shares = nav / (a * 1.0005)
            nav = shares * b * 0.9995
        assert abs(nav - 100000 - row["account"]["profit"]) < 1e-6
        for key in ["A", "B"]:
            u = np.zeros(274)
            diffs = [r[key]["diff"] for r in book]
            mu = fmean(diffs)
            for v, r in zip(diffs, book, strict=True):
                t = date.fromisoformat(r["d"])
                u[(t.year - 2003) * 12 + t.month - 1] += v - mu
            se = np.linalg.norm(np.convolve(u, np.ones(7))) / np.sqrt(7) / len(book)
            assert abs(mu / se - row[key]["t"]) < 1e-8
    assert max(errors) < 1e-7
    detail.sort(key=lambda v: -v["net"])
    both = signals["open"].keys() & signals["close"].keys()
    groups = ["++", "+-", "-+", "--"]
    history = json.loads(
        (ROOT.parent / "short-term-bls-2026-12-27" / "dates.json").read_text()
    )
    usdays = {k: set(v["days"]) for k, v in history.items()}
    news = {
        "jobs": usdays["jobs"] & usdays["PAYEMS"] & usdays["UNRATE"],
        "cpi": usdays["cpi"] & usdays["CPIAUCNS"],
        "fed": set(
            json.loads(
                (
                    ROOT.parent
                    / "options-calendar-frontier-2026-12-06"
                    / "fomc-dates.json"
                ).read_text()
            )["dates"]
        )
        - {"2003-09-15"},
    }
    for v in detail:
        t = v["date"]
        nxt = days[days.index(t) + 1]
        v["exit"] = nxt
        v["entryNews"] = [k for k, dates in news.items() if t in dates]
        v["exitNews"] = [k for k, dates in news.items() if nxt in dates]
    macro = {}
    for name, sub in [
        ("with", [v for v in detail if v["exitNews"]]),
        ("without", [v for v in detail if not v["exitNews"]]),
        ("clear", [v for v in detail if not v["entryNews"] and not v["exitNews"]]),
    ]:
        macro[name] = {
            "n": len(sub),
            **{k: fmean(v[k] for v in sub) for k in ["net", "nextGap", "nextDay"]},
        }
    result = {
        "macro": macro,
        "maxBpError": max(errors),
        "count": len(traded),
        "common": len(both),
        "transition": {
            a: {
                b: sum(
                    signals["open"][t] == a and signals["close"][t] == b for t in both
                )
                for b in groups
            }
            for a in groups
        },
        "phases": {
            k: fmean(v[k] for v in detail)
            for k in ["gap", "intraday", "nextGap", "nextDay"]
        },
        "drop5": fmean(v["net"] for v in detail[5:]),
        "ordered": detail,
    }
    (ROOT / "audit.json").write_text(
        json.dumps(result, indent=2, allow_nan=False) + "\n"
    )
    print({k: v for k, v in result.items() if k != "ordered"})


if __name__ == "__main__":
    run()
