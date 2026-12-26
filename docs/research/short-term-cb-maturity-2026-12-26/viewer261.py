"""Interactive per-bond dissection of the original observed opening prices."""

import json

from fetch261 import HERE, load


def main():
    docs = {r["id"]: r["path"] for r in load("notices.csv") + load("payments.csv")}
    terms = {r["code"]: r for r in load("terms.csv") if r["lead"] == "0"}
    rows = load("frontier.csv")
    for row in rows:
        t = terms[row["code"]]
        row.update(
            tax=docs.get(t["tax_id"], ""),
            notice=docs[t["price_id"]],
            paid=docs[t["result"]],
        )
    rows.sort(key=lambda r: -float(r["break_even_bp"]))
    (HERE / "viewer.html").write_text(
        (HERE / "viewer.template")
        .read_text()
        .replace(
            "__DATA__", json.dumps(rows, ensure_ascii=False, separators=(",", ":"))
        )
    )


if __name__ == "__main__":
    main()
