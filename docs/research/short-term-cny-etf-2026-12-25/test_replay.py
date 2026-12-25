import gzip
import json
import numpy as np
from crosscheck import verify
from replay import audit, prices, windows, HERE, INPUT, DATES
from diagnose import diagnose


def test_two_quotes_and_independent_fee_calculation():
    saved = json.loads((HERE/"check.json").read_text())
    assert sum(map(len,saved["quotes"].values())) == 60
    assert verify(saved["quotes"]) == saved
    assert all(r["max_abs_diff"] < 1e-12 for r in saved["stats"].values())


def test_calendar_and_accounting():
    raw = json.loads(gzip.decompress(INPUT.read_bytes()))
    dates = json.loads(DATES.read_text())["cny"]["dates"]
    base = prices(raw,"510300")
    starts = windows(base.index,dates)
    assert len(starts) == 10 and base.index[starts[3]] == "2020-01-20"
    assert base.index[starts[3]+6] == "2020-02-05"
    saved = json.loads((HERE/"results.json").read_text())
    control = diagnose(raw,dates)
    assert control == json.loads((HERE/"diagnose.json").read_text())
    for code in saved:
        result = audit(base,prices(raw,code),dates)
        assert result == saved[code]
        assert all(r["double"] < r["net"] < r["target"]-r["base"] for r in result["years"])
        np.testing.assert_allclose([r["net"] for r in result["years"]],control[code]["cny"]["years"])


def test_no_early_results_and_strict_quotes():
    import pytest
    from datetime import datetime
    from observe import evaluate, CODES, DATES
    early = datetime.fromisoformat("2027-02-17T15:00:00+08:00")
    done = datetime.fromisoformat("2027-02-17T16:01:00+08:00")
    rows = {d:{c:dict(close=1.,check=1.,cash=0,split=1) for c in CODES} for d in DATES}
    with pytest.raises(ValueError):
        evaluate(rows, early)
    assert evaluate({},done)["status"] == "pending"
    assert evaluate(rows,done)["512100"]["0.001"] == pytest.approx((.999/1.001)**2-1)
    rows[DATES[1]]["510500"]["check"] = .999
    with pytest.raises(ValueError):
        evaluate(rows,done)
