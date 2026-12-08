from datetime import datetime
from sqlalchemy import select
from test_access import workspace
from test_review_enhancements import configure
from app.models import Employee, EmployeeAssessment, WorkforceSnapshot, ReviewCycle, ReviewDecision
from app.seed import generate_records


def prepare(db,users):
    configure(db,users['admin'])
    rows=generate_records()
    # Manager M cannot see people in this parallel organisation branch.
    for index in range(9):
        record=rows[index];record.pop('objectives')
        eid=f'FIN-{index}'
        db.add(Employee(**{**record,'employee_id':eid,'employee_name':f'Confidential Name {index}','manager_employee_id':'OTHER','department':'Finance' if index<5 else 'Small department'}))
        db.add(WorkforceSnapshot(employee_id=eid,batch_id='batch',data={'function':'Corporate' if index<5 else 'Small function','email':f'private{index}@example.test','start_date':{'value':'2020-01-01'}}))
        db.add(EmployeeAssessment(id=f'assessment-{eid}',employee_id=eid,cycle_id='review',batch_id='batch',source={'overall':{'value':5,'status':'rated'},'calculated':2.5,'goals':[]},calibrated_rating=[1,2,3,4,5,3,3,3,3][index],rationale='PRIVATE RATIONALE'))
    db.commit()


def test_benchmarks_expose_only_whole_group_counts_and_do_not_expand_employee_access(workspace):
    client,db,users,current,app=workspace
    prepare(db,users)
    current['user']=users['manager']
    before={e['employee_id'] for e in client.get('/api/employees').json()}
    assert not any(e.startswith('FIN-') for e in before)
    response=client.get('/api/curve/benchmarks?dimension=department')
    assert response.status_code==200,response.text
    data=response.json()
    assert set(data)=={'review_year','dimension','minimum_rated','groups'}
    assert data['review_year']=='2026' and data['minimum_rated']==5
    finance=next(g for g in data['groups'] if g['label']=='Finance')
    assert finance=={'label':'Finance','counts':[1,1,1,1,1],'rated_count':5}
    assert all(g['label']!='Small department' for g in data['groups'])
    assert all(set(g)=={'label','counts','rated_count'} for g in data['groups'])
    assert 'Confidential Name' not in response.text and 'FIN-' not in response.text and 'PRIVATE' not in response.text and '@' not in response.text
    assert {e['employee_id'] for e in client.get('/api/employees').json()}==before
    assert client.get('/api/employees/FIN-0').status_code==404
    assert client.patch('/api/employees/FIN-0/calibration',json={'calibrated_rating':3}).status_code==404
    # No person, arbitrary field, or intersection dimension can be requested.
    assert client.get('/api/curve/benchmarks?dimension=employee_id').status_code==422
    assert client.get('/api/curve/benchmarks?dimension=manager').status_code==422
    assert client.get('/api/curve/benchmarks?dimension=function').json()['groups']==[{'label':'Corporate','counts':[1,1,1,1,1],'rated_count':5}]
    assert client.get('/api/curve/benchmarks?dimension=depth').json()['groups']==[{'label':'Level 2 below CEO','counts':[1,1,5,1,1],'rated_count':9}]


def test_benchmarks_use_live_calibration_and_suppress_groups_below_five(workspace):
    client,db,users,current,app=workspace
    prepare(db,users)
    current['user']=users['admin']
    assert client.patch('/api/employees/FIN-4/calibration',json={'calibrated_rating':3}).status_code==200
    data=client.get('/api/curve/benchmarks').json()
    assert next(g for g in data['groups'] if g['label']=='Finance')['counts']==[1,1,2,1,0]
    assert client.put('/api/employees/FIN-4/eligibility',json={'excluded':True,'reason':'Other'}).status_code==200
    assert all(g['label']!='Finance' for g in client.get('/api/curve/benchmarks').json()['groups'])
    db.add(ReviewCycle(id='empty',name='2025',locked=True));db.commit()
    assert client.get('/api/curve/benchmarks?cycle_id=empty').json()['groups']==[]
    assert client.get('/api/curve/benchmarks?cycle_id=missing').status_code==404
    current['user']=users['manager']
    assert client.get('/api/curve/benchmarks?session_id=unrelated-session').status_code==404
    users['manager'].active=False;db.commit()
    assert client.get('/api/curve/benchmarks').status_code==403


def test_additional_benchmarks_use_configured_bands_and_keep_small_groups_private(workspace):
    from app.models import PublishedContent
    client,db,users,current,app=workspace
    prepare(db,users)
    for index in range(9):
        snapshot=db.get(WorkforceSnapshot,f'FIN-{index}')
        snapshot.data={**snapshot.data,'age':38 if index<5 else 58,'gender':'Female' if index<5 else 'Small gender group','location':'Auckland' if index<5 else 'Small location','team':'Operations' if index<5 else 'Small team','employment_category':'Permanent' if index<5 else 'Small category'}
        employee=db.get(Employee,f'FIN-{index}')
        employee.position_level='B' if index<5 else 'C'
        employee.employment_status='Working' if index<5 else 'Leave'
    db.add(PublishedContent(key='category_bands',revision=1,data={'age':[{'label':'Under 40','upper':40},{'label':'40 and over','upper':None}],'tenure':[{'label':'Under 7 years','upper':7},{'label':'7 years or more','upper':None}]}))
    db.commit()
    current['user']=users['manager']
    expected={'age_band':'Under 40','gender':'Female','location':'Auckland','team':'Operations','position_level':'B','employment_category':'Permanent','employment_status':'Working'}
    for dimension,label in expected.items():
        response=client.get(f'/api/curve/benchmarks?dimension={dimension}')
        assert response.status_code==200,response.text
        assert response.json()['groups']==[{'label':label,'counts':[1,1,1,1,1],'rated_count':5}]
        assert 'FIN-' not in response.text and 'Confidential Name' not in response.text
    tenure=client.get('/api/curve/benchmarks?dimension=tenure').json()['groups']
    assert tenure==[{'label':'Under 7 years','counts':[1,1,5,1,1],'rated_count':9}]
