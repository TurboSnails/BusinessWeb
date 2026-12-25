"""Post-discovery sensitivity only. Never overwrite the project data."""
from roster183 import store, pd, json, HERE, CUT
from scan import report_features

def run():
    limit=pd.Timestamp('2017-04-27')
    assert limit < CUT
    f=pd.read_parquet(store.market_dir('cn')/'fin_pit.parquet',filters=[
        ('item','==','net_income_parent'),('code','==','300337'),('avail_date','<',limit)])
    out={}
    for label,values in [('db',[-187135942.20,6992666.93]),('original',[-186790317.71,7306598.02])]:
        for year,value in zip([2015,2016],values):
            ix=f.report_period.eq(pd.Timestamp(year,12,31))
            assert ix.sum()==1 and not f.loc[ix,'is_restated'].any()
            if label=='db':assert abs(f.loc[ix,'value'].item()-value)<1e-6
            f.loc[ix,'value']=value
        z=report_features(f)
        a=z[z.announce_date.eq('2017-04-25')].sort_values('q')
        out[label]={str(r.report_period.date()):dict(single=r.single,score=r.score) for r in a.itertuples()}
        assert str(a[a.score>1].iloc[-1].report_period.date())=='2016-12-31'
    print(out)
    (HERE/'correction.json').write_text(json.dumps(out,indent=2,allow_nan=False)+'\n')
if __name__=='__main__':run()
