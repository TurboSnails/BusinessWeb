"""Register five overlapping explorations and the post hoc descriptive check once."""

import hashlib

from allot189 import HERE, ROOT, RULES, json

# isort: split
from factorlab import guard


def register():
    paths = [
        HERE / name
        for name in (
            "PLAN.md",
            "FOLLOWUP.md",
            "fetch189.py",
            "allot189.py",
            "pdf189.py",
            "supplement189.py",
            "prices189.py",
            "audit189.py",
            "results189.py",
            "direction189.py",
            "issues.json.gz",
            "titles.json.gz",
            "supplement.json.gz",
            "documents.json",
            "sina.json.gz",
            "events.json.gz",
            "matched.json.gz",
        )
    ]
    paths += [
        HERE.parent / "short-term-theme-2026-12-23/engine.py",
        HERE.parent / "short-term-volume-2026-12-25/l173.py",
        ROOT / "research-py/factorlab/backtest.py",
        HERE.parent / "cbond-double-low-2026-11-30/inputs.json.gz",
        HERE.parent / "etf-adjust-audit-2026-11-30/inputs-raw.json.gz",
    ]
    source = hashlib.sha256(b"".join(p.read_bytes() for p in paths)).hexdigest()
    rows = {
        k: {m: r[m] for m in ("n", "dates", "net", "holm", "watch")}
        for k, r in json.loads((HERE / "results.json").read_text()).items()
    }
    assert list(rows) == RULES
    rows["volume"] = json.loads((HERE / "direction.json").read_text())
    ledger = guard.TrialLedger()
    with ledger.locked():
        prior = {r["factor"]: r for r in ledger.read("cn") if r.get("family") == "L189-allot"}
        for k, stats in rows.items():
            name = "L189_" + k
            plan = "PLAN.md" if k in RULES else "FOLLOWUP.md"
            cfg = {"market": "cn", "hold": None, "plan": str((HERE / plan).relative_to(ROOT))}
            params = {"rule": k, "kind": "screen" if k in RULES else "diagnostic"}
            if name in prior:
                assert prior[name]["stats"] == stats and prior[name]["source_hash"] == source
                continue
            ledger.append(
                "cn",
                {
                    "event": "evaluate",
                    "mode": "explore",
                    "factor": name,
                    "family": "L189-allot",
                    "motivation": "原股东优先配售与正股隔夜损益，登记日量价核查",
                    "source_hash": source,
                    "params": params,
                    "params_hash": guard.stable_hash(params, 64),
                    "config": cfg,
                    "config_hash": guard.stable_hash(cfg, 64),
                    "trial_id": name + "-" + guard.stable_hash([params, cfg]),
                    "stats": stats,
                    "note": "L-189 五项探索。volume 是事后描述，不新增候选。",
                },
                _locked=True,
            )


if __name__ == "__main__":
    register()
