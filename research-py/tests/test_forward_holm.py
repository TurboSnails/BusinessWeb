"""L-038 只读判定路径。所有输入均为临时登记簿或显式合成数字。"""

import json

import pytest
from scipy.stats import norm

from factorlab import forward
from factorlab_synth import tmp_ledger  # noqa: F401


@pytest.fixture
def confirms(tmp_ledger):
    tmp_ledger.mkdir()
    rows = [
        dict(c, market="cn", batch_id="B", mode="confirm", status="ok",
             stats={"tmu_cap_mean": 0.003, "p_tmu": p, "tmu_ew_mean": 0.004, "tmu_ew_t_nw": 0.0})
        for c, p in zip([*forward.CANDIDATES, forward.CN_K4], [0.01, 0.02, 0.0001, 0.0001])
    ]

    def write(*records):
        (tmp_ledger / "cn.jsonl").write_text("".join(json.dumps(r) + "\n" for r in records))

    write(*rows)
    return rows, write


def test_respects_three_member_family_and_equal_weighted_k3(confirms):
    rows, write = confirms
    result = forward.holm_from_ledger("cn", "B")
    assert list(result) == ["cn_sue", "cn_sur", "turnover_vol_20d"]
    assert [r["holm_p"] for r in result.values()] == pytest.approx([0.03, 0.04, 0.5])
    k3 = result["turnover_vol_20d"]
    assert k3["mean"] == 0.004 and k3["p"] == 0.5 and k3["verdict"] == forward.TIER_WEAK
    assert k3["p_source"] == "tmu_ew_t_nw"
    rows[2]["stats"]["tmu_ew_t_nw"] = 9.0
    write(*rows)
    assert forward.holm_from_ledger("cn", "B")["turnover_vol_20d"]["p"] == norm.sf(9.0)


@pytest.mark.parametrize("defect", ["mean", "t", "duplicate", "identity", "missing", "nan", "wrong_market"])
def test_rejects_incomplete_or_conflicting_registry_without_overwriting_file(confirms, tmp_path, defect, capsys):
    rows, write = confirms
    if defect == "mean":
        del rows[2]["stats"]["tmu_ew_mean"]
    elif defect == "t":
        del rows[2]["stats"]["tmu_ew_t_nw"]
    elif defect == "duplicate":
        rows.append(rows[1])
    elif defect == "identity":
        rows[0]["source_hash"] = "different"
    elif defect == "missing":
        rows.pop(1)
    elif defect == "nan":
        rows[1]["stats"]["p_tmu"] = float("nan")
    else:
        rows[0]["market"] = "hk"
    write(*rows)
    path = tmp_path / "prior.json"
    path.write_text("prior")
    assert forward.main(["holm", "--batch", "B", "--json", str(path)]) != 0
    out, err = capsys.readouterr()
    assert err and not out and path.read_text() == "prior"


def test_missing_ew_never_falls_back_to_cap_but_allows_explicit_override(confirms):
    rows, write = confirms
    del rows[2]["stats"]["tmu_ew_t_nw"]
    write(*rows)
    k3 = forward.holm_from_ledger("cn", "B", pvals={"turnover_vol_20d": 0.5})["turnover_vol_20d"]
    assert k3["p_source"] == "manual" and k3["mean_source"] == "tmu_ew_mean"
    assert k3["p"] == 0.5


def test_partial_or_invalid_manual_families_cannot_pass():
    means = {c["factor"]: 0.003 for c in forward.CANDIDATES}
    p = {name: 0.02 for name in means}
    for m, values in ((means, {"cn_sue": 0.02}), ({"cn_sue": 0.003}, p), (dict(means, typo=1), p),
                      (means, dict(p, typo=1)), (dict(means, cn_sur=float("inf")), p)):
        with pytest.raises(ValueError):
            forward.holm_judge(m, values)
    for invalid in (-0.01, float("nan"), 1.1, True, "0.01"):
        with pytest.raises(ValueError):
            forward.holm_judge(means, dict(p, cn_sue=invalid))
    with pytest.raises(ValueError):
        forward.holm_judge(means, p, candidates=[*forward.CANDIDATES, forward.CANDIDATES[0]])
    assert forward.tier_verdict(0.003, 0.001, 0.05) == forward.TIER_WEAK


def test_manual_cli_rejects_duplicate_override(confirms, capsys):
    assert forward.main(["holm", "--batch", "B", "--p", "cn_sur=0.03", "--p", "cn_sur=0.001"]) != 0
    assert "重复" in capsys.readouterr().err
