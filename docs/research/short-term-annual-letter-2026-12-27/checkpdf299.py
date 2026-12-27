"""Cross-check sampled titles against text extracted by pdf299 and extra299."""

import gzip
import json
import re
from collections import defaultdict
from hashlib import sha256
from pathlib import Path

from titles299 import HERE, classify


def check():
    cache = Path("/tmp/bw299/pdf")
    primary = json.loads((HERE / "pdf.json").read_text())
    extra = json.loads((HERE / "extra-pdf.json").read_text())
    by_id = {r["id"]: r for r in primary}
    items = {r["id"]: r for r in primary + extra}
    pairs = [(r, by_id[r["paired"]]) for r in primary if r["paired"]]

    def key(r):
        return r["code"], r["date"][:4]

    def match(a, b):
        return (
            key(a) == key(b)
            and a["numbers"] == b["numbers"]
            and len(a["numbers"]) == 1
            and a["date"] > b["date"]
        )

    docs = defaultdict(list)
    for r in extra:
        docs[key(r)].append(r)
    pages = json.loads(gzip.decompress((HERE / "pages.json.gz").read_bytes()))
    missing = {
        r["id"]
        for page in pages
        for r in page["rows"]
        if classify(r["code"], r["title"]) == "delay"
        and any(
            d["code"] == r["code"]
            and d["date"][:4] == r["stamp"][:4]
            and d["date"] > r["stamp"][:10]
            for d in extra
        )
    } - {r["id"] for r in extra}
    result = {
        "sample": len(primary),
        "supplement": len(extra),
        "distinct": len(items),
        "linked": len(pairs),
        "matched": sum(match(*p) for p in pairs),
        "extraGroups": len(docs),
        "matchedGroups": sum(
            len(g) > 1 and all(match(a, b) for a, b in zip(g[1:], g))
            for g in (sorted(rs, key=lambda r: r["date"]) for rs in docs.values())
        ),
        "missingEarlier": sorted(missing),
        "unverified": [],
        "priorYearNotFound": [],
    }
    for i, r in items.items():
        text = (cache / (i + ".txt")).read_text()
        assert sha256((cache / (i + ".pdf")).read_bytes()).hexdigest() == r["sha256"]
        delayed = r["rule"] in ["delay", "D1", "D2", "linked"]
        if not (
            r["check"]
            and r["code"] in text[:700]
            and re.search("交易所|上交所|深交所|贵所", text[:1300])
            and bool(re.search("延期|延迟|延后|推迟|延长", text[:140])) == delayed
        ):
            result["unverified"].append(i)
        if str(int(r["date"][:4]) - 1) not in text[:1000]:
            result["priorYearNotFound"].append(i)
    print(result)
    (HERE / "proof.json").write_text(json.dumps(result, indent=2) + "\n")


if __name__ == "__main__":
    check()
