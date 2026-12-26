"""Coverage probe. Report-only disclosures cannot be added as new signals."""

import re
from collections import defaultdict

from fetch248 import HERE, f, query

# isort: split

from classify248 import companies, normalize, save
from pdf248 import candidates
from timing248 import day


def key(v):
    return v["stock"], day(v)[:4]


def main():
    inputs = {}
    for i, word in enumerate(["转换公司债券 跟踪评级", "转债 评级"]):
        dest = HERE / f"reports{i}.json.gz"
        if not dest.exists():
            f.write(dest, query("2018-01-01", "2026-10-31", word))
        for group in f.read(dest):
            for r in group["rows"]:
                inputs[r["id"]] = r
    issuers = companies()
    reports = defaultdict(list)
    for v in inputs.values():
        title = normalize(v["title"])
        if (
            v["stock"] not in issuers
            or not re.search("跟踪.{0,5}评级报告", title)
            or re.search("公告|关于|补充|修订|更正|意见|可交换|受托|更改", title)
        ):
            continue
        if not re.search("转债|可转|转换公司", title):
            continue
        if v["path"].startswith("finalpage/"):
            reports[key(v)].append(v)
    bykey = defaultdict(list)
    for r in candidates():
        bykey[key(r)].append(r)
    out = []
    for s, y in sorted(reports.keys() | bykey.keys()):
        x = reports[s, y]
        z = bykey[s, y]
        out.append(
            {
                "stock": s,
                "year": y,
                "report": " ".join(sorted(v["id"] for v in x)),
                "result": " ".join(sorted(v["id"] for v in z)),
                "first_report": min(map(day, x), default=""),
                "first_result": min(map(day, z), default=""),
            }
        )
    save(HERE / "coverage.csv", out)
    print(
        len(out),
        sum(bool(r["report"]) for r in out),
        sum(bool(r["result"] and r["report"]) for r in out),
    )


if __name__ == "__main__":
    main()
