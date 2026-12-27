import re

from fetch306 import CACHE, HERE, f

# isort: split

import pdf292 as pdf
from events209 import read


def roster():
    rows = {
        r["id"]: dict(**r, day=max(r["stamp"][:10], r["path"].split("/")[1]))
        for p in read(HERE / "index.json.gz")
        for r in p["rows"]
        if re.match("^[03][0-9]{5}$", r["stock"])
        and r["path"].lower().endswith(".pdf")
        and re.search("暂停转股|停止转股|恢复转股|转股停牌|转股连续停牌", r["title"])
        and not re.search("回售|赎回|到期|终止上市", r["title"])
    }
    return sorted(rows.values(), key=lambda r: (r["day"], r["id"]))


if __name__ == "__main__":
    pdf.CACHE = f.CACHE = CACHE
    pdf.HERE = HERE
    rows = roster()
    pdf.process(rows)
    pdf.save("notices.csv", rows)
