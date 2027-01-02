"""已确认批次的首期衔接。只操作临时登记簿和合成市场。"""
import json
from datetime import datetime, timezone

import pytest

from factorlab import forward
from factorlab.evaluate import candidate_spec, evaluate_factor
from factorlab.guard import Lockbox, TrialLedger, unseal
from factorlab_synth import make_prereg_repo, market, tmp_ledger, use_lockbox  # noqa: F401


@pytest.fixture(params=['cn', 'hk'])
def cohort(request, tmp_path, tmp_ledger, monkeypatch):
    venue = request.param
    box = tmp_path / 'box.json'
    box.write_text(json.dumps({'markets': {venue: {'start': '2016-01-01', 'end': '2017-12-31'}}}))
    use_lockbox(box)
    repo = tmp_path / 'repo'
    prereg, other = make_prereg_repo(repo, [
        ('docs/research/PREREG-A.md', 'size mom_12_1'),
        ('docs/research/PREREG-B.md', 'size'),
    ])
    spec = candidate_spec(venue, 'size')
    candidate = dict(spec, id='T1', metric='tmu_ew', prereg=prereg)
    monkeypatch.setattr(forward, 'forward_candidates', lambda _: [candidate])
    panel, securities = market()
    token = unseal(venue, '2026Q4-' + venue, [prereg], [spec], repo=repo)
    return venue, token, prereg, other, dict(panel=panel, securities=securities, repo=repo, run_backtest=False)


def test_forward_starts_on_boundary_only_after_confirmation(cohort, tmp_path):
    venue, token, prereg, _, inputs = cohort
    path = tmp_path / 'monthly.json'
    clock = datetime(2018, 2, 2, tzinfo=timezone.utc)

    def run(until):
        panel = {key: frame.loc[:until] for key, frame in inputs['panel'].items()}
        return forward.run_forward(venue, out=path, now=clock, **dict(inputs, panel=panel))['candidates']['size']

    refused = run('2018-02-01')
    assert not refused['rows'] and '尚未确认' in refused['last_error']
    evaluate_factor(venue, 'size', mode='confirm', token=token, **inputs)
    # 期末之后尚无次日开盘，不能用月末收盘价替代并永久冻结。
    waiting = run('2018-01-31')
    assert not waiting['rows'] and waiting['last_error'] == '前推区尚无已完成调仓期'
    first = run('2018-02-01')
    assert 'last_error' not in first
    row, = first['rows']
    assert row['month'] == '2018-01' and row['period_end'] == '2018-01-31'
    assert row['nw_t'] is None and not row['withdraw_trigger']
    assert row['ret'] == pytest.approx(row['top_ret'] - row['univ_ret'])
    assert run('2018-02-01')['rows'] == [row]
    assert Lockbox().budget_used(venue) == 1
    ledger = TrialLedger()
    assert len(ledger.trials(venue, mode='confirm')) == 1
    successful = ledger.trials(venue, mode='forward')
    assert len(successful) == 2
    assert all(t['batch_id'] == token.batch_id and t['sample']['first_period'] == '2017-12-29'
               and t['sample']['n_periods'] == 1 for t in successful)


def test_forward_cannot_borrow_token_from_another_prereg_or_candidate(cohort):
    venue, token, prereg, other, inputs = cohort
    evaluate_factor(venue, 'size', mode='confirm', token=token, **inputs)
    for name, commit, options in [('size', other, {}), ('mom_12_1', prereg, {}), ('size', prereg, {'n_quantiles': 4})]:
        with pytest.raises(PermissionError):
            evaluate_factor(venue, name, mode='forward', prereg=commit, token=token, **inputs, **options)
    assert not TrialLedger().trials(venue, mode='forward')


def test_direct_save_cannot_overwrite_a_more_recent_freeze(tmp_path, tmp_ledger):
    path = tmp_path / 'monthly.json'
    original = forward.empty_doc('cn', 'init')
    forward.save_forward(original, path)
    winner = json.loads(path.read_text())
    winner['candidates']['cn_sue']['rows'] = [{'month': '2026-12', 'ret': 0.01}]
    forward.save_forward(winner, path, previous=original)
    for previous in (original, None):
        with pytest.raises(SystemExit, match='冻结'):
            forward.save_forward(original, path, previous=previous)
        assert json.loads(path.read_text()) == winner


def test_frozen_rows_keep_order_and_candidate_identity(tmp_ledger):
    original = forward.empty_doc('cn', 'init')
    original['candidates']['cn_sue']['rows'] = [{'month': '2026-12'}, {'month': '2027-01'}]
    for change in ('reverse', 'insert', 'identity', 'prereg'):
        updated = json.loads(json.dumps(original))
        candidate = updated['candidates']['cn_sue']
        if change == 'reverse':
            candidate['rows'].reverse()
        elif change == 'insert':
            candidate['rows'].insert(0, {'month': '2026-11'})
        elif change == 'identity':
            candidate['metric'] = 'tmu_ew'
        else:
            candidate['prereg'] = 'other'
        assert forward.frozen_violations(original, updated), change
