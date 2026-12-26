"""Post-trade cross-check only. Fetch acquisition settlement notices, not prices."""

import csv
import sys
from concurrent.futures import ThreadPoolExecutor
from datetime import date, timedelta

from fetch237 import HERE, OLD

sys.path.insert(0, str(OLD))
from source236 import get, source, write

# isort: split
from fetch209 import query


def main():
    blocks = [
        b
        for stem in (
            "要约收购完成",
            "要约收购交割",
            "要约收购股份交割",
            "要约收购公司股份完成",
            "要约收购股份完成",
            "要约收购过户",
            "要约收购清算",
        )
        for b in query("2017-11-01", "2022-12-31", stem)
    ]
    write(HERE / "supplement.json.gz", blocks)
    all_rows = {r["id"]: r for r in source()}
    for b in blocks:
        for x in b["rows"]:
            all_rows[x["id"]] = dict(
                **x, date=max(x["path"].split("/")[1], x["stamp"][:10]), code=x["stock"]
            )
    found = []
    with (HERE / "trades.csv").open() as f:
        for t in csv.DictReader(f):
            if t["scenario"] != "main":
                continue
            rows = [
                r
                for r in all_rows.values()
                if r["code"] == t["code"]
                and t["release"]
                <= r["date"]
                <= str(date.fromisoformat(t["release"]) + timedelta(days=40))
                and "要约" in r["title"]
                and any(k in r["title"] for k in ("过户", "交割", "完成", "清算"))
            ]
            for r in rows:
                print(t["code"], t["exit"], r["id"], r["date"], r["title"], flush=True)
                found.append(r)
    with ThreadPoolExecutor(max_workers=3) as pool:
        write(HERE / "notices.json.gz", list(pool.map(get, found)))


if __name__ == "__main__":
    main()
