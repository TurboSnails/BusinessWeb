"""Cross-check printed quantities and amounts with a separate PDF engine."""

import json
import re
from collections import Counter
from pathlib import Path

import pymupdf

from fetch197 import CACHE, HERE, read
from parse197 import clean


def audit():
    stats = Counter()
    off = []
    for code, row in read(HERE / "supply.json.gz").items():
        if row["status"] != "ok":
            continue
        raw = []
        for path in [row["path"], row.get("companion")]:
            if not path:
                continue
            with pymupdf.open(CACHE / Path(path).name.lower()) as doc:
                for page in doc:
                    raw.extend(page.get_text().splitlines())
        s = clean("".join(raw))
        nums = set(re.findall(r"\d+(?:[.]\d+)?", " ".join(clean(line) for line in raw)))
        for label in "PWU":
            v = row[label]
            q = str(v // (1000 if code.startswith("11") else 100))
            face = [str(v), str(v) + ".00", f"{v / 10000:.2f}"]
            if (
                q not in s
                or not any(b in s for b in face)
                and not (label == "W" and code == "113604")
            ):
                off.append((code, label, v))
            stats["rows"] += 1
            if q in nums or q + ".00" in nums:
                stats["count_token"] += 1
            else:
                print("count", code, label, q)
            if any(b in nums for b in face):
                stats["cash_token"] += 1
            else:
                print("cash", code, label, v)
    result = {"counts": dict(stats), "unresolved": off}
    print(result)
    (HERE / "cross.json").write_text(json.dumps(result, indent=2) + "\n")


if __name__ == "__main__":
    audit()
