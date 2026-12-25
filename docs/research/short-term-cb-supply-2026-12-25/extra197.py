"""Search individual publication windows omitted by the broad search."""

import datetime as dt
import json
import re
from collections import Counter
from concurrent.futures import ThreadPoolExecutor

from fetch197 import CACHE, HERE, index, retrieve, universe, write


def cached():
    seen = {}
    for path in sorted(CACHE.glob("*.json")):
        z = json.loads(path.read_text())
        for a in z.get("announcements") or []:
            title = re.sub(r"</?em>|\s", "", a["announcementTitle"])
            link = a["adjunctUrl"]
            if not re.fullmatch(
                "finalpage/[0-9-]+/[0-9]+[.]PDF", link, re.IGNORECASE
            ) or not re.search("债(?:券)?(?:之)?发行结果公告", title):
                continue
            date = (
                dt.datetime.fromtimestamp(
                    a["announcementTime"] / 1000, dt.timezone(dt.timedelta(hours=8))
                )
                .date()
                .isoformat()
            )
            seen[link] = {
                "date": date,
                "title": title,
                "path": link,
                "stock": a["secCode"],
            }
    return list(seen.values())


def find(pool, rows):
    hits = {}
    for k, r in sorted(pool.items()):
        cand = [
            v
            for v in rows
            if v["stock"] == r["stock"] and r["issue"] < v["date"] < r["list"]
        ]
        if cand:
            hits[k] = min(cand, key=lambda v: (v["date"], v["path"]))
    return hits


def query(day):
    t = dt.date.fromisoformat(day)
    try:
        return index(
            (t + dt.timedelta(days=3)).isoformat(),
            (t + dt.timedelta(days=10)).isoformat(),
            "发行结果",
        )
    except (ValueError, AssertionError):
        print("no index", day, flush=True)
        return []


def main():
    pool = universe()
    hits = find(pool, cached())
    remaining = {k: r for k, r in pool.items() if k not in hits}
    print(
        "pending",
        len(remaining),
        Counter(x["issue"][:4] for x in remaining.values()),
        flush=True,
    )
    with ThreadPoolExecutor(max_workers=2) as ex:
        for _ in ex.map(query, sorted({r["issue"] for r in remaining.values()})):
            pass
    hits = find(pool, cached())
    if (HERE / "notices.json.gz").exists():
        from fetch197 import read

        rows = read(HERE / "notices.json.gz")
        hits = {k: v for k, v in hits.items() if k not in rows or "hash" not in rows[k]}
    else:
        hits = {k: v for k, v in hits.items() if k in remaining}
    print("extra", len(hits), flush=True)
    out = {}
    with ThreadPoolExecutor(max_workers=2) as ex:
        for k, r in sorted(hits.items()):
            import time

            time.sleep(0.6)
            out[k] = ex.submit(retrieve, k, r)
    write(HERE / "extra.json.gz", {k: v.result() for k, v in out.items()})


if __name__ == "__main__":
    main()
