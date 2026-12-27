"""Historical NAV source audit. No NAV transactions assumed."""

import hashlib
import json
import sys
from datetime import datetime
from pathlib import Path

import numpy as np

from check280 import positions, ratios
from world280 import HERE, MONTHS, avg, clean, ok, read, write


def archive(folder):
    obj = {}
    for code in [101325, 115728, 140084]:
        raw = (Path(folder) / f"{code}.mf").read_bytes()
        t = json.loads(raw)
        assert t["meta"]["scheme_code"] == code
        nav = {
            datetime.strptime(v["date"], "%d-%m-%Y").date().isoformat(): float(v["nav"])
            for v in t["data"]
        }
        obj[str(code)] = {
            "url": f"https://api.mfapi.in/mf/{code}",
            "meta": t["meta"],
            "sha256": hashlib.sha256(raw).hexdigest(),
            "nav": {k: p for k, p in nav.items() if k <= "2026-11-27"},
        }
    write("nav", obj)


def result(rows):
    z = np.array(rows)
    return {"n": len(z), "mean_bp": avg(z), "trim_bp": avg(np.sort(z, axis=0)[:-10])}


def main():
    q = read("nav.json.gz")
    source = read("markets.json.gz")["NIFTYBEES.NS"]
    days = sorted(
        set(read("calendar.json.gz")["days"]["XBOM"])
        | {d for d, z in source["bars"].items() if z[4] and z[4] > 0}
    )
    price = source["bars"] | clean("IN", source)[0]
    stats = {}
    record = {}
    for tag, months in [
        ("pre", [f"{y}-{m:02d}" for y in range(2002, 2014) for m in range(1, 13)]),
        ("main", MONTHS),
    ]:
        rows = []
        prices = []
        paired = []
        prem = []
        for m in months:
            dates = [days[i] for i in positions(m, days)]
            for code, dataset in q.items():
                nav = dataset["nav"]
                if not dates or not all(nav.get(d) for d in dates):
                    continue
                vals = np.array(
                    [nav[d] / (10 if d < "2019-12-23" else 1) for d in dates]
                )
                pnl = ratios(vals[1:] / vals[:-1] - 1)
                rows.append(pnl)
                record[m] = {
                    "code": code,
                    "days": dates,
                    "nav": vals.tolist(),
                    "gross": pnl,
                }
                if all(ok(price.get(d)) for d in dates):
                    px = np.array([price[d][1] for d in dates])
                    prices.append(ratios(px[1:] / px[:-1] - 1))
                    paired.append(pnl)
                    prem.append(px / vals - 1)
                    record[m]["closing"] = px.tolist()
                break
        stats[tag] = {
            "nav": result(rows),
            "common_nav": result(paired),
            "common_close": result(prices),
            "prem_abs_bp": avg(np.abs(prem)),
            "max_abs_pct": float(np.max(np.abs(prem)) * 100),
        }
    for k, t in read("checks.json.gz")["old"].items():
        stats[k] = {
            key: result(
                [z["gross"] for z in t[key]["rows"].values() if z["span"] <= 45]
            )
            for key in ["planned", "tape"]
        }
    write("matched", record)
    (HERE / "audit.json").write_text(json.dumps(stats, indent=2) + "\n")
    for k, t in stats.items():
        for label, s in t.items():
            if isinstance(s, dict):
                print(
                    k,
                    label,
                    s["n"],
                    np.round(s["mean_bp"], 2),
                    np.round(s["trim_bp"][3:], 2),
                )


if __name__ == "__main__":
    if len(sys.argv) > 1:
        archive(sys.argv[1])
    main()
