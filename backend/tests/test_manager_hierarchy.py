from test_prototype import pilot, login
from test_revised_imports import files, request_body, commit_preview


def test_manager_ancestry_is_stable_and_does_not_reveal_out_of_scope_or_withheld_people(pilot):
    client,_=pilot;login(client)
    wf,years=files(years=('2026',));commit_preview(client,request_body(wf,years))
    detail=client.get('/api/employees/000004').json()
    assert detail['ancestor_ids']==['000002','000001']
    assert detail['depth']==2
    rows=client.get('/api/employees',params={'summary':True}).json()
    assert next(e for e in rows if e['employee_id']=='000004')['ancestor_ids']==detail['ancestor_ids']
    assert client.put('/api/prototype/persona-mapping',json={'profile_id':'demo-finance-manager','employee_id':'000001'}).status_code==200
    login(client,'demo-finance-manager')
    rows=client.get('/api/employees',params={'summary':True}).json()
    allowed={e['employee_id'] for e in rows}
    assert all(set(e['ancestor_ids']) <= allowed for e in rows)
    assert next(e for e in rows if e['employee_id']=='000004')['ancestor_ids']==['000002']
    session=client.post('/api/sessions',json={'name':'Hierarchy privacy','manager_employee_id':'000001'}).json()
    assert client.put(f"/api/sessions/{session['id']}/exclusions/000002",json={'hidden':True}).status_code==200
    rows=client.get('/api/employees',params={'summary':True,'session_id':session['id']}).json()
    # Hidden 000002 and the view root 000001 stay in the chain as IDs only; 000002's record is absent.
    assert '000002' not in {e['employee_id'] for e in rows}
    assert next(e for e in rows if e['employee_id']=='000004')['ancestor_ids']==['000002','000001']
    assert all(set(e['ancestor_ids']) <= allowed | {'000001'} for e in rows)
