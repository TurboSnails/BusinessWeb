"""Look up missing issue titles by issuer, using published CNINFO organisation IDs."""

import json
import re
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta

from fetch383 import ALLOT, CACHE, ROOT, cn, download, read, universe, write


def orgids():
    dest = ROOT / "org.json.gz"
    if dest.exists():
        return read(dest)
    z = universe()
    ids = {}
    for folder in [CACHE.parent / "cb197", CACHE.parent / "bw356", CACHE]:
        for f in sorted(folder.glob("*.json")):
            try:
                raw = json.loads(f.read_bytes())
            except ValueError:
                continue
            if not isinstance(raw, dict):
                continue
            for item in raw.get("announcements") or []:
                ids[item["secCode"]] = item["orgId"]
    keep = {e["stock"]: ids[e["stock"]] for e in z.values()}
    write(dest, keep)
    return keep


def search(item):
    k, r, org = item
    d = date.fromisoformat(r["start"])
    data = {
        "pageNum": 1,
        "pageSize": 30,
        "column": "szse",
        "tabName": "fulltext",
        "plate": "",
        "category": "",
        "trade": "",
        "sortName": "",
        "sortType": "",
        "isHLtitle": "true",
        "stock": r["stock"] + "," + org,
        "seDate": str(d - timedelta(days=12)) + "~" + str(d - timedelta(days=1)),
        "searchkey": "",
    }
    out = []
    try:
        for i in range(1, 6):
            data["pageNum"] = i
            time.sleep(0.55)
            raw = json.loads(cn.f.load(cn.f.BASE, data).read_bytes())
            for v in raw["announcements"] or []:
                title = re.sub(r"</?em>|\s", "", v["announcementTitle"])
                if r["stock"] == v["secCode"] and re.search("债.*发行公告$", title):
                    out.append(
                        {
                            "title": title,
                            "path": v["adjunctUrl"],
                            "code": r["stock"],
                            "date": str(
                                datetime.fromtimestamp(
                                    v["announcementTime"] / 1000, cn.CN
                                ).date()
                            ),
                        }
                    )
            if i * 30 >= raw["totalAnnouncement"]:
                break
    except ValueError as e:
        print(k, str(e)[:90], flush=True)
    if len(out) != 1:
        print(k, r, len(out), flush=True)
    return k, out


def get(pair):
    k, r = pair
    time.sleep(0.5)
    try:
        download(r)
    except (ValueError, OSError) as e:
        print(k, str(e)[:108], flush=True)


def main():
    ids = orgids()
    rows = read(ALLOT / "titles.json.gz")["rows"]
    matches = {}
    for k, r in universe().items():
        cand = [
            a
            for a in rows
            if a["code"] == r["stock"]
            and re.search("债.*发行公告$", a["title"])
            and 0
            < (date.fromisoformat(r["start"]) - date.fromisoformat(a["date"])).days
            <= 12
        ]
        if len(cand) == 1:
            matches[k] = cand[0]
    jobs = [(k, r, ids[r["stock"]]) for k, r in universe().items() if k not in matches]
    print("known", len(matches), "jobs", len(jobs), flush=True)
    with ThreadPoolExecutor(3) as pool, ThreadPoolExecutor(2) as pdf:
        for i, (k, hits) in enumerate(pool.map(search, jobs)):
            if hits:
                matches[k] = min(hits, key=lambda a: (a["date"], a["path"]))
                pdf.submit(get, (k, matches[k]))
            if i % 50 == 0:
                write(CACHE / "partial.gz", matches)
                print("matched", len(matches), flush=True)
        write(ROOT / "offers.json.gz", matches)
        for pair in matches.items():
            if pair[0] not in {job[0] for job in jobs}:
                pdf.submit(get, pair)
    print(len(matches))


if __name__ == "__main__":
    main()
