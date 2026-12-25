"""PDF provenance; content tags describe text, never select a trade."""

import hashlib
import re
from collections import Counter

from fetch215 import cache, write
from source215 import clean, records


def checks(i, r):
    file = cache / (i + ".pdf")
    txt = file.with_suffix(".txt")
    t = clean(txt.read_text()) if txt.exists() else ""
    row = {
        "id": i,
        "code": r["code"],
        "date": r["date"],
        "path": r["path"],
        "sha": hashlib.sha256(file.read_bytes()).hexdigest() if file.exists() else None,
        "chars": len(t),
    }
    tags = {
        "exchange": "集中竞价|二级市场|竞价交易",
        "other": "大宗交易|协议转让",
        "checked_exchange": r"集中交易[√☑✓]|[√☑✓]通过证券交易所的集中交易",
        "checked_block": r"大宗交易[√☑✓]|[√☑✓]通过证券交易所的大宗交易",
        "plans": "拟增持|计划增持|后续增持计划|未来.{0,12}增持计划|继续增持",
        "amount": "增持金额|增持总金额|成交金额|增持资金|增持均价|成交均价",
        "many_dates": None,
        "threshold": "[12](?:\\.0+)?%",
        "unreadable": None,
    }
    dates = {m[0] for m in re.finditer(r"20\d\d年\d{1,2}月\d{1,2}日", t)}
    flags = {k: bool(re.search(pattern, t)) for k, pattern in tags.items() if pattern}
    flags.update(
        h_share="H股" in t,
        issue=bool(re.search("非公开发行|认购本次|本次认购|向特定对象发行", t)),
        transfer="非交易过户" in t,
    )
    flags.update(unreadable=len(t) < 100, many_dates=len(dates) > 1)
    return dict(
        **row, **flags, amount_unclear=not flags["amount"] or flags["many_dates"]
    )


def main():
    data = records()
    ordered = sorted(data, key=lambda k: hashlib.sha256(k.encode()).hexdigest())
    pdfs = [checks(i, data[i]) for i in ordered]
    stats = Counter(k for r in pdfs for k, v in r.items() if v is True)
    print(len(pdfs), stats)
    write("pdf.json.gz", pdfs)
    write(
        "audit.json",
        {
            "total": len(pdfs),
            "fetched": sum(bool(r["sha"]) for r in pdfs),
            "tags": stats,
            "manual": ordered[:30],
        },
    )


if __name__ == "__main__":
    main()
