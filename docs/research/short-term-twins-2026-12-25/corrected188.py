"""Post-result execution correction and conservative halt-day sensitivity.
Published close still supplies the signal, even on days with a mid-session halt."""
from twins188 import load,Market,PAIRS,write,panel,evaluate,holm,HERE,json
from audit188 import audit
from diagnose188 import report

def dates(notices,details):
    closed={(x['code'],x['day']) for x in details.values() if x['tag'] in ('to_close','until_notice')}
    maybe={(c,d) for c,z in notices.items() for d,s,a in z['notices']
           if '估值' not in s and ('停牌' in s or '复牌' in s)}
    return closed,closed|maybe

def main():
    raw=load('prices')
    main=Market(raw)
    second=Market(raw,load('mirror'))
    notices=load('evidence')
    details=json.loads((HERE/'halts.json').read_text())
    original=load('events')
    out={}
    for label,blocked in zip(('verified','stress'),dates(notices,details)):
        main.closed=second.closed=blocked
        tests=json.loads((HERE/'results.json').read_text())['tests']
        doc={}
        for k in ['nikkei','sp']:
            r=panel(main,k)
            mirror=panel(second,k)
            old=[a for a in original if a['pair']==k]
            assert [a['day'] for a in r]==[a['day'] for a in old]
            assert [a['day'] for a in r]==[a['day'] for a in mirror]
            assert all(abs(a['edge']-b['edge'])<1e-10 for a,b in zip(r,mirror))
            tests[k]=evaluate(r,main.cal)
            changes=[]
            for a,b in zip(old,r):
                if (a['end'],a['fill'],a['taken'])!=(b['end'],b['fill'],b['taken']):
                    changes.append({x:[a[x],b[x]] for x in ['day','buy','sell','edge','fill','taken']})
            if tests[k]['stuck']:
                assert label=='stress'
                # A mark without an exit cannot finance the next position.
                tests[k]['account']=None
                doc[k]=dict(changes=changes,unresolved=[x['day'] for x in r if x['stuck']])
            else:
                doc[k]=dict(changes=changes,audit=audit(r,main,raw,k),attribution=report(k,r,raw,notices))
        holm(tests)
        for k in doc:
            z=tests[k]
            print(label,k,len(doc[k]['changes']),[round(z[x]*1e4,3) for x in ['edge','pick_ret','liquid_ret','swap','trim']],z['skipped'],z['delayed'],z['stuck'],z['account'],z['holm'])
        out[label]=dict(blocked=sorted(blocked),tests=tests,detail=doc)
    write('corrected',out)
if __name__=='__main__':main()
