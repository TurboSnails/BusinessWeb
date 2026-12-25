"""Cross-vendor validation of the 20 preselected entry/exit opens."""

import hashlib
import json
import subprocess
import sys
from time import sleep

import pandas as pd

from events209 import HERE, read, write
from quotes209 import CACHE


def main():
    x = pd.read_csv(HERE / "path.csv", dtype={"code": str, "id": str})
    group = x[x["tail"]].sort_values("pnl")
    assert len(group) == 20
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
                + r.end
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
            "entry": r.entry,
            "end": r.end,
            "pnl": r.pnl,
            "qty": r.qty,
        }
        if r.entry in q and r.end in q:
            row.update(
                start_diff=q[r.entry] - r.cost / r.qty / 1.0015,
                stop_diff=q[r.end] - (r.cost + r.pnl) / r.qty / 0.9985,
                alt=r.qty * (q[r.end] * 0.9985 - q[r.entry] * 1.0015),
            )
        out.append(row)
    t = pd.DataFrame(out)
    t.to_csv(HERE / "check.csv", index=False)
    print(
        t.count(), t[["start_diff", "stop_diff"]].abs().max(), t[["pnl", "alt"]].sum()
    )


if __name__ == "__main__":
    main()
