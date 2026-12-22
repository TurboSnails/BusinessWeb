import sys; sys.dont_write_bytecode=True
R_="/Users/hassan/WorkSpace/workspace/gupiaoWS/BusinessWeb/docs/research/"; sys.path.insert(0,R_+'full-rebacktest-2026-12-22/alt'); sys.path.insert(0,R_+'cn-select-frontier-2026-12-06')
import cb_terms, re, json, s1_cbond as S
T=cb_terms.load_terms(); D=S.D; pk=json.load(open('/private/tmp/bwrb/alt/out/s1_picks.json'))['L-137/X4']; held={}
for t,e,n in pk:
    for c in n: held[c]=held.get(c,0)+1
for j,c in enumerate(D.codes):
    t=S.T_.get(c)
    if t is None or c not in T or abs(t['R']-T[c]['redeem'])<1e-9: continue
    if D.last[j]<S.me[0]: continue
    x=S.TERMS[c]; cl=re.sub(r'\s+','',x['REDEEM_CLAUSE'] or ''); i=cl.find('到期'); print(c,D.lst[c]['SECURITY_NAME_ABBR'],'我',t['R'],'旧',T[c]['redeem'],'解析到',T[c]['redeem_parsed'],'在交易' if D.alive[j] else '已退 '+D.dates[D.last[j]],'入选月数',held.get(c,0),'|',cl[max(0,i):i+110])
