"""Post-test check of all possible open/close fills against Tencent unadjusted bars."""

import json
import subprocess
import time
from concurrent.futures import ThreadPoolExecutor

from fetch261 import DS, HERE, IX, f, load, save
from run261 import Q

dest = HERE / "tencent.json.gz"
cache = f.read(dest) if dest.exists() else {}


def get(r):
    k, t = r["code"], r["last"]
    if k in cache:
        return k, cache[k]
    symbol = ("sh" if k.startswith("11") else "sz") + k
    url = f"https://web.ifzq.gtimg.cn/appstock/app/kline/kline?param={symbol},day,{DS[IX[t] - 6]},{t},640,"
    time.sleep(0.45)
    raw = subprocess.check_output(
        ["curl", "-fsSL", "--compressed", "--max-time", "20", "--retry", "2", url]
    )
    v = json.loads(raw)["data"][symbol]
    return k, {"url": url, "days": [q[:6] for q in v.get("day", [])]}


def main():
    rows = [r for r in load("terms.csv") if r["lead"] == "0" and r["last"]]
    with ThreadPoolExecutor(4) as pool:
        for k, item in pool.map(get, rows):
            cache[k] = item
            f.write(dest, cache)
    checks = []
    for r in rows:
        k = r["code"]
        for d in [DS[IX[r["last"]] - i] for i in [6, 5, 1, 0]]:
            y = next((q for q in cache[k]["days"] if q[0] == d), None)
            x = Q[k].get(d)
            rec = {
                "code": k,
                "day": d,
                "op": x[0] if x else "",
                "cl": x[1] if x else "",
                "other_op": y[1] if y else "",
                "other_cl": y[2] if y else "",
                "ratio": x[2] / float(y[5]) if x and y and float(y[5]) > 0 else "",
                "match": bool(x and y and x[0] == float(y[1]) and x[1] == float(y[2])),
            }
            checks.append(rec)
    save("check.csv", checks)
    print(len(checks), sum(r["match"] for r in checks))


if __name__ == "__main__":
    main()
