"""Post-result check of the five most profitable H trades and largest daily participation."""

import json
import subprocess
import time

from select253 import HERE, f, load


def main():
    dest = HERE / "pricecheck.json.gz"
    quotes = f.read(dest) if dest.exists() else {}
    rows = load("capacity.csv")
    cases = sorted(
        [x for x in rows if x["rule"] == "H"], key=lambda x: -float(x["pnl"])
    )[:5] + [
        max(
            rows, key=lambda x: max(float(x["buy_fraction"]), float(x["sell_fraction"]))
        )
    ]
    for r in cases:
        k = r["code"]
        symbol = ("sh" if k.startswith("11") else "sz") + k
        url = f"https://web.ifzq.gtimg.cn/appstock/app/kline/kline?param={symbol},day,{r['entry']},{r['end']},640,"
        if r["id"] not in quotes:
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
            quotes[r["id"]] = {
                "url": url,
                "days": [q[:6] for q in json.loads(raw)["data"][symbol].get("day", [])],
            }
            f.write(dest, quotes)
        ref = {q[0]: float(q[1]) for q in quotes[r["id"]]["days"]}
        n = int(r["qty"])
        if r["entry"] in ref and r["end"] in ref:
            difference = (
                ref[r["end"]] * n * 0.9985
                - ref[r["entry"]] * n * 1.0015
                - float(r["pnl"])
            )
            print(k, ref[r["entry"]], ref[r["end"]], round(difference, 3))
        else:
            print(k, "absent")
    f.write(dest, quotes)


if __name__ == "__main__":
    main()
