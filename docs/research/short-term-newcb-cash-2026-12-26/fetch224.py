"""Archive public 511990 quotes and per-100-share distributions. Offline replay is separate."""

import gzip
import hashlib
import json
import re
import sys
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path

import requests

ROOT = Path(__file__).resolve().parent
FROM = "2017-05-22"
END = "2026-11-27"
SINA = "https://money.finance.sina.com.cn/quotes_service/api/json_v2.php/CN_MarketData.getKLineData?symbol=sh511990&scale="
FUND = "https://fund.eastmoney.com/pingzhongdata/511990.js"
QQ = "https://web.ifzq.gtimg.cn/appstock/app/fqkline/get?param=sh511990,day,{},{},640,"


def compile_data(cache):
    cache.mkdir(exist_ok=True, parents=True)
    log = {}

    def get(name, url):
        file = cache / name
        if not file.exists():
            for i in range(3):
                time.sleep(i + 0.6)
                try:
                    r = requests.get(
                        url,
                        headers={
                            "Referer": "https://finance.sina.com.cn/"
                            if name != "fundJS"
                            else "https://fundf10.eastmoney.com/",
                            "User-Agent": "Mozilla/5.0",
                        },
                        timeout=25,
                    )
                    r.raise_for_status()
                    if name != "fundJS":
                        assert r.json()
                    file.write_bytes(r.content)
                    break
                except requests.RequestException:
                    if i == 2:
                        raise
        data = file.read_bytes()
        log[name] = {"url": url, "hash": hashlib.sha256(data).hexdigest()}
        return data.decode("utf-8-sig")

    def sina(name, spec, start):
        rows = json.loads(get(name, SINA + spec))
        return [
            [r[k] for k in ["day", "open", "close", "high", "low", "volume"]]
            for r in rows
            if start <= r["day"][:10] <= END
        ]

    price = sina("sina", "240&ma=no&datalen=7000", FROM)
    bars = sina("min", "60&ma=no&datalen=5000", "2022-09-01")
    source = get("fundJS", FUND)
    assert "511990" in source
    pay = json.loads(re.search("var Data_millionCopiesIncome.*?=(.*?);", source)[1])
    income = []
    for t, y in pay:
        d = (
            datetime.fromtimestamp(t / 1000, timezone(timedelta(hours=8)))
            .date()
            .isoformat()
        )
        if FROM <= d <= END:
            income.append([d, y])
    qq = []
    for year in range(2017, 2027, 2):
        left = max(FROM, f"{year}-01-01")
        right = min(END, f"{year + 1}-12-31")
        rows = json.loads(get(str(year), QQ.format(left, right)))["data"]["sh511990"][
            "day"
        ]
        qq.extend([a[:6] for a in rows if left <= a[0] <= right])
    print(len(price), len(qq), len(income), len(bars))
    obj = {"source": log, "sina": price, "qq": qq, "income": income, "hour": bars}
    (ROOT / "inputs.json.gz").write_bytes(
        gzip.compress(json.dumps(obj, separators=(",", ":")).encode(), mtime=0)
    )


if __name__ == "__main__":
    compile_data(Path(sys.argv[1]))
