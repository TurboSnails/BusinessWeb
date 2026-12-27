"""Use the largest Q1 gap instead of any lunar date to replay the events."""

import gzip
import json
from datetime import date
from decimal import Decimal
from statistics import mean

from fetch311 import HERE, PAIRS, TAPE


def replay(a, b, c, d, buy, sell):
    # Begin with one large-cap share, finish with units of that same ETF.
    a, b, c, d, buy, sell = (Decimal(str(n)) for n in (a, b, c, d, buy, sell))
    cash = a * (1 - sell)
    units = cash / b / (1 + buy)
    cash = units * d * (1 - sell)
    large = cash / c / (1 + buy)
    return float((large - 1) * c / a)


def calculate():
    data = json.loads(gzip.decompress(TAPE.read_bytes()))
    reported = json.loads((HERE / "results.json").read_text())
    docs = {v["asof"]: v for v in json.loads((HERE / "reports.json").read_text())}
    check = {}
    for k, pair in PAIRS.items():
        rows = []
        for r in reported[k]["rows"]:
            year = r["anchor"][:4]
            dates = sorted(
                d
                for d in data["vp"]["VNINDEX"]["bars"]
                if d.startswith(year) and d[5:7] <= "03"
            )
            i = max(
                range(1, len(dates)),
                key=lambda j: (
                    date.fromisoformat(dates[j]) - date.fromisoformat(dates[j - 1])
                ),
            )
            assert dates[i - 4 : i + 3] == r["days"]

            def price(d, api="vc", pair=pair):
                return [data[api][s]["bars"][d][3] for s in pair]

            a, b = price(dates[i - 4])
            c, d = price(dates[i + 2])
            spread = replay(a, b, c, d, 0.0015, 0.0025)
            assert (
                abs(spread - r["net"]) < 1e-13
                and abs(d / b - c / a - r["gross"]) < 1e-13
            )
            assert abs(replay(a, b, c, d, 0.003, 0.005) - r["double"]) < 1e-13
            row = {
                "year": year,
                "net": spread,
                "gross": d / b - c / a,
                "midPrice": d / b - 1,
                "start": r["start"],
                "end": r["end"],
            }
            if k == "fund":
                q = next(
                    q for q in reported["index"]["rows"] if q["start"] == r["start"]
                )
                assert q["end"] == r["end"]
                first, last = (docs[r[label]]["perShare"] for label in ["start", "end"])
                row.update(
                    entry=b,
                    exit=d,
                    nav0=first,
                    nav1=last,
                    midIndex=q["mid"]["gross"],
                    premium0=None if first is None else b / first - 1,
                    premium1=d / last - 1,
                    navReturn=None if first is None else last / first - 1,
                    capacity=max(r["participation"]),
                )
                if first is not None:
                    row.update(
                        tracking=row["navReturn"] - row["midIndex"],
                        pricing=row["midPrice"] - row["navReturn"],
                    )
                    assert (
                        abs(
                            (1 + row["navReturn"])
                            * (1 + row["premium1"])
                            / (1 + row["premium0"])
                            - d / b
                        )
                        < 1e-12
                    )
            rows.append(row)
        assert abs(mean(r["net"] for r in rows) - reported[k]["stats"]["net"]) < 1e-13
        check[k] = rows
    return check


if __name__ == "__main__":
    audit = calculate()
    (HERE / "audit.json").write_text(
        json.dumps(audit, allow_nan=False, indent=2) + "\n"
    )
    for row in audit["fund"]:
        print(row)
