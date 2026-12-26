"""Offline last-week reconstruction, same denominator as the issuer on expiry."""

import csv
import json

from fetch237 import HERE, read


def rows(name):
    with (HERE / (name + ".csv")).open() as f:
        return list(csv.DictReader(f))


def main():
    book = {r["id"]: r for r in read()["records"]}
    trades = {r["id"]: r for r in rows("trades") if r["scenario"] == "main"}
    timing = {r["id"]: r for r in rows("timing")}
    data = []
    for r in rows("forecast_audit"):
        key = r["id"]
        t = book[key]
        days = sorted(t["daily"], key=lambda x: x["aoDate"])[-7:]
        x = {
            "id": key,
            "code": r["code"],
            "end": t["end"],
            "days": [[a["aoDate"], a["allShares"]] for a in days],
            "cap": int(r["cap"]),
            "count": int(r["shares"]),
            "pred": float(r["predicted"]) if r["predicted"] else None,
            "take": r["eligible"] == "True" and r["take"] == "True",
            "offer": r["offer"],
            "close": r["close"],
            "date": r["day"],
            "url": t["url"],
        }
        if key in trades:
            a = trades[key]
            b = timing[key]
            x.update(
                net=float(a["net"]),
                later=float(b["net"]),
                done=b["done_by"],
                exit=a["exit"],
                shift=b["shifted"],
                proof=b["evidence"],
                result="https://static.cninfo.com.cn/finalpage/"
                + a["release"]
                + "/"
                + a["result_id"]
                + ".PDF",
            )
        data.append(x)
    template = (HERE / "viewer.template").read_text()
    (HERE / "viewer.html").write_text(template.replace("__DATA__", json.dumps(data)))


if __name__ == "__main__":
    main()
