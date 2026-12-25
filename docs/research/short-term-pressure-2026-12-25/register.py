"""Record L-174 and L-175 tests, including four post-hoc exposure diagnostics."""
import json
import sys
import hashlib
import pressure
from pressure import HERE, ROOT, guard

sys.path.insert(0,str(HERE.parent/'short-term-shock-etf-2026-12-25'))
import shock


def trials():
    for mod,family,field in [(pressure,'L174-pressure','rules'),(shock,'L175-shock','funds')]:
        data=json.loads((mod.HERE/'results.json').read_text())
        assert data['source']==mod.digest()
        for k,a in data[field].items():
            yield family,k,mod.HERE,data['source'],a,'explore'
    audit=json.loads((shock.HERE/'audit.json').read_text())
    digest=hashlib.sha256((shock.HERE/'replay.py').read_bytes()+shock.digest().encode()).hexdigest()
    for k in ['late','double','skip2015','skip2015_2020']:
        yield 'L175-shock','159915_'+k,shock.HERE,digest,audit[k],'posthoc'


def register():
    ledger=guard.TrialLedger()
    with ledger.locked():
        old={a['factor']:a for a in ledger.read('cn') if a.get('family') in ('L174-pressure','L175-shock')}
        for family,key,path,digest,stats,kind in trials():
            name=family.split('-')[0]+'_'+key
            if name in old:
                assert old[name]['stats']==stats and old[name]['source_hash']==digest
                continue
            cfg=dict(market='cn',plan=str((path/'PLAN.md').relative_to(ROOT)),hold=5)
            params=dict(rule=key,which=kind)
            ledger.append('cn',dict(event='evaluate',mode='explore',factor=name,family=family,
                motivation='价格冲击中的承接与缩量抗跌，以及全池下跌后 ETF 反弹',
                source_hash=digest,params=params,params_hash=guard.stable_hash(params,64),
                config=cfg,config_hash=guard.stable_hash(cfg,64),
                trial_id=name+'-'+guard.stable_hash([params,cfg]),stats=stats,
                note='15 条个股探索、3 条 ETF 探索。另记创业板 4 次事后账户压力。'),_locked=True)


if __name__=='__main__':
    register()
