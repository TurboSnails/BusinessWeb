import json
import subprocess
import sys
import time
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor

from exit283 import HERE, m

sys.path.insert(0, str(HERE.parent / "short-term-cb-auction-2026-12-25"))
import vendor211 as provider


def get(item):
    k, dates = item
    name = ("sh" if k.startswith("11") else "sz") + k
    out = []
    while dates:
        start = min(dates)
        wanted = {d for d in dates if int(d[:4]) <= int(start[:4]) + 1}
        url = f"https://web.ifzq.gtimg.cn/appstock/app/kline/kline?param={name},day,{start},{max(wanted)},640,"
        time.sleep(0.65)
        try:
            response = subprocess.check_output(
                ["curl", "-fsS", "--max-time", "12", "--compressed", url],
                stderr=subprocess.DEVNULL,
            )
            rows = json.loads(response)["data"][name]["day"]
            out.append({"url": url, "rows": [r[:6] for r in rows if r[0] in wanted]})
        except (KeyError, ValueError, TypeError, subprocess.CalledProcessError):
            print("miss", k, start, flush=True)
        dates = dates - wanted
    return k, out


def main():
    data = m.read(HERE / "events.json.gz")
    pairs = defaultdict(set)
    for k, z in data.items():
        for y in z:
            for x in y["trades"]:
                if k == "PA" or x["action"] == "blocked":
                    pairs[x["code"]].update([x["day"], x["mark"]])
    if "--cache" in sys.argv:
        found = defaultdict(list)
        for k, dates in sorted(pairs.items()):
            for path in sorted(provider.CACHE.glob(k + "_*.json")):
                start, end = path.stem.split("_")[1:]
                if end >= "2023-11-01" or not any(start <= d <= end for d in dates):
                    continue
                name = ("sh" if k.startswith("11") else "sz") + k
                rows = m.read(path)["data"][name].get("day", [])
                filtered = [r[:6] for r in rows if r[0] in dates]
                if filtered:
                    found[k].append({"file": path.name, "rows": filtered})
        m.write(HERE / "vendor.json.gz", found)
    vendor = m.read(HERE / "vendor.json.gz")
    if "--update" in sys.argv:
        with ThreadPoolExecutor(3) as pool:
            for k, items in pool.map(get, sorted(pairs.items())):
                if items:
                    vendor.setdefault(k, []).extend(items)
        m.write(HERE / "vendor.json.gz", vendor)
    src = {
        (k, d): (float(a), float(b))
        for k, sets in vendor.items()
        for z in sets
        for d, a, b, *_ in z["rows"]
    }
    check = {}
    em = m.levels(m.read(m.SNAP), pairs, "2023-10-09")
    for k, z in data.items():
        for y in z:
            for x in y["trades"]:
                if k != "PA" and x["action"] != "blocked":
                    continue
                key = x["code"]
                for d, a, b in [
                    (x["day"], x["sell"], x["close"]),
                    (x["mark"], None, x["price"]),
                ]:
                    if (key, d) in check and a is None:
                        continue
                    other = src.get((key, d))
                    check[key, d] = [a, b, other, em[key].get(d, [None])[0]]
    missing = []
    diff = []
    close_diff = []
    for (k, d), (a, b, q, r) in check.items():
        if not q:
            missing.append([k, d])
        elif (a and a != q[0]) or b != q[1]:
            diff.append([k, d, a, b, q])
        if b != r:
            close_diff.append([k, d, b, r])
    pnl = {"em": 0.0, "tencent": 0.0}
    for y in data["PA"]:
        for x in y["trades"]:
            k = x["code"]
            fee = 1.0015 if x["action"] == "rebuy" else 0.9985
            pnl["em"] += x["n"] * (x["sell"] * 0.9985 - em[k][x["mark"]][0] * fee)
            a = src.get((k, x["day"]), (x["sell"], None))[0]
            b = src.get((k, x["mark"]), (None, x["price"]))[1]
            pnl["tencent"] += x["n"] * (a * 0.9985 - b * fee)
    print(
        len(check), len(missing), len(diff), len(close_diff), diff[:3], close_diff[:3]
    )
    m.write(
        HERE / "cross.json",
        {
            "n": len(check),
            "missing": missing,
            "diff": diff,
            "emdiff": close_diff,
            "pa_fixed": pnl,
        },
    )


if __name__ == "__main__":
    main()
