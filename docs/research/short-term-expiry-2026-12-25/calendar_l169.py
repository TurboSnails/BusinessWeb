"""Optional online verification of L-169's pinned CFFEX dates. No quotes downloaded."""
import csv
import re
import subprocess
import xml.etree.ElementTree as ET
from concurrent.futures import ThreadPoolExecutor
from datetime import date
from pathlib import Path

FILE = Path(__file__).with_name("cffex.csv")
ROOT = "http://www.cffex.com.cn"


def read(url):
    return subprocess.check_output(["curl", "-fsSL", "--max-time", "25", "--retry", "2", url])


def notice(url):
    page = re.sub(r"<[^>]*>|&nbsp;|\s", "", read(url).decode())
    m = re.search(r"IF(\d{4}).{1,24}IC\1合约于(\d+)年(\d+)月(\d+)日进行交割", page)
    if not m:
        raise ValueError((url, re.findall(r"IF.{4,65}", page)[:3]))
    code, year, month, day = m.groups()
    return [(code, date(int(year), int(month), int(day)).isoformat(), url)]


def quarter(url):
    contracts = {}
    for doc in ET.fromstring(read(url)).findall("doc"):
        match = re.fullmatch(r"(IF|IC)(\d{4})最后交易日", doc.findtext("title").strip())
        if match and match[2] <= "2611":
            contracts.setdefault(match[2], {})[match[1]] = doc.findtext("pubdate")
    rows = []
    for code, pair in contracts.items():
        if pair["IF"] != pair["IC"]:
            raise ValueError((code, pair))
        rows.append((code, pair["IF"], url))
    return rows


def collect():
    # Use the frozen notice links on subsequent runs as archive pagination changes.
    if FILE.exists():
        with FILE.open() as src:
            links = {r["url"] for r in csv.DictReader(src) if "/jystz/" in r["url"]}
    else:
        links = set()
        for i in range(70, 84):
            html = read(f"{ROOT}/cn/jystz_{i}.html").decode()
            for link, code in re.findall(r'href="(/cn/jystz/[^"]+)" title="关于IF(\d{4})[^"]+交割的通知"', html):
                if "1505" <= code <= "1612":
                    links.add(ROOT + link)
    xml = [f"{ROOT}/sj/jyrl/{y}{m:02}/index_6782.xml"
           for y in range(2017, 2027) for m in (2, 5, 8, 11)]
    with ThreadPoolExecutor(3) as pool:
        groups = list(pool.map(notice, sorted(links))) + list(pool.map(quarter, xml))
    rows = sorted(row for group in groups for row in group)
    assert len(rows) == len(set(row[0] for row in rows)) == 139, [r[0] for r in rows]
    return rows


if __name__ == "__main__":
    data = collect()
    if FILE.exists():
        with FILE.open() as src:
            assert list(csv.reader(src))[1:] == [list(row) for row in data]
    else:
        with FILE.open("x") as out:
            csv.writer(out, lineterminator="\n").writerows([("yymm", "expiry", "url"), *data])
    print("CFFEX IF and IC dates checked:", len(data))
