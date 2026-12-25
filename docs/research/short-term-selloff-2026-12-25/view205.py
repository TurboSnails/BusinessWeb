"""Build a network-independent event explorer using only the frozen event table."""

import json

from data205 import HERE, daily, read
from path205 import parts
from stats205 import inputs


def main():
    sample, _ = inputs()
    signals = read(HERE / "signals.json.gz")
    orders = read(HERE / "orders.json.gz")
    accounts = read(HERE / "accounts.json.gz")
    ds, px, _ = daily()
    rows = []
    for d, r in signals.items():
        if not r["shock"]:
            continue
        k = r["asset"]
        record = {
            n: r[n]
            for n in [
                "asset",
                "flags",
                "move",
                "peer",
                "am_pressure",
                "pm_pressure",
                "bounce",
            ]
        }
        record.update(
            date=d, used=[f for f in r["flags"] if d in accounts[f]["entries"]]
        )
        for tag, key in [("early", "E"), ("wait", "W")]:
            if key not in r["flags"]:
                continue
            t = orders[d][tag][k]
            record[key] = {
                "net": t["net"],
                "same": sample[key].loc[d, "excess"],
                "parts": parts(t, k, ds.index(d), ds, px),
                "lots": t["lots"],
                "exit": ds[t["end"]] if t["lots"] else None,
            }
        rows.append(record)
    content = (
        (HERE / "template.html")
        .read_text()
        .replace("/*DATA*/[]", json.dumps(rows, separators=(",", ":"), allow_nan=False))
    )
    (HERE / "viewer.html").write_text(content)


if __name__ == "__main__":
    main()
