"""Summarise manual document labels independently of return data."""

import csv
import gzip
import json
from collections import Counter
from pathlib import Path

HERE = Path(__file__).resolve().parent


def load(name):
    return json.loads((HERE / f"{name}.json").read_text())


def summarize():
    with gzip.open(HERE / "events.csv.gz", "rt") as f:
        events = {r["id"]: r for r in csv.DictReader(f)}
    with (HERE / "sample.csv").open() as f:
        sample = {r["id"] for r in csv.DictReader(f)}
    docs = load("docs")
    review = load("review")
    desired = sample | {i for i, e in events.items() if e["kind"] == "S"}
    assert len(review) == len(docs) == len(desired)
    assert desired == {r["id"] for r in docs} == {r["id"] for r in review}
    for d in docs:
        assert d["codeFound"] and len(d["sha256"]) == 64
        assert all(
            d[k] == events[d["id"]][k] for k in ["kind", "code", "path", "title"]
        )
    stages = {
        "P": {"production"},
        "S": {"commercial", "trial", "prep", "unclear"},
        "R": {"scheduled", "restart"},
    }
    groups = {
        k: Counter()
        for k in ["P", "S", "R", "run", "other", "SV", "sampleP", "sampleS", "sampleR"]
    }
    for r in review:
        i, k, v = r["id"], r["kind"], r["stage"]
        assert (
            k == events[i]["kind"] and v in stages[k] and r["sample"] == (i in sample)
        )
        groups[k][v] += 1
        if r["sample"]:
            groups["sample" + k][v] += 1
        if k == "S":
            groups["run" if "试运行" in events[i]["title"] else "other"][v] += 1
            if events[i]["SV"] == "True":
                groups["SV"][v] += 1
    return groups


if __name__ == "__main__":
    (HERE / "review_stats.json").write_text(json.dumps(summarize(), indent=2) + "\n")
