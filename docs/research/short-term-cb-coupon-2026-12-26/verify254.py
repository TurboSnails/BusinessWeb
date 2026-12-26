"""Post-result check of the H extremes and orders larger than full-day volume."""

import json
import subprocess
import time

from select254 import HERE, f, load


def main():
    dest = HERE / "pricecheck.json.gz"
    quotes = f.read(dest) if dest.exists() else {}
    rows = load("capacity.csv")
    cases = sorted(
        [r for r in rows if r["rule"] == "H"], key=lambda x: -abs(float(x["pnl"]))
    )[:4]
    cases += [
        r for r in rows if max(float(r["buy_fraction"]), float(r["sell_fraction"])) > 1
    ]
    for r in cases:
        k = r["code"]
        symbol = ("sh" if k.startswith("11") else "sz") + k
        url = f"https://web.ifzq.gtimg.cn/appstock/app/kline/kline?param={symbol},day,{r['entry']},{r['end']},640,"
        if (r["id"] + r["rule"]) not in quotes:
            time.sleep(0.5)
            print(k, flush=True)
            raw = subprocess.check_output(
                [
                    "curl",
                    "--max-time",
                    "15",
                    "--retry",
                    "2",
                    "-fsSL",
                    "--compressed",
                    url,
                ]
            )
            quotes[(r["id"] + r["rule"])] = {
                "url": url,
                "days": [q[:6] for q in json.loads(raw)["data"][symbol].get("day", [])],
            }
            f.write(dest, quotes)
        ref = {q[0]: float(q[1]) for q in quotes[(r["id"] + r["rule"])]["days"]}
        n = int(r["qty"])
        if r["entry"] in ref and r["end"] in ref:
            difference = (
                ref[r["end"]] * n * 0.9985
                - ref[r["entry"]] * n * 1.0015
                + float(r["coupon_net"])
                - float(r["pnl"])
            )
            volumes = {q[0]: float(q[5]) for q in quotes[r["id"] + r["rule"]]["days"]}
            print(
                k,
                r["rule"],
                ref[r["entry"]],
                ref[r["end"]],
                round(difference, 3),
                [
                    (volumes[r[d]], float(r[side + "_volume"]))
                    for d, side in [("entry", "buy"), ("end", "sell")]
                ],
            )
        else:
            print(k, "absent")
    f.write(dest, quotes)


if __name__ == "__main__":
    main()
