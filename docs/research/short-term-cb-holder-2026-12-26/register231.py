"""Register the four L-231 exploratory rules, with fixed source hashes."""

import hashlib
import sys

from select231 import HERE, RULES, m
from source231 import PRIOR

# isort: split
from quotes209 import SRC

ROOT = HERE.parents[2]
sys.path.insert(0, str(ROOT / "research-py"))
from factorlab import guard


def register():
    files = [
        m.SNAP,
        m.NOTICE,
        m.HERE / "book.json.gz",
        SRC / "events207.py",
        SRC / "pcf207.py",
        SRC.parent / "short-term-newcb-audit-2026-12-25/market196.py",
        SRC.parent / "short-term-cb-supply-2026-12-25/fetch197.py",
    ]
    files += [
        m.OLD / f
        for f in [
            "calendar.json",
            "quotes.json.gz",
            "later_quotes.json.gz",
            "later_calendar.json",
        ]
    ]
    files += [
        PRIOR / p
        for p in (
            "quotes209.py",
            "fetch209.py",
            "events209.py",
            "trade209.py",
            "quotes.json.gz",
        )
    ]
    files += sorted(
        p
        for p in HERE.iterdir()
        if p.suffix in {".py", ".csv", ".json", ".gz"}
        or p.name in {"PLAN.md", "MATCH.md", "CHECK.md", "COVERAGE.md"}
    )
    source = hashlib.sha256(b"".join(f.read_bytes() for f in files)).hexdigest()
    results = m.read(HERE / "results.json")
    assert list(results) == RULES
    ledger = guard.TrialLedger()
    with ledger.locked():
        prior = {
            r["factor"]: r
            for r in ledger.read("cn")
            if r.get("family") == "L231-cb-holder"
        }
        for k, r in results.items():
            params = {"rule": k}
            cfg = {
                "market": "cn",
                "hold": int(k[-1]),
                "plan": str((HERE / "PLAN.md").relative_to(ROOT)),
            }
            name = "L231_" + k
            stats = {
                "n": r["n"],
                "net": r["net"],
                "diff_a": r["A"]["diff"],
                "diff_b": r["B"]["diff"],
                "holm": r["holm"],
                "watch": r["watch"],
            }
            if name in prior:
                assert (
                    prior[name]["source_hash"] == source
                    and prior[name]["stats"] == stats
                )
                continue
            ledger.append(
                "cn",
                {
                    "event": "evaluate",
                    "mode": "explore",
                    "factor": name,
                    "family": "L231-cb-holder",
                    "motivation": "股东减持转债披露后的卖压消退与相对下跌",
                    "source_hash": source,
                    "params": params,
                    "params_hash": guard.stable_hash(params, 64),
                    "config": cfg,
                    "config_hash": guard.stable_hash(cfg, 64),
                    "trial_id": name + "-" + guard.stable_hash([params, cfg]),
                    "stats": stats,
                    "note": "L-231 四项探索，历史已用。跳过公告日期，先前五日相对弱势为子样本。",
                },
                _locked=True,
            )


if __name__ == "__main__":
    register()
