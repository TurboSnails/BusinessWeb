"""Pre-specified diagnostic only: remove the whole ex-post issuer-call field."""

from collections import Counter

from run292 import HERE, RULES, book, execute, market, selection, write

# isort: split
from events209 import m, read

from audit292 import attribution, verify_account


def main():
    info, q, em, _ = market()
    fields = read(m.NOTICE)["data"]
    old = read(HERE / "orders.json.gz")
    active = {(r["id"], r["stage"]) for r in old}
    expanded = {k: {**v, "notice": None} for k, v in info.items()}
    rows = [
        execute(z, q, expanded)
        for z in selection(expanded, q, em)
        if z["status"] == "ok"
    ]
    added = [z for z in rows if (z["id"], z["stage"]) not in active]
    assert len(rows) == len(old) + len(added)
    out = {
        "additional": dict(
            Counter(z["stage"] + "_" + str(fields[z["code"]][2]) for z in added)
        )
    }
    for key in RULES:
        events = [
            r
            for r in rows
            if key.startswith(r["stage"]) and (not key.endswith("near") or r["near"])
        ]
        acc = book(events)
        done = verify_account(events, acc)
        out[key] = {
            "all": attribution(events, done),
            "without": attribution(
                [z for z in events if z["id"] != "1220791423"], done
            ),
            "unresolved": sum(r["unresolved"] for r in events),
        }
    write(HERE / "filter.json", out)
    print(out)


if __name__ == "__main__":
    main()
