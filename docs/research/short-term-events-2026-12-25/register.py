"""Explicit, idempotent registration of the frozen screen and six post-hoc diagnostics."""
import json
from hashlib import sha256
from scan import HERE, OLD, ROOT, RULES, guard


def entries():
    primary = json.loads((HERE/"results.json").read_text())
    digest = sha256(b"".join(p.read_bytes() for p in [HERE/"PLAN.md",HERE/"scan.py",OLD/"engine.py"])).hexdigest()
    assert digest == primary["sha256"] and list(primary["rules"]) == RULES
    for key, result in primary["rules"].items():
        yield key, "screen", result, digest
    account = json.loads((HERE/"account.json").read_text())
    audit = json.loads((HERE/"audit.json").read_text())
    digest = sha256(b"".join((HERE/p).read_bytes() for p in ["audit.py","account.py"])).hexdigest()
    for key, result in audit["avoid"].items():
        yield "exclude_"+key, "diagnostic", result, digest
    for key, result in account.items():
        if key.startswith("delay"):
            yield "gap_"+key, "diagnostic", result, digest


def register():
    ledger = guard.TrialLedger()
    with ledger.locked():
        prior = {x["factor"]:x for x in ledger.read("cn") if x.get("family") == "L162-events"}
        for k, mode, x, digest in entries():
            factor = "L162_"+k
            params = {"rule":k, "which":mode}
            cfg = {"plan":str((HERE/"PLAN.md").relative_to(ROOT)), "hold":10, "market":"cn"}
            if factor in prior:
                assert prior[factor]["stats"] == x and prior[factor]["source_hash"] == digest
                continue
            ledger.append("cn", dict(event="evaluate", mode="explore", factor=factor, family="L162-events",
                motivation="持续研究短线策略", source_hash=digest, params=params, params_hash=guard.stable_hash(params,64),
                config=cfg, config_hash=guard.stable_hash(cfg,64), trial_id=factor+"-"+guard.stable_hash([params,cfg]),
                stats=x, note="L-162 探索。跳空账户、剔除超跌均为事后诊断，不作确认。"), _locked=True)


if __name__ == "__main__":
    register()
