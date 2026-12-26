"""Outcome-only supplements. No signal uses these IDs or their results."""

import re

from fetch261 import CACHE, HERE, f, query, read, save, sha256

CASES = [
    (
        "128119",
        "龙大转债",
        "2026-07-17",
        "2026-08-20",
        "1225427871",
        "存续期内可转债全部兑付",
    ),
    (
        "128044",
        "岭南转债",
        "2024-08-14",
        "2024-09-10",
        "1220873423",
        "不能按期兑付本息",
    ),
    (
        "113575",
        "东时转债",
        "2026-04-09",
        "2026-04-30",
        "1225085658",
        "到期无法兑付本息",
    ),
]


def main():
    import pymupdf

    rows = []
    for i, (k, kw, a, b, uid, phrase) in enumerate(CASES, 9):
        file = HERE / f"index{i}.json.gz"
        if not file.exists():
            p = CACHE / file.name
            f.write(file, read(p) if p.exists() else query(a, b, kw))
        [rec] = [r for c in read(file) for r in c["rows"] if r["id"] == uid]
        p = f.load(f.PDF + rec["path"])
        with pymupdf.open(p) as doc:
            assert phrase in re.sub(r"\s+", "", doc[0].get_text())
        rows.append(
            {
                "code": k,
                "id": uid,
                "path": rec["path"],
                "sha256": sha256(p.read_bytes()).hexdigest(),
                "paid": int("全部兑付" in phrase),
            }
        )
    save("outcomes.csv", rows)


if __name__ == "__main__":
    main()
