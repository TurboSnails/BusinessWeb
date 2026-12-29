"""Optional source refresh. The offline study reads the frozen, dated event extract."""
import gzip
import hashlib
import html
import json
from datetime import datetime
from pathlib import Path
from urllib.request import Request, urlopen

HERE = Path(__file__).resolve().parent
DATA = HERE.parent / "short-term-bond-end-2026-12-25/data"
FUNDS = ("TLT", "IEF", "SHY")


def iso(value):
    return datetime.strptime(str(value), "%Y%m%d").date().isoformat()


def extract(raw):
    source = html.unescape(raw.decode("utf-8", errors="replace"))
    i = source.index('"exDate":{')
    tab = json.JSONDecoder().raw_decode(source[source.rindex("{", 0, i):])[0]
    fields = ("exDate", "recordDate", "payableDate", "totalDistribution")
    items = zip(*(tab[key]["value"] for key in fields), strict=True)
    return sorted([iso(x), iso(r), iso(p), float(c)] for x, r, p, c in items
                  if iso(x) <= "2026-11-27")


if __name__ == "__main__":
    funds = json.loads(gzip.decompress((DATA / "cash.json.gz").read_bytes()))
    out = {}
    for sym in FUNDS:
        url = funds[sym]["url"]
        raw = urlopen(Request(url, headers={"User-Agent": "Mozilla/5.0"}), timeout=30).read()
        events = extract(raw)
        assert {x: c for x, _, _, c in events} == funds[sym]["div"]
        out[sym] = dict(url=url, sha256=hashlib.sha256(raw).hexdigest(), events=events)
        print(sym, len(events), events[0], events[-1])
    (HERE / "payments.json").write_text(json.dumps(out, indent=1) + "\n")
