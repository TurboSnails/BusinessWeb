"""Cross-source price audit of orders opening above their limit. No selection changes."""

import csv
import json
import subprocess
import time

from prepare247 import HERE, m

# isort: split
from quote199 import URL


def main():
    out = HERE / "tencent.json"
    refs = m.read(out) if out.exists() else {}
    with (HERE / "legs.csv").open() as file:
        for row in csv.DictReader(file):
            if row["open_status"] != "skip":
                continue
            k, d = row["code"], row["entry"]
            symbol = ("sh" if k.startswith("11") else "sz") + k
            url = URL + f"{symbol},day,{row['date']},{row['rest_end'] or d},40,"
            key = k + "_" + d
            if key not in refs:
                time.sleep(0.7)
                raw = subprocess.check_output(
                    [
                        "curl",
                        "-fsSL",
                        "--retry",
                        "2",
                        "--max-time",
                        "15",
                        "--compressed",
                        url,
                    ]
                )
                values = json.loads(raw)["data"][symbol].get("day", [])
                refs[key] = {"url": url, "quotes": [q[:6] for q in values if q[0] == d]}
            print(k, d, row["cap"], row["low"], refs[key]["quotes"])
    m.write(out, refs)


if __name__ == "__main__":
    main()
