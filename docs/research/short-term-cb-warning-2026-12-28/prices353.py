"""Cross-vendor validation of the tail and delayed entry/exit opens."""

import hashlib
import json
import subprocess
import sys
from time import sleep

import pandas as pd
from fetch353 import HERE

# isort: split
from pathlib import Path

from events209 import read, write

CACHE = Path("/tmp/bw353")


def main():
    CACHE.mkdir(exist_ok=True)
    x = pd.read_csv(HERE / "events.csv.gz", dtype={"code": str, "id": str})
    group = pd.concat(
        [x.nlargest(5, "pnl"), x.nsmallest(5, "pnl"), x[x.lateDays > 0]]
    ).drop_duplicates("id")
    if "--fetch" in sys.argv:
        items = {}
        for r in group.itertuples():
            symbol = ("sh" if r.code.startswith("11") else "sz") + r.code
            url = (
                "https://web.ifzq.gtimg.cn/appstock/app/fqkline/get?param="
                + symbol
                + ",day,"
                + r.entry
                + ","
                + r.buyDay
                + ",640,"
            )
            dest = CACHE / (r.id + ".tx")
            if not dest.exists():
                sleep(0.5)
                dest.write_bytes(
                    subprocess.check_output(
                        [
                            "curl",
                            "--retry",
                            "2",
                            "-fsSL",
                            "--compressed",
                            "--max-time",
                            "20",
                            url,
                        ]
                    )
                )
            raw = dest.read_bytes()
            z = json.loads(raw)["data"][symbol]
            items[r.id] = {
                "code": r.code,
                "url": url,
                "sha": hashlib.sha256(raw).hexdigest(),
                "rows": z.get("day", []),
            }
        write(HERE / "prices.json", items)
    data = read(HERE / "prices.json")
    out = []
    for r in group.itertuples():
        q = {v[0]: float(v[1]) for v in data[r.id]["rows"]}
        row = {
            "id": r.id,
            "code": r.code,
            "sellDay": r.entry,
            "buyDay": r.buyDay,
            "pnl": r.pnl,
            "path": r.path,
        }
        if r.entry in q and r.buyDay in q:
            row.update(sellDiff=q[r.entry] - r.sell, buyDiff=q[r.buyDay] - r.buy)
        out.append(row)
    t = pd.DataFrame(out)
    t.to_csv(HERE / "check.csv", index=False)
    print(t.count(), t[["sellDiff", "buyDiff"]].abs().max())


if __name__ == "__main__":
    main()
