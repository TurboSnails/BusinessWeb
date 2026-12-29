"""Independent public filings mirror for unavailable CNINFO offering circulars."""

import json
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import date, timedelta
from hashlib import sha256

import requests
from fetch383 import CACHE, ROOT


def lookup(item):
    k, r = item
    d = date.fromisoformat(r["sub"])
    p = {
        "stock_list": r["stock"],
        "ann_type": "A",
        "page_index": 1,
        "page_size": 50,
        "sr": -1,
        "begin_time": str(d - timedelta(days=10)),
        "end_time": str(d),
    }
    q = CACHE / (k + "-em.list")
    time.sleep(0.6)
    if not q.exists():
        v = requests.get(
            "https://np-anotice-stock.eastmoney.com/api/security/ann",
            params=p,
            timeout=20,
        )
        v.raise_for_status()
        q.write_bytes(v.content)
    candidates = [
        x
        for x in json.loads(q.read_bytes())["data"]["list"]
        if "债券发行公告" in x["title"]
        and "更正" not in x["title"]
        and "取消" not in x["title"]
    ]
    matches = [x for x in candidates if "更新" in x["title"]] or candidates
    if len(matches) != 1:
        print(k, [x["title"] for x in candidates], flush=True)
        return k, None
    x = matches[0]
    path = "https://pdf.dfcfw.com/pdf/H2_" + x["art_code"] + "_1.pdf"
    target = CACHE / (k + "-em.pdf")
    if not target.exists():
        time.sleep(0.6)
        doc = requests.get(path, timeout=30)
        assert doc.content.startswith(b"%PDF"), path
        target.write_bytes(doc.content)
    return k, {
        "title": x["title"],
        "date": x["notice_date"][:10],
        "url": path,
        "sha": sha256(target.read_bytes()).hexdigest(),
    }


if __name__ == "__main__":
    proof = json.loads((ROOT / "proof.json").read_text())
    todo = [(k, r) for k, r in proof.items() if not r["offerHash"] or r.get("mirror")]
    with ThreadPoolExecutor(2) as pool:
        results = dict(pool.map(lookup, todo))
    (ROOT / "mirror.json").write_text(
        json.dumps(results, indent=2, ensure_ascii=False) + "\n"
    )
    print(len(results))
