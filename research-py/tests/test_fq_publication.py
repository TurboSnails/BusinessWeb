"""The UI and screen must use the same reviewed rules as the evidence export."""

import json
from types import SimpleNamespace

import pytest

from factorlab import fq_site
from factorlab.fq_publication import publication


def test_client_contract_matches_registered_publication():
    path = fq_site.ROOT / "src/features/fundamental-quant/publication.json"
    assert json.loads(path.read_text(encoding="utf-8")) == publication()
    assert len({(row["kind"], row["key"]) for row in publication()}) == len(publication())


def test_screen_checks_non_neutral_registration_before_loading_data(monkeypatch):
    def no_data(*_args):
        pytest.fail("unverified screen read market data")

    monkeypatch.setattr(fq_site.store, "read_securities", no_data)
    with pytest.raises(ValueError, match="cn_ep_ttm"):
        fq_site.export_screen(None, None, SimpleNamespace(trials=lambda _: []))


def test_screen_rechecks_every_factor_and_preset(monkeypatch):
    checked = []

    def lookup(records, spec, neutral):
        checked.append((spec.name, neutral))
        if neutral:
            raise ValueError("neutral check")
        return None, None

    monkeypatch.setattr(fq_site, "evidence_records", lookup)
    with pytest.raises(ValueError, match="neutral check"):
        fq_site.export_screen(None, None, SimpleNamespace(trials=lambda _: []))
    expected = {(key, False) for key in (set(fq_site.FACTORS) | set(fq_site.PRESETS)) - {fq_site.NEUTRAL_EP}}
    assert set(checked) == expected | {("cn_ep_ttm", True)}
    assert len(checked) == len(set(checked))


def test_all_published_definitions_match_registered_factor_code():
    for (factor, neutral), pin in fq_site._PUBLISHED.items():
        pp = {"mad_n": 5, "neutralize": "size+industry", "method": "zscore"} if neutral else None
        candidate = fq_site.candidate_spec("cn", fq_site.get(factor), preprocess=pp)
        assert fq_site.guard.trial_key(candidate) == (factor, pin.source, pin.params, pin.config)
