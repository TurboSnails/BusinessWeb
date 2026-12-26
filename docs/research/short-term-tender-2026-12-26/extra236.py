from source236 import CACHE, HERE, clean, f, get, source, write

# isort: split
from fetch209 import query


def more():
    f.CACHE = CACHE
    blocks = query("2020-03-01", "2020-04-03", "变更要约价格")
    write(HERE / "change.json.gz", blocks)
    a = [
        r
        for r in source()
        if r["id"] in {"1217236158", "1205232921", "1201746712", "1201777071"}
        or (clean(r["title"]).endswith("要约收购报告书(修订稿)"))
    ]
    for b in blocks:
        for r in b["rows"]:
            if r["stock"] == "600039":
                a.append(
                    dict(
                        **r,
                        code=r["stock"],
                        date=max(r["path"].split("/")[1], r["stamp"][:10]),
                    )
                )
    write(HERE / "extra.json.gz", [get(r) for r in a])


if __name__ == "__main__":
    more()
