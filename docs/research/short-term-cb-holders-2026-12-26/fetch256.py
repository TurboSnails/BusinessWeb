"""Find primary issuer reports for a fixed list of bonds. Retain only bond facts."""

import csv
import hashlib
import json
import re
import subprocess
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import date, timedelta
from pathlib import Path

HERE = Path(__file__).resolve().parent
CACHE = Path("/tmp/L256")
CACHE.mkdir(exist_ok=True)
BASE = HERE.parent
SRC = BASE / "short-term-cb-index-2026-12-25"
PAR = BASE / "short-term-cb-parity-2026-12-25"
sys.path[:0] = [str(SRC), str(BASE / "short-term-cb-supply-2026-12-25")]
import fetch197 as f
import pcf207
from pcf207 import m, read

days = pcf207.days

f.CACHE = CACHE


def save(name, rows):
    with (HERE / name).open("w", newline="") as h:
        w = csv.DictWriter(h, list(rows[0]), lineterminator="\n")
        w.writeheader()
        w.writerows(rows)


def targets():
    s = {r["SECURITY_CODE"]: r for r in read(m.SNAP)["cb_list"]}
    items = {}
    pairs = []
    for day, g in read(SRC / "orders.json.gz")["M1P"].items():
        if day[5:7] not in ["01", "07"]:
            continue
        when = (
            str(int(day[:4]) - 1) + "-12-31" if day[5:7] == "01" else day[:4] + "-06-30"
        )
        for k, peers in g["matches"].items():
            old = peers[0]
            pairs.append({"day": day, "when": when, "code": k, "peer": old})
            for key, kind in [(k, "new"), (old, "old"), (k, "issue")]:
                x = s[key]
                items[kind + key + when] = {
                    "kind": kind,
                    "code": key,
                    "stock": x["CONVERT_STOCK_CODE"],
                    "name": x["SECURITY_NAME_ABBR"],
                    "listed": x["LISTING_DATE"][:10],
                    "when": when,
                }
    assert len(pairs) == 60
    save("pairs.csv", pairs)
    return list(items.values())


def find(r, org):
    k = r["stock"]
    sh = k.startswith("6")
    start = date.fromisoformat(r["when"])
    issue = r["kind"] == "issue"
    if issue:
        d = date.fromisoformat(r["listed"])
        lo, hi = d - timedelta(days=28), d
        key = "上市公告"
    else:
        lo, hi = (
            start + timedelta(days=1),
            start + timedelta(days=130 if start.month == 12 else 68),
        )
        key = "年度报告" if start.month == 12 else "半年度报告"
    p = {
        "pageNum": 1,
        "pageSize": 30,
        "column": "sse" if sh else "szse",
        "plate": "sh" if sh else "sz",
        "tabName": "fulltext",
        "stock": k + "," + org.get(k, ""),
        "searchkey": key,
        "secid": "",
        "category": "",
        "trade": "",
        "seDate": f"{lo}~{hi}",
        "sortName": "",
        "sortType": "",
        "isHLtitle": "false",
    }
    time.sleep(0.42)
    raw = f.load(f.BASE, p).read_bytes()
    z = json.loads(raw)
    candidates = []
    for v in z["announcements"] or []:
        t = re.sub(r"\s+", "", v["announcementTitle"])
        if v["secCode"] != k or re.search(
            "更正|补充|提示|摘要|意见|英文|修订|延期|取消|批准|说明|审计|董事|監事|监事|审议|回复|保荐",
            t,
        ):
            continue
        if issue and ("上市公告" not in t or not re.search("转债|可转换", t)):
            continue
        if not issue and (key not in t or str(start.year) not in t):
            continue
        candidates.append([v["announcementId"], v["adjunctUrl"], t])
    return dict(**r, options=candidates, hash=hashlib.sha256(raw).hexdigest())


def main():
    codes = CACHE / "codes.json"
    if not codes.exists():
        codes.write_bytes(
            subprocess.check_output(
                [
                    "curl",
                    "-fsSL",
                    "--compressed",
                    "https://www.cninfo.com.cn/new/data/szse_stock.json",
                ]
            )
        )
    org = {v["code"]: v["orgId"] for v in json.loads(codes.read_bytes())["stockList"]}
    ts = targets()
    print(len(ts), [r["stock"] for r in ts if r["stock"] not in org], flush=True)
    with ThreadPoolExecutor(3) as pool:
        for i, r in enumerate(pool.map(lambda x: find(x, org), ts)):
            (CACHE / f"row{i:03d}.meta").write_text(json.dumps(r, ensure_ascii=False))
            if i < 4 or len(r["options"]) != 1:
                print(i, r["code"], r["options"], flush=True)
    m.write(
        HERE / "reports.json.gz",
        [json.loads((CACHE / f"row{i:03d}.meta").read_text()) for i in range(len(ts))],
    )


if __name__ == "__main__":
    main()
