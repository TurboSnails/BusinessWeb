"""Repair missing indexed titles from issuer-specific results and verify source hashes."""

import time
from pathlib import Path

from extra197 import cached, find
from fetch197 import CACHE, HERE, index, read, retrieve, universe, write


def main():
    pool = universe()
    allrows = read(HERE / "extra.json.gz")
    allrows.update(read(HERE / "notices.json.gz"))
    for k in ["123099", "123100", "127034", "128072", "113505"]:
        u = pool[k]
        if k not in find(pool, cached()):
            index(u["issue"], u["list"], "发行结果")
    rows = find(pool, cached())
    for k, title, link in [
        (
            "113505",
            "公开发行可转换公司债券发行结果暨更正公告",
            "finalpage/2018-03-10/1204468395.PDF",
        ),
        (
            "128072",
            "公开发行可转换公司债券网上中签结果公告",
            "finalpage/2019-08-24/1206569998.PDF",
        ),
    ]:
        rows[k] = {
            "title": title,
            "path": link,
            "date": link.split("/")[1],
            "stock": pool[k]["stock"],
        }
    out = {}
    for k, r in rows.items():
        if k in allrows and "hash" in allrows[k]:
            continue
        if not (CACHE / Path(r["path"]).name.lower()).exists():
            time.sleep(0.55)
        out[k] = retrieve(k, r)
    print(len(out))
    write(HERE / "recovered.json.gz", out)


if __name__ == "__main__":
    main()
