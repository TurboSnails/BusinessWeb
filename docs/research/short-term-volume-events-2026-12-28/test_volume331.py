"""Independent arithmetic on both sides including every archived disclosure."""

import json
from collections import defaultdict
from statistics import mean

import numpy as np
import pandas as pd
import pytest
from events331 import HERE, METRICS, REFS, classify, load
from sensitivity331 import draws
from study331 import pair


def test_mixed_and_missing():
    # Five red-volume expansions, five quiet declines. A single halt invalidates the history.
    sign = np.array([[0, 1, -1, 1, -1, 1, -1, 1, -1, 1, -1]] * 5)
    v = np.array([[10, 13, 10, 13, 10, 13, 10, 13, 10, 13, 10]] * 5, dtype=float)
    v[1, 0] = np.nan
    v[2, 1] = 12
    v[3] = 10
    sign[4, :] = -1
    out = classify(sign, v)
    assert out.hit.tolist() == [True, False, False, False, False]
    assert out.eligible.tolist() == [True, False, True, True, False]


def test_counts():
    panel = pd.read_csv(HERE / "counts.csv.gz")
    assert len(panel) == 63951
    for r in panel.itertuples():
        assert r.eligible == (r.live and min(r.up, r.down) >= 3)
        assert r.hit == (
            r.eligible
            and r.ratio_ok
            and 3 * r.rising >= 2 * r.up
            and 3 * r.falling >= 2 * r.down
        )


def test_pairing():
    a = pd.DataFrame(
        {
            "study": [1] * 6,
            "arm": ["A", "A", "A", "A", "B", "A"],
            "year": [2, 2, 2, 2, 2, 3],
            "up": [4, 4, 4, 5, 4, 4],
            "down": [6, 6, 6, 5, 6, 6],
            "day": [1, 2, 3, 1, 1, 2],
            "V": [True, False, False, True, False, True],
        }
    )
    assert list(pair(a).w) == [1, -0.5, -0.5]
    assert list(pair(a, True).w) == [-1, 1]


def test_shuffle():
    rng = np.random.default_rng(59)
    for k in (1, 2):
        d = draws(np.array([1, 2, 3]), k, rng, 9000)
        assert set(d) == {-1.5, 0, 1.5}
        assert abs(d.mean()) < 0.05


def test_means():
    # Do not consult the study weights, group ids, counts of peers or performance summaries for the calculation.
    e = load()
    a = pd.read_csv(HERE / "counts.csv.gz", dtype={"code": str})
    data = json.loads((HERE / "results.json").read_text())
    groups = defaultdict(lambda: [[], []])
    for r, v in zip(e.itertuples(), a.itertuples(), strict=True):
        if not v.eligible or any(np.isnan(getattr(r, x)) for x in REFS):
            continue
        key = (r.study, r.arm, r.day[:4], v.up, v.down)
        groups[key][int(r.V)].append([100 * getattr(r, x) for x in METRICS])
    samples = defaultdict(list)
    for (i, *_), (c, t) in groups.items():
        if c and t:
            samples[i].extend(np.array(t) - np.mean(c, axis=0))
    diffs = {k: np.mean(v, axis=0) for k, v in samples.items()}
    assert sum(map(len, samples.values())) == 2352 + 3103
    for i, d in diffs.items():
        q = data["north" if i == 238 else "events"]["groups"][str(i)]["cases"]["main"]
        assert q["n"] == len(samples[i])
        assert np.allclose([q["diff"][k] for k in METRICS], d, rtol=0, atol=1e-10)
    points = [values[0] for k, values in diffs.items() if k != 238]
    assert mean(points) == pytest.approx(
        data["events"]["cases"]["main"]["diff"]["industry_both"]
    )
    assert len(samples[240]) == 1
    sensitivity = json.loads((HERE / "sensitivity.json").read_text())
    assert np.mean(
        [y[0] for i, group in samples.items() if i != 238 for y in group]
    ) == pytest.approx(sensitivity["weightedShuffle"]["observed"])


def test_normalization():
    p = pd.read_csv(HERE / "pairs.csv.gz", dtype={"code": str})
    assert not p.duplicated(["study", "day", "code"]).any()
    assert (p.w.gt(0) == p.V).all()
    assert np.allclose(p.groupby(["family", "cell"]).w.sum(), 0)
    assert np.allclose(p[p.V].groupby("study").w.sum(), 1)
    assert list(p[p.study == 240].code) == ["002278", "002278"]
    assert (p.loc[p.study == 240, "net"] < 0).all()


def test_intervals():
    # Recover Bartlett HAC from a moving sum of weighted residuals.
    a = pd.read_csv(HERE / "pairs.csv.gz", dtype={"code": str})
    p = a[a.family == "events"].copy()
    p["s"] = (
        p.w
        * (p.industry_both - p.groupby(["cell", "V"]).industry_both.transform("mean"))
        / 13
    )
    v = (
        p.groupby("day")
        .s.sum()
        .reindex(pd.read_csv(HERE / "calendar.csv").day, fill_value=0)
    )
    s = np.linalg.norm(np.convolve(v, np.ones(31))) / np.sqrt(31)
    r = json.loads((HERE / "results.json").read_text())["events"]["intervals"]["cell"]
    assert r["hac"][1] - r["hac"][0] == pytest.approx(3.92 * s)
    assert r["stock"][1] - r["stock"][0] == pytest.approx(
        3.92 * np.linalg.norm(p.groupby("code").s.sum())
    )
