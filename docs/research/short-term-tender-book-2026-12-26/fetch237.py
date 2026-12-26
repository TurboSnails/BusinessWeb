"""Archive the Shanghai Exchange's public daily tender table for dated partial offers."""

import csv
import gzip
import hashlib
import json
import re
import time
from pathlib import Path

import requests

HERE = Path(__file__).resolve().parent
OLD = HERE.parent / "short-term-tender-2026-12-26"
CACHE = Path("/tmp/L237")
LIST = "https://www.sse.com.cn/disclosure/diclosure/tenderoffer/data_1199.js"
QUERY = "https://query.sse.com.cn/commonSoaQuery.do"
SQL = "SSE_JYXXPL_SSGSYYSG_YSY"


def archive(url, cache):
    path = CACHE / cache
    if not path.exists():
        for delay in (0.6, 2, 5):
            try:
                time.sleep(delay)
                res = requests.get(
                    url,
                    headers={
                        "Referer": "https://www.sse.com.cn/disclosure/diclosure/tenderoffer/",
                        "User-Agent": "Mozilla/5.0",
                    },
                    timeout=15,
                )
                res.raise_for_status()
                if url != LIST:
                    assert json.loads(res.content)["result"]
            except (requests.RequestException, ValueError, KeyError, AssertionError):
                if delay == 5:
                    raise
            else:
                path.write_bytes(res.content)
                break
    return path.read_bytes()


def read():
    return json.loads(gzip.decompress((HERE / "sse.json.gz").read_bytes()))


def main():
    CACHE.mkdir(parents=True, exist_ok=True)
    data = archive(LIST, "sh2")
    rows = re.findall(
        r"""companyCode=(\d+)&aoRelated=(\d+)&companyAbbr=([^>]+?)'>[^<>]+</a>",\s*"[^"]*",\s*"([^"]+)",\s*"([^"]+)" """.strip(),
        data.decode(),
    )
    with (OLD / "terms.csv").open() as f:
        terms = list(csv.DictReader(f))
    records = []
    for t in terms:
        if t["scope"] != "partial" or not t["expiry"] or not t["code"].startswith("6"):
            continue
        [(code, oid, abbr, start, last)] = [
            (c, o, a, s, e)
            for c, o, a, s, e in rows
            if c == t["code"] and t["published"] <= e <= t["expiry"]
        ]
        url = (
            requests.Request(
                "GET",
                QUERY,
                params={
                    "sqlId": SQL,
                    "companyCode": code,
                    "aoRelated": oid,
                    "companyAbbr": abbr,
                },
            )
            .prepare()
            .url
        )
        raw = archive(url, oid + ".json")
        result = json.loads(raw)
        assert len(result["result"]) == result["pageHelp"]["total"]
        assert all(
            r["companyCode"] == code and start <= r["aoDate"] <= last
            for r in result["result"]
        )
        records.append(
            {
                "id": t["id"],
                "code": code,
                "oid": oid,
                "start": start,
                "end": last,
                "url": url,
                "sha256": hashlib.sha256(raw).hexdigest(),
                "daily": [
                    {
                        k: r[k]
                        for k in (
                            "aoDate",
                            "aoClass",
                            "allShares",
                            "allAccounts",
                            "todayShareTotal",
                            "todayWithdrawShare",
                            "todayAccountTotal",
                            "todayWithdrawAccount",
                        )
                    }
                    for r in result["result"]
                ],
            }
        )
        print(oid, len(records), flush=True)
    assert len(records) == 29
    obj = {"url": LIST, "sha256": hashlib.sha256(data).hexdigest(), "records": records}
    (HERE / "sse.json.gz").write_bytes(
        gzip.compress(json.dumps(obj, ensure_ascii=False).encode(), mtime=0)
    )


if __name__ == "__main__":
    main()
