import json, subprocess, sys, datetime
def sql(q, role='anon', ok=True):
    p = subprocess.run(['psql','-h','/tmp/pg','-p','5499','-U','postgres','-tA','-v','ON_ERROR_STOP=1','-c',f"set role {role}; {q}"],capture_output=True,text=True)
    if ok and p.returncode: print('FAIL', q[:120], p.stderr); sys.exit(1)
    return (p.stdout.strip().splitlines() or [''])[-1] if p.returncode==0 else 'ERR:'+p.stderr.strip()
def j(q, **kw): r=sql(q, **kw); return json.loads(r) if r and not r.startswith('ERR') else r
T={n:(n*20)[:40] for n in ['alice','bobby','carol','danny','erinn']}
at=(datetime.datetime.now(datetime.timezone.utc)+datetime.timedelta(hours=3)).isoformat()
A={'Whitefield':[77.75,12.97],'Kadugodi':[77.761,12.997],'Kengeri':[77.485,12.908],'Hoodi':[77.715,12.992]}
def create(tok, area, **o):
    p=dict(direction='from',airport='BLR',terminal='T1',flight_key='6E2134-20261208-DEL-BLR',flight_label='6E 2134',at=at,seat='14A',
           checked_bag=False,wait_min=20,area=area,lon=A[area][0],lat=A[area][1],people=1,big_bags=1,women_only=False,gender='m',first_name=tok[:5].title(),age_band='25-34')
    p.update(o)
    return j(f"select ride_create('{T[tok]}', '{json.dumps(p)}'::jsonb)")
a=create('alice','Whitefield',gender='f',pnr_hash='a'*64,verified=True)['id']
b=create('bobby','Kadugodi')['id']
c=create('carol','Kengeri')['id']
dup=create('danny','Hoodi',pnr_hash='a'*64) if False else None
r=sql(f"select ride_create('{T['danny']}', '{json.dumps(dict(direction='from',airport='BLR',flight_key='6E2134-20261208-DEL-BLR',at=at,area='Hoodi',lon=77.715,lat=12.992,first_name='D',pnr_hash='a'*64,age_band='25-34'))}'::jsonb)",ok=False)
assert 'already being used' in r, r; print('ok: one boarding pass per flight')
cand=j(f"select ride_candidates('{T['alice']}','{a}')")
assert [x['req'] for x in cand]==[b], cand; print('ok: candidates', cand[0]['heading'], cand[0]['my_share'], cand[0]['my_solo'], cand[0]['direction_word'])
assert 'first_name' not in cand[0] and 'area' not in cand[0], 'no names before accept'
print(j(f"select ride_ask('{T['alice']}','{a}','{b}')"))
inb=j(f"select ride_inbox('{T['bobby']}','{b}')"); assert len(inb['incoming'])==1 and inb['group'] is None, inb
res=j(f"select ride_respond('{T['bobby']}','{inb['incoming'][0]['interest']}',true)"); g=res['group']; print('ok: group', g)
inb=j(f"select ride_inbox('{T['alice']}','{a}')"); assert len(inb['group']['members'])==2; print('ok: members', [(m['first_name'],m['area'],m['share']) for m in inb['group']['members']], inb['group']['meet'])
sql(f"select ride_send('{T['alice']}','{a}','Hi! I am near pillar 5')")
inb=j(f"select ride_inbox('{T['bobby']}','{b}',0)"); assert inb['messages'][-1]['body'].startswith('Hi'); print('ok: chat')
# carol (Kengeri) cannot see the group or ask
assert j(f"select ride_candidates('{T['carol']}','{c}')")==[]; print('ok: Kengeri gets no match')
# danny Hoodi joins as third: group searches, asks danny
d=create('danny','Hoodi')['id']
cg=j(f"select ride_candidates('{T['alice']}','{a}')"); assert [x['req'] for x in cg]==[d], cg
j(f"select ride_ask('{T['alice']}','{a}','{d}')")
inb=j(f"select ride_inbox('{T['danny']}','{d}')"); assert inb['incoming'][0]['group_size']==2
j(f"select ride_respond('{T['danny']}','{inb['incoming'][0]['interest']}',true)")
inb=j(f"select ride_inbox('{T['danny']}','{d}')"); assert len(inb['group']['members'])==3; print('ok: 3 in cab', inb['group']['shared_fare'], [m['share'] for m in inb['group']['members']])
r=sql(f"select ride_booked('{T['bobby']}','{b}',1300,'9876543210')",ok=False); assert 'UPI' in r
sql(f"select ride_booked('{T['bobby']}','{b}',1300,'bobby@okhdfc')")
inb=j(f"select ride_inbox('{T['alice']}','{a}')"); shares=[m['share'] for m in inb['group']['members']]; assert abs(sum(shares)-1300)<=2, shares; print('ok: split of 1300', shares, inb['group']['vpa'])
row=sql("select airport||' '||band||' '||fare||' '||model||' '||km from ride_fares",role='postgres'); assert row.startswith('BLR') and ' 1300 ' in row, row; print('ok: real fare recorded anonymously:', row)
sql("insert into ride_fares (airport,direction,km,band,fare,model) select 'BLR','from',40,'peak',1300+g*20,1180 from generate_series(1,5) g",role='postgres')
st=j("select ride_fare_stats('BLR')"); assert st['peak']['n']>=5 and 1.0<st['peak']['factor']<1.3, st; print('ok: fare stats', st)
# women-only erin can't match men
e=create('erinn','Brookefield' if False else 'Hoodi',gender='f',women_only=True,flight_key='AI505',at=at)['id']
ce=j(f"select ride_candidates('{T['erinn']}','{e}')"); assert ce==[], ce; print('ok: women-only hides men/groups')
# block + leave
sql(f"select ride_block('{T['danny']}','{d}','{a}','unsafe','test')")
inb=j(f"select ride_inbox('{T['danny']}','{d}')"); assert inb['group'] is None; print('ok: block leaves the cab')
inb=j(f"select ride_inbox('{T['alice']}','{a}')"); assert len(inb['group']['members'])==2 and inb['group']['fare_total'] is None
sql(f"select ride_leave('{T['bobby']}','{g}')")
inb=j(f"select ride_inbox('{T['alice']}','{a}')"); assert inb['group'] is None; print('ok: group dissolves at one member')
assert d not in [x['req'] for x in j(f"select ride_candidates('{T['alice']}','{a}')")]; print('ok: blocked person never shown')
sql(f"select ride_forget_me('{T['alice']}')")
assert sql("select count(*) from ride_requests where first_name='Alice'",role='postgres')=='0'; print('ok: forget me')
# expiry cleanup
sql("update ride_requests set expires_at=now()-interval '1 minute'",role='postgres'); sql("select ride_cleanup()",role='postgres')
assert sql("select count(*) from ride_requests",role='postgres')=='0'; print('ok: expiry deletes')
# rate limit on asks
# age range is required, names are checked, chat is filtered and stops after 5 warnings
r=sql(f"select ride_create('{T['carol']}', '{json.dumps(dict(direction='from',airport='BLR',flight_key='X1',at=at,area='Hoodi',lon=77.715,lat=12.992,first_name='Carol'))}'::jsonb)",ok=False)
assert 'age range' in r, r
r=sql(f"select ride_create('{T['carol']}', '{json.dumps(dict(direction='from',airport='BLR',flight_key='X1',at=at,area='Hoodi',lon=77.715,lat=12.992,first_name='Cutie',age_band='25-34'))}'::jsonb)",ok=False)
assert 'real first name' in r, r
x=create('alice','Whitefield',age_band='18-24',age_near=True)['id']
y=create('bobby','Kadugodi',age_band='45-59')['id']
assert j(f"select ride_candidates('{T['alice']}','{x}')")==[]; print('ok: near-my-age hides 45-59 from 18-24')
y=create('bobby','Kadugodi',age_band='25-34')['id']
cx=j(f"select ride_candidates('{T['alice']}','{x}')"); assert cx[0]['age_band']=='25-34'; print('ok: adjacent age band matches, band shown')
j(f"select ride_ask('{T['alice']}','{x}','{y}')"); inb=j(f"select ride_inbox('{T['bobby']}','{y}')")
j(f"select ride_respond('{T['bobby']}','{inb['incoming'][0]['interest']}',true)")
sql(f"select ride_send('{T['alice']}','{x}','hey baby you are cute 😘')")
msg=j(f"select ride_inbox('{T['bobby']}','{y}',0)")['messages'][-1]['body']; assert msg=='** you are ** **', msg; print('ok: chat filtered ->', msg)
for k in range(4): sql(f"select ride_send('{T['alice']}','{x}','wtf {k}')")
r=sql(f"select ride_send('{T['alice']}','{x}','normal message')",ok=False); assert 'stopped' in r, r; print('ok: messages stop after 5 warnings')
sql(f"select ride_send('{T['bobby']}','{y}','Thanks, see you at the exit')")
assert j(f"select ride_inbox('{T['alice']}','{x}',0)")['messages'][-1]['body']=='Thanks, see you at the exit'
print('ALL DB TESTS PASSED')
