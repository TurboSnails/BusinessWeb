"""Register fifteen breadth screens and nine separate account diagnostics."""
import sys
import json
import hashlib
from study import HERE,digest,CODES
ROOT=HERE.parents[2]
sys.path.insert(0,str(ROOT/'research-py'))
from factorlab import guard


def trials():
    main=json.loads((HERE/'results.json').read_text())
    assert main['hashes']==digest() and len(main['rules'])==15
    src=guard.stable_hash(main['hashes'],64)
    for key,a in main['rules'].items():
        yield key,'cn' if key.split('_')[0] in CODES else 'us','signal',src,a
    parts=json.loads((HERE/'audit.json').read_text())
    assert len(parts)==9
    check=hashlib.sha256(src.encode()+(HERE/'replay177.py').read_bytes()+(HERE/'AUDIT.md').read_bytes()).hexdigest()
    for key,a in parts.items():
        yield key+'_replay','cn','posthoc',check,a


def run():
    ledger=guard.TrialLedger()
    with ledger.locked():
        old={a['factor']:a for market in ['cn','us'] for a in ledger.read(market)
             if a.get('family')=='L177-breadth'}
        for k,market,kind,source,stats in trials():
            name='L177_'+k
            if name in old:
                assert old[name]['stats']==stats and old[name]['source_hash']==source
                continue
            plan='PLAN.md' if kind=='signal' else 'AUDIT.md'
            cfg=dict(market=market,plan=str((HERE/plan).relative_to(ROOT)),hold=5)
            params=dict(rule=k,which=kind)
            ledger.append(market,dict(event='evaluate',mode='explore',factor=name,family='L177-breadth',
                motivation='市场创新低时的内部参与度和反弹扩散',
                source_hash=source,params=params,params_hash=guard.stable_hash(params,64),
                config=cfg,config_hash=guard.stable_hash(cfg,64),
                trial_id=name+'-'+guard.stable_hash([params,cfg]),stats=stats,
                note='中美市场 15 条广度规则，另有九项重叠与资金使用核查。'),_locked=True)


if __name__=='__main__':
    run()
