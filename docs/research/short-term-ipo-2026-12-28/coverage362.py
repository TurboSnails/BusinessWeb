"""Cross-check the listing roster and restore seven IPOs with contemporary notices."""

import hashlib
import json
import re
import sys
from pathlib import Path

import pandas as pd
from draw362 import read, valid, write
from notices362 import MISSING
from source362 import END, HERE, local, store


def roster():
    assert pd.Timestamp(END) <= store.lockbox_start("cn")
    sec = pd.read_parquet(
        store.market_dir("cn") / "securities.parquet",
        columns=["code", "list_date"],
        filters=[("list_date", "<", pd.Timestamp(END))],
    )
    s = sec.loc[
        (sec.code.str.startswith("688") & (sec.list_date >= "2019-07-22"))
        | (sec.code.str.startswith(("300", "301")) & (sec.list_date >= "2020-08-24"))
    ]
    assert s.code.is_unique
    return dict(zip(s.code, s.list_date.dt.strftime("%Y-%m-%d"), strict=True))


def rebuild(cache):
    import pymupdf
    from restore362 import extract

    registry = roster()
    initial = {
        r["SECURITY_CODE"]: r["LISTING_DATE"][:10]
        for r in read(HERE / "inputs.json.gz")
        if not r["SECURITY_CODE"].startswith("689")
    }
    assert all(registry[k] == v for k, v in initial.items())
    assert set(registry) - set(initial) == set(MISSING) | {"688287", "301192", "301321"}
    write(HERE / "roster.json.gz", registry)
    links = {}
    for f in cache.glob("*.json"):
        for r in json.loads(f.read_bytes())["announcements"] or []:
            if r["secCode"] not in MISSING:
                continue
            title = re.sub(r"</?em>|\s", "", r["announcementTitle"])
            for k in ("上市发行公告", "中签率公告", "中签结果公告"):
                if k in title and "债" not in title:
                    links.setdefault(r["secCode"], {})[k] = r["adjunctUrl"]
    add = []
    for code, values in json.loads((HERE / "extra.json").read_bytes()).items():
        name, sub, price, cap, n, wins = values
        paths = links[code]
        assert len(paths) == 3
        docs = {}
        for key, path in paths.items():
            p = cache / path.split("/")[-1].lower()
            with pymupdf.open(p) as pdf:
                raw = "\n".join(pdf[i].get_text() for i in range(min(30, len(pdf))))
            docs[key] = {
                "path": path,
                "sha256": hashlib.sha256(p.read_bytes()).hexdigest(),
            }
            clean = re.sub(r"[\s,，]", "", raw)
            if key == "中签结果公告":
                assert str(wins) in clean
                terms = extract(raw)
            if key == "中签率公告":
                assert str(n) in clean
            if key == "上市发行公告":
                assert str(cap) in clean and str(price) in clean
        r = {
            "SECURITY_CODE": code,
            "SECURITY_NAME": name,
            "MARKET_TYPE_NEW": "科创板" if code.startswith("6") else "创业板注册制",
            "APPLY_DATE": sub,
            "LISTING_DATE": registry[code],
            "BALLOT_PAY_DATE": MISSING[code],
            "ISSUE_PRICE": price,
            "MZYQ_PAY_FUND": price * 500,
            "ONLINE_APPLY_UPPER": cap,
            "TOP_APPLY_MARKETCAP": cap / 1000,
            "ONLINE_VA_SHARES": n / 20,
            "ONLINE_ISSUE_NUM": wins * 500,
            "ONLINE_ISSUE_LWR": wins / n * 100,
            "BALLOT_NUM": ",".join(terms),
            "docs": docs,
        }
        print(code, valid(r, terms), len(terms), flush=True)
        assert valid(r, terms)
        add.append(r)
    assert set(MISSING) == {r["SECURITY_CODE"] for r in add}
    for r in local(add):
        r.update(OPEN_PRICE=r["local"]["open"], CLOSE_PRICE=r["local"]["close"])
    write(HERE / "extra.json.gz", add)


if __name__ == "__main__":
    rebuild(Path(sys.argv[1]))
