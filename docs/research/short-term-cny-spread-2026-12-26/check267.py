"""Independent Decimal replay of exchange open prints and calendar controls."""

import csv
import gzip
import hashlib
import json
import math
import re
import subprocess
import sys
from bisect import bisect_left
from datetime import date
from decimal import ROUND_HALF_UP
from decimal import Decimal as D
from pathlib import Path
from statistics import mean
from zipfile import ZipFile

import numpy as np

HERE = Path(__file__).resolve().parent
LAB = HERE.parent
CAP = D(3000000)


def raw(cache):
    cache.mkdir(exist_ok=True, parents=True)
    months = json.loads(
        (LAB / "short-term-futures-basis-2026-12-26/sources.json").read_text()
    )
    dates = set()
    tape = {}
    count = 0
    for m in months:
        if m["ym"] < "201512" or m["ym"] > "202609":
            continue
        p = cache / f"pub{m['ym']}.zip"
        if not p.exists():
            subprocess.run(
                [
                    "curl",
                    "-fsSL",
                    "--max-time",
                    "35",
                    "--retry",
                    "2",
                    m["url"],
                    "-o",
                    str(p),
                ],
                check=True,
            )
        assert hashlib.sha256(p.read_bytes()).hexdigest() == m["sha256"]
        count += 1
        with ZipFile(p) as z:
            for name in z.namelist():
                leaf = Path(name).name
                if not re.fullmatch(r"\d{8}_1.csv", leaf):
                    continue
                d = leaf[:8]
                dates.add(d)
                lines = z.read(name).decode("gb18030").splitlines()
                for r in csv.DictReader(lines):
                    v = {k.strip(): x.strip() for k, x in r.items() if k and x}
                    code = v.get("合约代码", "")
                    if re.fullmatch(r"I[CF]\d\d(03|06|09)", code):
                        assert d not in tape.setdefault(code, {})
                        tape[code][d] = tuple(
                            D(v[k])
                            for k in (
                                "今开盘",
                                "最高价",
                                "最低价",
                                "今收盘",
                                "今结算",
                                "成交量",
                                "前结算",
                            )
                        )
    return tape, sorted(dates), count


def cost(v):
    return (v / D(10000)).quantize(D(".01"), rounding=ROUND_HALF_UP)


def replay(tape, days, idx, suffix, ref=None):
    period = days[idx : idx + 7]
    reserve = D(0)
    gross = fees = D(0)
    one = []
    for name, mult in [("IC", 200), ("IF", -300)]:
        table = tape[name + suffix]
        prior = table[days[idx - 1]]
        reserve += abs(mult) * prior[4] / 2
        a, b = table[period[0]], table[period[-1]]
        if prior[5] < 100:
            return "thin"
        if any(abs(q[0] - q[6]) * 1000 >= 95 * q[6] or q[5] == 0 for q in (a, b)):
            return "gap"
        pnl = (b[0] - a[0]) * mult
        charges = [cost(q[0] * abs(mult)) + D(".4") * abs(mult) for q in (a, b)]
        gross += pnl
        fees += sum(charges)
        if ref:
            leg = ref["legs"][int(mult < 0)]
            assert (
                leg["contract"] == name + suffix
                and leg["start"] == period[0]
                and leg["end"] == period[-1]
            )
            assert (
                abs(leg["gross"] - float(pnl)) < 1e-6
                and abs(leg["net"] - float(pnl - sum(charges))) < 1e-6
            )
            for j, d in enumerate(period):
                r = table[d]
                mark = r[4] if j < 6 else r[0]
                one.append(
                    (
                        d,
                        mult * (mark - a[0])
                        - charges[0]
                        - (charges[1] if j == 6 else 0),
                    )
                )
    if ref:
        assert abs(float(gross - fees) - ref["net"]) < 1e-6
        for row in ref["path"]:
            d = row["day"]
            change = sum(value for di, value in one if di == d)
            assert (
                abs(
                    float(change)
                    - (row["equity"] - ref["path"][-1]["equity"] + ref["net"])
                )
                < 1e-6
            )
    elif reserve > CAP:
        return "reserve"
    return gross, gross - fees


def lonely(tape, d, suffix):
    # A missed opening leg or leftover position after closing the other leg.
    c = tape["IC" + suffix][d]
    f = tape["IF" + suffix][d]
    return [float((c[2] - c[0]) * 200), float((f[0] - f[1]) * 300)]


def signs(a):
    threshold = sum(a)
    sums = [D(0)]
    for x in a:
        sums = [v + y for v in sums for y in (-x, x)]
    return sum(v >= threshold for v in sums) / len(sums)


def repo(events):
    with gzip.open(LAB / "short-term-repo-2026-12-25/overnight.csv.gz", "rt") as f:
        rows = [
            r
            for r in csv.DictReader(f)
            if r["market"] == "H"
            and r["day"] >= "2018-01-02"
            and r["withdraw"] <= "2026-11-30"
        ]
    total = missed = trade = D(0)
    annual = {str(y): {"days": 0, "span": 0, "lost": D(0)} for y in range(2018, 2027)}
    for r in rows:
        d = r["day"].replace("-", "")
        y = d[:4]
        i, j, _ = events[y]
        net = (D(r["close_rate"]) * 29 * int(r["span"]) / 365).quantize(
            D("0.01"), rounding=ROUND_HALF_UP
        ) - 29
        total += net
        if r["withdraw"].replace("-", "") >= i and d <= j:
            annual[y]["lost"] += net
            annual[y]["days"] += 1
            annual[y]["span"] += int(r["span"])
            missed += net
    for y, z in annual.items():
        assert z["days"] == 9
        trade += events[y][2]
        z["increment"] = float(events[y][2] - z["lost"])
        z["lost"] = float(z["lost"])
    years = (date(2026, 11, 30) - date(2018, 1, 2)).days / 365.25
    return {
        "calendar": annual,
        "n": len(rows),
        "lost": float(missed),
        "increment": float(trade - missed),
        "book": {
            k: {"pnl": float(v), "annual": float(1 + v / CAP) ** (1 / years) - 1}
            for k, v in [
                ("onlyRepo", total),
                ("onlyFutures", trade),
                ("both", trade + total - missed),
            ]
        },
    }


def main(cache):
    tape, days, n = raw(cache)
    cny = json.loads((LAB / "calendar-cn-2026-11-30/inputs.json").read_text())["cny"][
        "dates"
    ]
    main = json.loads((HERE / "results.json").read_text())["runs"]["open"]
    events = {}
    checks = {k: [] for k in ["net", "A", "B"]}
    alt = {}
    rng = np.random.default_rng(2671)
    draws = np.zeros(99999)
    dates = {}
    for year in range(2016, 2027):
        y = str(year)
        yr = y[-2:]
        anchor = next(d.replace("-", "") for d in cny if d.startswith(y))
        start = bisect_left(days, anchor) - 3
        end = start + 6
        expiry = [days.index(max(tape["IC" + yr + m])) for m in ["03", "06", "09"]]
        offsets = [
            start,
            start - 7,
            start + 7,
            start + expiry[1] - expiry[0],
            start + expiry[2] - expiry[0],
        ]
        controls = []
        for label, i, m in zip(
            ["cny", "before", "after", "june", "sept"],
            offsets,
            ["03", "03", "03", "06", "09"],
            strict=True,
        ):
            ref = main["rows"][year - 2016]["windows"][label]
            gross, net = replay(tape, days, i, yr + m, ref)
            if label == "cny":
                events[y] = (days[i], days[i + 6], net)
            else:
                controls.append(gross)
        val = events[y][2]
        checks["net"].append(val)
        checks["A"].append(val - mean(controls[:2]))
        checks["B"].append(val - mean(controls[2:]))
        pool = []
        excluded = []
        for i in range(bisect_left(days, y + "0101"), expiry[0] - 6):
            if abs(i - start) <= 6:
                continue
            f = replay(tape, days, i, yr + "03")
            if isinstance(f, str):
                excluded.append([days[i], f])
            else:
                pool.append([days[i], float(f[0])])
        x = [z[1] for z in pool]
        draws += rng.choice(x, size=len(draws))
        alt[y] = {
            "mean": mean(x),
            "difference": float(val) - mean(x),
            "n": len(x),
            "excluded": excluded,
            "oneLegOpen": lonely(tape, days[start], yr + "03"),
            "oneLegClose": lonely(tape, days[end], yr + "03"),
        }
        dates[y] = pool
    ps = {k: signs(v) for k, v in checks.items()}
    for k, p in ps.items():
        assert p == main["stats"][k]["p"]
    total = float(sum(checks["net"]))
    wins = sum(x > 0 for x in checks["net"])
    report = {
        "archives": n,
        "windows": 55,
        "days": 385,
        "p": ps,
        "signTest": sum(math.comb(11, i) for i in range(wins, 12)) / 2**11,
        "extraPoints": total / 11000,
        "calendar": alt,
        "meanDifference": mean(z["difference"] for z in alt.values()),
        "chance": float((1 + (draws >= total).sum()) / 100000),
        "cash": repo(events),
    }
    (HERE / "audit.json").write_text(json.dumps(report, indent=2) + "\n")
    (HERE / "controls.json").write_text(json.dumps(dates, indent=1) + "\n")
    print({k: v for k, v in report.items() if k != "calendar"})


if __name__ == "__main__":
    main(Path(sys.argv[1]))
