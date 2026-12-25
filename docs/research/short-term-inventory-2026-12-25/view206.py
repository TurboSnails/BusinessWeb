"""Generate the two execution paths for the pivotal order, including daily marks."""

import json

from data206 import HERE, daily, read
from delay206 import curve


def build():
    ds, px, _ = daily()
    queue = read(HERE / "queue.json")
    key = queue["changes"][0]
    k = key["asset"]
    d = key["date"]
    t = read(HERE / "orders.json.gz")[d][k]["base"]
    before = curve(t, ds.index(d), k, ds, px)
    hypothetical = t.copy()
    hypothetical.update(
        net=key["pnl"] / 100000,
        sales=[[ds.index(day), n, x, f] for day, n, x, f in key["sales"]],
    )
    after = curve(hypothetical, ds.index(d), k, ds, px)
    overall = read(HERE / "results.json")["accounts"]["base"]["extra"]
    assert after[-1]["pnl"] == key["pnl"]
    assert round(overall - before[-1]["pnl"] + after[-1]["pnl"], 2) == queue["pnl"]
    output = {
        "paths": [before, after],
        "total": [overall, queue["pnl"]],
        "lots": t["lots"],
        "buy": t["paid"] / 100,
        "fee": t["fee"] / 100,
    }
    html = (
        (HERE / "template.html")
        .read_text()
        .replace("/*DATA*/{}", json.dumps(output, allow_nan=False))
    )
    (HERE / "viewer.html").write_text(html)


if __name__ == "__main__":
    build()
