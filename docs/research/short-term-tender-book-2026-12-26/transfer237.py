"""Corroborate the one missing completion date via the buyer's disclosure."""

from notices237 import HERE, get, query, write


def main():
    blocks = query("2020-09-11", "2020-09-14", "权益变动")
    rows = []
    for b in blocks:
        for x in b["rows"]:
            if x["stock"] == "600039":
                print(x["id"], x["title"])
                rows.append(
                    get(
                        dict(
                            **x,
                            code=x["stock"],
                            date=max(x["stamp"][:10], x["path"].split("/")[1]),
                        )
                    )
                )
    assert rows
    write(HERE / "transfer.json.gz", {"blocks": blocks, "docs": rows})


if __name__ == "__main__":
    main()
