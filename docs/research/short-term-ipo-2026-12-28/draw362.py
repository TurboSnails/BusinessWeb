"""Reconcile suspect third-party suffixes with the issuer's published draw."""

import logging
import re
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import date
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "short-term-cb-decisions-2026-12-25"))
import fetch209 as f
from quotes209 import read, write

logging.disable(logging.WARNING)


def span(r):
    start = 1 if r["SECURITY_CODE"].startswith("3") else 100_000_000_000
    n = round(r["ONLINE_VA_SHARES"] * 20)
    return start, start + n - 1


def valid(r, terms):
    lo, hi = span(r)
    total = 0
    for x in terms:
        if any(x.endswith(y) for y in terms if y != x):
            return False
        step = 10 ** len(x)
        total += (hi - int(x)) // step - (lo - 1 - int(x)) // step
    return len(set(terms)) == len(terms) and total * 500 == r["ONLINE_ISSUE_NUM"]


def digits(r):
    return re.findall(r"\d{3,}", r["BALLOT_NUM"])


def need():
    return {
        r["SECURITY_CODE"]: r
        for r in read(HERE / "inputs.json.gz")
        if r["SECURITY_CODE"].startswith(("688", "30")) and not valid(r, digits(r))
    }


def get(item):
    time.sleep(0.6)
    f.f.load(f.f.PDF + item["path"])
    write(f.f.CACHE / (item["stock"] + ".gz"), item)


def fetch(word):
    issues = need()
    print("target", len(issues), flush=True)
    with ThreadPoolExecutor(3) as pool:
        for y in range(2019, 2024):
            keys = {
                k: r
                for k, r in issues.items()
                if r["BALLOT_PAY_DATE"][:4] == str(y)
                and not (f.f.CACHE / (k + ".gz")).exists()
            }
            if not keys:
                continue
            matches = []
            for part in f.query(
                max("2019-06-01", str(y) + "-01-01"),
                min("2023-10-31", str(y) + "-12-31"),
                word,
            ):
                for v in part["rows"]:
                    k = v["stock"]
                    if (
                        k in keys
                        and "债" not in v["title"]
                        and abs(
                            (
                                date.fromisoformat(keys[k]["BALLOT_PAY_DATE"][:10])
                                - date.fromisoformat(v["stamp"][:10])
                            ).days
                        )
                        <= 5
                    ):
                        matches.append(v)
            print(y, len(keys), len(matches), flush=True)
            selected = {v["stock"]: v for v in matches}
            assert set(selected) == set(keys)
            list(pool.map(get, selected.values()))


if __name__ == "__main__":
    f.f.CACHE = Path(sys.argv[1])
    f.f.CACHE.mkdir(exist_ok=True)
    fetch(sys.argv[2])
