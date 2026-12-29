"""Capture primary exchange announcements distributed by Eastmoney, not just headlines."""
import gzip
import hashlib
import json
import re
from concurrent.futures import ThreadPoolExecutor
from datetime import date
from pathlib import Path
from time import sleep
from urllib.request import Request, urlopen

HERE = Path(__file__).resolve().parent


def inspect(item):
    d, _, aid = item
    url = ("https://np-cnotice-fund.eastmoney.com/api/content/ann?"
           "client_source=web_fund&show_all=1&art_code="+aid)
    for delay in (.3, 1, 3):
        sleep(delay)
        try:
            raw = urlopen(Request(url, headers={"User-Agent": "Mozilla/5.0",
                          "Referer": "https://fundf10.eastmoney.com/"}), timeout=12).read()
            payload = json.loads(raw)["data"]
            assert payload["art_code"] == aid and payload["notice_date"][:10] == d
            text = re.sub(r"\s+", "", payload["notice_content"])
            dt = date.fromisoformat(d)
            assert f"{dt.year}年{dt.month}月{dt.day}日" in text
            assert all(s in text for s in ("513310", "上海证券交易所", "至收市暂停"))
            return d, dict(url=url, pdf=payload["attach_url"], sha256=hashlib.sha256(raw).hexdigest(),
                           headline=payload["notice_title"], exchangeClosedThroughClose=True)
        except (OSError, ValueError, KeyError, AssertionError) as e:
            problem = str(e)
    raise ValueError((d, aid, problem))


if __name__ == "__main__":
    data = json.loads(gzip.decompress((HERE/"evidence.json.gz").read_bytes()))
    items = [item for item in data["513310"]["notices"]
             if "临时停牌公告" in item[1] and "溢价" not in item[1]]
    with ThreadPoolExecutor(3) as pool:
        proof = dict(pool.map(inspect, items))
    (HERE/"halts.json").write_text(json.dumps(proof, ensure_ascii=False, indent=2)+"\n")
