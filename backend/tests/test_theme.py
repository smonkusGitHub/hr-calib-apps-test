from copy import deepcopy
from test_access import workspace
from app.routers.theme import DEFAULTS
from app.models import AccessAudit
from sqlalchemy import select


def test_theme_is_shared_validated_and_only_admin_can_publish(workspace):
    client,db,users,current,app=workspace
    original=client.get('/api/settings/theme')
    assert original.status_code==200 and original.json()['colors']==DEFAULTS
    colors={**DEFAULTS,'changeBackground':'#E9F1FF','changeBorder':'#A8BDEB','changeText':'#263B70'}
    assert client.put('/api/settings/theme',json={'revision':0,'colors':colors}).status_code==403
    current['user']=users['admin']
    saved=client.put('/api/settings/theme',json={'revision':0,'colors':colors})
    assert saved.status_code==200,saved.text
    assert saved.json()['revision']==1
    current['user']=users['hr']
    assert client.get('/api/settings/theme').json()['colors']==colors
    current['user']=users['admin']
    assert client.put('/api/settings/theme',json={'revision':0,'colors':colors}).status_code==409
    bad=deepcopy(colors);bad['surface']='url(javascript:alert(1))'
    assert client.put('/api/settings/theme',json={'revision':1,'colors':bad}).status_code==422
    bad={**colors,'text':colors['surface']}
    assert client.put('/api/settings/theme',json={'revision':1,'colors':bad}).status_code==422
    assert client.get('/api/settings/theme').json()['colors']==colors
    audit=db.scalar(select(AccessAudit).where(AccessAudit.action=='theme_saved'))
    assert audit.actor_id==users['admin'].id
    assert audit.detail['changed_colours']['changeBackground']['previous']==DEFAULTS['changeBackground']


def test_theme_rejects_unknown_keys_bad_values_and_non_admin_saves_in_every_role(workspace):
    client,db,users,current,app=workspace
    for role in ('manager','hr','other'):
        current['user']=users[role]
        assert client.get('/api/settings/theme').status_code==200
        assert client.put('/api/settings/theme',json={'revision':0,'colors':DEFAULTS}).status_code==403
    current['user']=users['admin']
    bad_bodies=[
        {**DEFAULTS,'injected':'#123456'},
        {k:v for k,v in DEFAULTS.items() if k!='surface'},
        {**DEFAULTS,'surface':'#FFF'},
        {**DEFAULTS,'surface':'red'},
        {**DEFAULTS,'surface':'#FFFFFF;}body{background:url(x)'},
        {**DEFAULTS,'surface':'#GGGGGG'},
        {**DEFAULTS,'surface':None},
        {f'k{i}':'#000000' for i in range(200)},
    ]
    for colors in bad_bodies:
        assert client.put('/api/settings/theme',json={'revision':0,'colors':colors}).status_code==422,colors
    assert client.put('/api/settings/theme',json={'revision':-1,'colors':DEFAULTS}).status_code==422
    assert client.get('/api/settings/theme').json()=={'revision':0,'colors':DEFAULTS}
    assert db.scalar(select(AccessAudit).where(AccessAudit.action=='theme_saved')) is None
    colors={**DEFAULTS,'accent':'#0A5CC8'}
    assert client.put('/api/settings/theme',json={'revision':0,'colors':colors}).status_code==200
    audits=db.scalars(select(AccessAudit).where(AccessAudit.action=='theme_saved')).all()
    assert len(audits)==1 and audits[0].target_id=='theme' and audits[0].detail['revision']==1
    assert set(audits[0].detail['changed_colours'])=={'accent'}
