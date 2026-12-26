"""Audit apparent maturity cohorts and export only the bonds in scope."""

import re
from datetime import date, timedelta

from fetch261 import DS, HERE, f, m, market, notices, read, roster, save


def main():
    _, q, em, _ = market()
    info = roster()
    data = {}
    for k, r in info.items():
        data[k] = {
            d: [*v, em[k].get(d, [None])[0]]
            for d, v in sorted(q[k].items())
            if abs((date.fromisoformat(d) - date.fromisoformat(r["expiry"])).days) <= 60
        }
    f.write(HERE / "quotes.json.gz", data)
    rows = []
    for x in read(m.SNAP)["cb_list"]:
        k = x["SECURITY_CODE"]
        if not x["LISTING_DATE"] or k.startswith("404"):
            continue
        rates = re.findall(
            r"\d+(?:\.\d+)?%",
            re.sub(
                r"不超过\s*\d+(?:\.\d+)?\s*%",
                "",
                (x["INTEREST_RATE_EXPLAIN"] or "").replace(" ", ""),
            ),
        )
        d = x["VALUE_DATE"][:10]
        if len(rates) not in (5, 6):
            est = ""
        else:
            est = str(int(d[:4]) + len(rates)) + d[4:]
        if k not in info and not (
            "2023" <= est <= "2026-10-31" or (not est and "2017" <= d <= "2021-10-31")
        ):
            continue
        end = max(q.get(k, {}), default="")
        col = max(em.get(k, {}), default="")
        exp = (x["EXPIRE_DATE"] or "")[:10]
        rows.append(
            {
                "code": k,
                "name": x["SECURITY_NAME_ABBR"],
                "start": d,
                "estimate": est,
                "expiry": exp,
                "last_quote": end,
                "last_em": col,
                "screen": int(k in info),
            }
        )
    save("cohort.csv", rows)
    print("no quote", [(k, x["name"]) for k, x in info.items() if not data[k]])
    index = [
        x
        for p in sorted(HERE.glob("index[0-3].json.gz"))
        for c in read(p)
        for x in c["rows"]
    ]
    seen = {r["id"] for r in notices(index)}
    extra = {}
    for x in index:
        if (
            x["id"] in seen
            or x["stamp"] < "2022-12"
            or not re.search("转债|可转换|转[0-9]", x["title"])
            or re.search("理财|闲置|募集资金|美元", x["title"])
        ):
            continue
        extra[x["id"]] = x
    save("extra.csv", list(extra.values()))
    print(
        len(rows),
        "unexplained",
        [
            (x["code"], x["name"], x["estimate"], x["expiry"], x["last_quote"])
            for x in rows
            if not x["screen"]
            and (
                not x["estimate"]
                or not x["last_quote"]
                or x["last_quote"]
                >= str(date.fromisoformat(x["estimate"]) - timedelta(days=30))
            )
        ],
    )
    print("extra", len(extra), len({x["stock"] for x in extra.values()}), DS[-1])


if __name__ == "__main__":
    main()
