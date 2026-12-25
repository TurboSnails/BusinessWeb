"""Additional convertible-bond prices only. No underlying equities."""

import gzip
import json
from pathlib import Path

import fetch195 as base


def main():
    import time
    from concurrent.futures import ThreadPoolExecutor

    import akshare  # noqa: F401

    base.CACHE = Path("/tmp/newcb195later")
    base.CUT = "2026-11-27"
    base.CACHE.mkdir(exist_ok=True)
    snap = json.loads(gzip.decompress(base.SNAP.read_bytes()))
    rows = [
        r
        for r in snap["cb_list"]
        if r["LISTING_DATE"]
        and r["LISTING_DATE"][:10] <= "2026-10-15"
        and r["VALUE_DATE"][:10] >= "2022-11-01"
        and not r["SECURITY_CODE"].startswith("404")
    ]
    assert len(rows) == 300
    with ThreadPoolExecutor(max_workers=3) as ex:
        jobs = []
        for r in rows:
            if not (base.CACHE / (r["SECURITY_CODE"] + ".json.gz")).exists():
                time.sleep(0.47)
            jobs.append(ex.submit(base.fetch, r))
        print("received", sum(j.result() for j in jobs), flush=True)
    out = {
        p.name[:6]: json.loads(gzip.decompress(p.read_bytes()))
        for p in sorted(base.CACHE.glob("*.json.gz"))
    }
    base.save(base.HERE / "later_quotes.json.gz", out)


if __name__ == "__main__":
    main()
