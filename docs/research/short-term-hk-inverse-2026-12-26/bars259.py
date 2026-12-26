"""Check archived Yahoo bar edges and reported volume without inferring fills."""

from datetime import datetime

from fetch259 import HERE, TZ, get, write
from inverse259 import rows


def fetch():
    aliases = {"7300": ["q1", "q2"], "7500": ["min3", "min4"]}
    src = []
    out = []
    for code, files in aliases.items():
        days = {x["buy"] for x in rows(HERE / "orders.csv") if x["code"] == code}
        for name, interval, span in zip(
            files, ("60m", "5m"), ("2y", "60d"), strict=True
        ):
            url = f"https://query1.finance.yahoo.com/v8/finance/chart/{code}.HK?interval={interval}&range={span}"
            obj, meta = get(name + ".json", url)
            src.append(meta)
            data = obj["chart"]["result"][0]
            assert data["meta"]["symbol"] == code + ".HK"
            q = data["indicators"]["quote"][0]
            for i, t in enumerate(data["timestamp"]):
                local = datetime.fromtimestamp(t, TZ)
                d = str(local.date())
                if d not in days:
                    continue
                out.append(
                    {
                        "code": code,
                        "interval": interval,
                        "day": d,
                        "time": local.strftime("%H:%M"),
                        "open": q["open"][i],
                        "close": q["close"][i],
                        "volume": q["volume"][i],
                    }
                )
    write("bars.csv", out)
    write("bar_sources.csv", src)


def check():
    orders = {(x["code"], x["buy"]): x for x in rows(HERE / "orders.csv")}
    groups = {}
    for r in rows(HERE / "bars.csv"):
        groups.setdefault((r["code"], r["interval"], r["day"]), []).append(r)
    out = []
    for (code, interval, d), g in groups.items():
        x = orders[code, d]
        n = int(x["qty"])
        a = g[0]
        b = g[-1]
        vo = int(a["volume"] or 0)
        vc = int(b["volume"] or 0)
        o = round(float(a["open"]), 3) if a["open"] else None
        c = round(float(b["close"]), 3) if b["close"] else None
        out.append(
            {
                "code": code,
                "interval": interval,
                "day": d,
                "qty": n,
                "first": a["time"],
                "last": b["time"],
                "open": o,
                "close": c,
                "first_volume": vo,
                "last_volume": vc,
                "prices_agree": o == float(x["open"]) and c == float(x["close"]),
                "reported_volume_covers": 0 < n <= min(vo, vc),
            }
        )
    write("edges.csv", out)
    for code in ("7300", "7500"):
        for interval in ("60m", "5m"):
            p = [r for r in out if r["interval"] == interval and r["code"] == code]
            print(
                code,
                interval,
                len(p),
                sum(r["prices_agree"] for r in p),
                sum(r["reported_volume_covers"] for r in p),
                sum(r["prices_agree"] and r["reported_volume_covers"] for r in p),
            )


if __name__ == "__main__":
    import sys

    if "--fetch" in sys.argv:
        fetch()
    check()
