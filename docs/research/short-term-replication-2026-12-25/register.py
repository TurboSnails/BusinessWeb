"""Register the eight external replications without accessing single-stock lockboxes."""
import sys
import json
from replication import HERE, snapshot

ROOT=HERE.parents[2]
sys.path.insert(0,str(ROOT/'research-py'))
from factorlab import guard


def run():
    result=json.loads((HERE/'results.json').read_text())
    assert snapshot()==result['hashes'] and len(result['rules'])==8
    digest=guard.stable_hash(result['hashes'],64)
    ledger=guard.TrialLedger()
    with ledger.locked():
        for market in ['cn','us']:
            done={x['factor']:x for x in ledger.read(market) if x.get('family')=='L176-replication'}
            for k,stats in result['rules'].items():
                if k.startswith('us_')!=(market=='us'):
                    continue
                name='L176_'+k
                if name in done:
                    assert stats==done[name]['stats'] and digest==done[name]['source_hash']
                    continue
                cfg=dict(market=market,plan=str((HERE/'PLAN.md').relative_to(ROOT)),hold=5)
                params=dict(rule=k,which='replication')
                ledger.append(market,dict(event='evaluate',mode='explore',factor=name,family='L176-replication',
                    motivation='检验急跌后 ETF 反弹能否在原时间窗以外或美国市场复现',
                    source_hash=digest,params=params,params_hash=guard.stable_hash(params,64),
                    config=cfg,config_hash=guard.stable_hash(cfg,64),
                    trial_id=name+'-'+guard.stable_hash([params,cfg]),stats=stats,
                    note='早期 A 股两条、后期指数替代三条、美国类比三条。均属探索。'),_locked=True)


if __name__=='__main__':
    run()
