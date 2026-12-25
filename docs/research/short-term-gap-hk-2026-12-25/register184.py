"""Append the four explorations once. No holdout evaluations."""
from panel184 import HERE,ROOT,OLD,RULES,guard,json,hashlib

def register():
    results=json.loads((HERE/'results.json').read_text())['results']
    paths=[HERE/p for p in ['PLAN.md','exchange184.py','hkex.json.gz','panel184.py','account184.py','run184.py']]
    paths.extend([OLD/'engine.py',ROOT/'research-py/factorlab/backtest.py'])
    source=hashlib.sha256(b''.join(p.read_bytes() for p in paths)).hexdigest()
    cfg=dict(market='hk',hold=10,plan=str((HERE/'PLAN.md').relative_to(ROOT)))
    ledger=guard.TrialLedger()
    with ledger.locked():
        prior={r['factor']:r for r in ledger.read('hk') if r.get('family')=='L184-hk-results'}
        for k in RULES:
            name='L184_'+k
            params=dict(rule=k)
            row=results[k]
            stats={t:row[t] for t in ['n','days','matched','matched_days','t','p','holm','watch']}
            stats.update(main=row['avg']['main'],net=row['full']['net0'])
            if name in prior:
                assert prior[name]['stats']==stats and prior[name]['source_hash']==source
                continue
            ledger.append('hk',dict(event='evaluate',mode='explore',factor=name,family='L184-hk-results',
                motivation='港交所业绩披露后的跳空延续、利润改善与低开收复',source_hash=source,
                params=params,params_hash=guard.stable_hash(params,64),config=cfg,
                config_hash=guard.stable_hash(cfg,64),trial_id=name+'-'+guard.stable_hash([params,cfg]),
                stats=stats,note='L-184 旧史探索，港股幸存者偏差 B，四条均未达到观察条件。'),_locked=True)
if __name__=='__main__':register()
