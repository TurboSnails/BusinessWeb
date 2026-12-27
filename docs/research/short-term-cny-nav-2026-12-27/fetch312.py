"""Refresh only when rebuilding the NAV source archive. Public historical unit NAVs."""

import gzip
import hashlib
import json
import sys
import time
from datetime import date
from decimal import Decimal
from pathlib import Path

import requests

ROOT = Path(__file__).resolve().parent


def fetch(cache):
    cache.mkdir(exist_ok=True, parents=True)
    sources = {}

    def get(name, url):
        p = cache / name
        if not p.exists():
            for i in range(4):
                time.sleep(0.6 + i)
                try:
                    r = requests.get(
                        url,
                        headers={
                            "User-Agent": "Mozilla/5.0",
                            "Referer": "https://fundf10.eastmoney.com/"
                            if "eastmoney" in url
                            else url.split("/", 3)[0] + "//" + url.split("/")[2] + "/",
                        },
                        timeout=15,
                    )
                    r.raise_for_status()
                    if len(r.content) > 100:
                        p.write_bytes(r.content)
                        break
                except requests.RequestException:
                    if i == 3:
                        raise
        b = p.read_bytes()
        sources[name] = [url, hashlib.sha256(b).hexdigest()]
        return b.decode()

    out = {}
    for code in ["510300", "510500"]:
        ths = get(
            code + "-ths", f"https://fund.10jqka.com.cn/{code}/json/jsondwjz.json"
        )
        prefix = f"var dwjz_{code}="
        assert ths.startswith(prefix)
        t = {
            date.fromisoformat(d).isoformat(): v
            for d, v in json.loads(ths[len(prefix) :].rstrip(";"))
            if "2014" <= d[:4] <= "2026" and d[4:6] <= "03"
        }
        s = {}
        for y in range(2014, 2027):
            url = f"https://stock.finance.sina.com.cn/fundInfo/api/openapi.php/CaihuiFundInfoService.getNav?symbol={code}&datefrom={y}-01-01&dateto={y}-03-31&page=1&num=100"
            rows = json.loads(get(f"{code}-{y}", url))["result"]["data"]
            assert len(rows["data"]) == int(rows["total_num"]) > 45
            for r in rows["data"]:
                d = r["fbrq"][:10]
                assert d not in s and int(d[:4]) == y and d[5:7] <= "03"
                s[d] = r["jjjz"]
            print(code, y, len(rows["data"]), flush=True)
        e = {}
        raw = json.loads(
            gzip.decompress(
                (
                    ROOT.parent / "etf-adjust-audit-2026-11-30" / "inputs-raw.json.gz"
                ).read_bytes()
            )
        )
        dates = {
            d
            for d, *_ in raw["kline"][code + "_fqt0"]
            if "2014" <= d[:4] <= "2026" and d[5:7] <= "03"
        }
        for d in sorted(dates):
            if d in t and d in s and Decimal(t[d]) == Decimal(s[d]):
                continue
            url = f"https://api.fund.eastmoney.com/f10/lsjz?fundCode={code}&pageIndex=1&pageSize=20&startDate={d}&endDate={d}"
            rows = json.loads(get(f"{code}-{d}-em", url))["Data"]["LSJZList"]
            assert len(rows) == 1 and rows[0]["FSRQ"] == d
            e[d] = rows[0]["DWJZ"]
        out[code] = {"ths": t, "sina": s, "eastmoney": e}
        print(code, len(t), len(s), len(e))
    (ROOT / "nav.json.gz").write_bytes(
        gzip.compress(
            json.dumps(
                {"nav": out, "sources": sources}, sort_keys=True, separators=(",", ":")
            ).encode(),
            mtime=0,
        )
    )


if __name__ == "__main__":
    fetch(Path(sys.argv[1]))
