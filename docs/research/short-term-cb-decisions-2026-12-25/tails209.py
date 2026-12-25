"""Cross-check the largest R5 gains and losses against the issuer PDFs."""

import sys
import time
from concurrent.futures import ThreadPoolExecutor

from audit209 import check, f
from events209 import HERE, load, read, write


def main():
    orders = read(HERE / "accounts.json.gz")["R5"]["primary"]["orders"]
    orders.sort(key=lambda r: r["pnl"])
    ids = {o["id"] for o in orders[:10] + orders[-10:]}
    z = load()
    rows = z[z.status.eq("ok") & z.id.isin(ids)]
    assert len(rows) == 20
    jobs = []
    with ThreadPoolExecutor(3) as pool:
        for r in rows.itertuples():
            time.sleep(0.4)
            jobs.append(pool.submit(f.load, f.PDF + r.path))
    for job in jobs:
        job.result()
    reports = [check(r) for r in rows.itertuples()]
    write(HERE / "tails.json", reports)
    print(
        len(reports),
        sum(v["found"] for v in reports),
        sum(v["mentions"] >= 2 for v in reports),
    )


if __name__ == "__main__":
    if len(sys.argv) > 1:
        sys.path.append(sys.argv[1])
    main()
