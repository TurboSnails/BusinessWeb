"""Independent calendar, dividend boundary, account reconstruction and adjusted close cross-check."""

import calendar
import gzip
import json
import math
from datetime import date, timedelta

import pandas as pd

from capture347 import CAL, HERE, SYMS


def source(p):
    return json.loads(gzip.decompress(p.read_bytes()))


def audit():
    days = list(map(date.fromisoformat, source(CAL)["days"]["XNYS"]))
    raw = source(HERE / "funds.json.gz")
    table = pd.read_csv(HERE / "trades.csv.gz")
    out = {}
    for s in SYMS:
        rows = table[table.fund == s]
        d = raw[s]
        cash = {date.fromisoformat(day): val for day, val in d["div"].items()}
        assert len(rows) == 298 and len(set(rows.month)) == 298
        balance = 100000.0
        inflows = []
        periods = []
        skipped = []
        scale = 1.0

        def ret(i, j, fee=0.0005, adj=False, d=d, cash=cash):
            p = d["rows"][i][-1 if adj else 1]
            q = d["rows"][j][-1 if adj else 1]
            income = (
                0
                if adj
                else sum(v for ex, v in cash.items() if days[i] < ex <= days[j])
            )
            return (q - p + income - fee * (q + p)) / (p * (1 + fee))

        for r in rows.itertuples():
            y, m = map(int, r.month.split("-"))
            fridays = [
                date(y, m, k)
                for k in range(1, calendar.monthrange(y, m)[1] + 1)
                if date(y, m, k).weekday() == 4
            ]
            f = [day if day in days else day - timedelta(days=1) for day in fridays[:4]]
            assert list(map(str, f)) == [r.start, r.entry, r.exit, r.end]
            a, b, c, e = [days.index(day) for day in f]

            def diff(adj, a=a, b=b, c=c, e=e, ret=ret):
                return ret(b, c, adj=adj) - (ret(a, b, 0, adj) + ret(c, e, 0, adj)) / 2

            assert abs(ret(b, c) - r.net) < 1e-12 and abs(diff(False) - r.diff) < 1e-12
            periods.append(
                {
                    "month": r.month,
                    "manual": r.diff,
                    "adjusted": diff(True),
                    "net": ret(b, c, adj=True),
                }
            )
            scale *= 1 + r.net
            assert abs(scale - r.nav) < 1e-9
            split = math.prod(v for ex, v in d["splits"].items() if ex > r.entry)
            price = d["rows"][b][1] * split
            ceiling = d["rows"][b - 1][1] * split * 1.05
            available = balance - sum(
                v for day, v in inflows if day + timedelta(days=60) > days[b]
            )
            n = math.floor(available / (ceiling * 1.0005)) if price <= ceiling else 0
            assert n == r.qty
            if not n:
                skipped.append(
                    {"month": r.month, "price": price, "limit": ceiling, "net": r.net}
                )
            charge = n * price * 1.0005
            gain = charge * ret(b, c)
            balance += gain
            inflows.extend(
                (ex, n * split * v) for ex, v in cash.items() if days[b] < ex <= days[c]
            )
            assert abs(balance - r.wealth) < 1e-6
        z = pd.DataFrame(periods)
        diff = z.adjusted - z.manual
        no2020 = z[~z.month.str.startswith("2020")]
        changes = {
            k: [d["div"].get(k), d["yahoo"].get(k)]
            for k in sorted(set(d["div"]) | set(d["yahoo"]))
            if abs(d["div"].get(k, 0) - d["yahoo"].get(k, 0)) > 0.0006
        }
        # Descriptive bridge to the paper. Its benchmark includes other Fridays, not just adjacent weeks.
        weeks = []
        fri = date(2002, 1, 4)
        last = days.index(fri)
        while fri < date(2026, 10, 30):
            fri += timedelta(days=7)
            j = days.index(fri if fri in days else fri - timedelta(days=1))
            week = ret(last, j, 0)
            weeks.append((fri.year, 15 <= fri.day <= 21, week))
            last = j
        bridge = {}
        for name, lo, hi in [
            ("paperOverlap", 2002, 2010),
            ("gap", 2011, 2013),
            ("published", 2014, 2026),
            ("full", 2002, 2026),
        ]:
            selected = [v for y, is_exp, v in weeks if lo <= y <= hi and is_exp]
            other = [v for y, is_exp, v in weeks if lo <= y <= hi and not is_exp]
            bridge[name] = {
                "n": len(selected),
                "m": len(other),
                "target": sum(selected) / len(selected),
                "other": sum(other) / len(other),
            }
        assert abs(bridge["full"]["target"] - rows.gross.mean()) < 1e-12
        out[s] = {
            "bridge": bridge,
            "count": len(z),
            "skip": skipped,
            "calendarDays": len(days),
            "officialDiff": changes,
            "adjusted": z.adjusted.mean(),
            "net": z.net.mean(),
            "maxError": diff.abs().max(),
            "worstMonth": z.loc[diff.abs().idxmax(), "month"],
            "balance": balance,
            "no2020": no2020.manual.mean(),
            "postNo2020": no2020.loc[no2020.month >= "2014", "manual"].mean(),
            "sameFillsReturn": (1 + rows.loc[rows.qty > 0, "net"]).prod() - 1,
            "onlyMarchOut": (1 + rows.loc[rows.month != "2020-03", "net"]).prod() - 1,
        }
        print(
            s,
            out[s]["balance"],
            out[s]["adjusted"],
            out[s]["no2020"],
            out[s]["worstMonth"],
            out[s]["maxError"],
        )
    (HERE / "audit.json").write_text(json.dumps(out, indent=2, allow_nan=False) + "\n")


if __name__ == "__main__":
    audit()
