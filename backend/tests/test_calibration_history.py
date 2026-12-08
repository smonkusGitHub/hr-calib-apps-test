from test_access import workspace
from test_review_enhancements import configure
from app.models import ReviewCycle, TeamGrant, Employee, AccessAudit
from sqlalchemy import select


def test_history_preserves_decisions_revisions_identity_and_cycle(workspace):
    client, db, users, current, app = workspace
    current["user"] = users["manager"]
    configure(db, users["admin"])
    def patch(**body):
        response=client.patch('/api/employees/A/calibration',json=body)
        assert response.status_code==200,response.text
    def history():
        response=client.get('/api/employees/A/calibration-history')
        assert response.status_code==200,response.text
        return response.json()
    patch(calibrated_rating=4)
    patch(rationale='Manager explanation',rationale_reason='Rating standard applied too strictly')
    patch(rationale='Manager revised explanation')
    first=history()
    assert first['change_count']==1
    assert len(first['decisions'])==1
    entries=first['decisions'][0]['entries']
    assert len(entries)==3
    assert entries[0]['from_rating'] is None and entries[0]['to_rating']==4
    assert entries[1]['rationale']=='Manager explanation'
    assert entries[2]['rationale']=='Manager revised explanation'
    assert entries[0]['actor_role']=='manager'
    assert entries[0]['actor_id']==users['manager'].id
    original_name=entries[0]['actor_name']
    db.get(Employee,'M').employee_name='Renamed account'
    users['manager'].role='administrator';db.commit()
    assert history()['decisions'][0]['entries'][0]['actor_name']==original_name
    assert history()['decisions'][0]['entries'][0]['actor_role']=='manager'
    # An HRBP can make a further decision through their authorised team grant.
    db.add(TeamGrant(user_id=users['hr'].id,manager_employee_id='M',can_calibrate=True));db.commit()
    current['user']=users['hr']
    patch(calibrated_rating=3)
    patch(rationale='HRBP cross-team evidence',rationale_reason='Inconsistent treatment across comparable roles')
    second=history()
    assert second['change_count']==2 and len(second['decisions'])==2
    assert second['decisions'][0]['entries'][0]['actor_role']=='hr_partner'
    assert second['decisions'][1]['entries'][1]['rationale']=='Manager explanation'
    assert second['decisions'][0]['entries'][0]['retained_rationale']
    assert client.post('/api/employees/A/revert').status_code==200
    reverted=history()
    assert reverted['change_count']==3
    assert reverted['decisions'][0]['entries'][0]['kind']=='reversal'
    assert reverted['decisions'][1]['entries'][1]['rationale']=='HRBP cross-team evidence'
    # Idempotent saving does not create another revision.
    patch(rationale='')
    assert history()==reverted
    current['user']=users['admin']
    db.add(ReviewCycle(id='another',name='2027',locked=False));db.commit()
    assert client.get('/api/employees/A/calibration-history?cycle_id=another').json()['decisions']==[]
    current['user']=users['other']
    assert client.get('/api/employees/A/calibration-history').status_code==404
    assert client.get('/api/employees/A/calibration-history?previous_year=true').status_code==404


def test_legacy_events_remain_available_without_inventing_identity(workspace):
    from app.models import CalibrationEvent
    client,db,users,current,app=workspace
    current['user']=users['admin']
    db.add(CalibrationEvent(employee_id='A',from_rating=5,to_rating=3,rationale='Earlier evidence',actor_id=users['manager'].id))
    db.commit()
    data=client.get('/api/employees/A/calibration-history').json()
    assert data['change_count']==1
    entry=data['decisions'][0]['entries'][0]
    assert entry['rationale']=='Earlier evidence'
    assert entry['actor_id']==users['manager'].id
    assert not entry['metadata_recorded']
    assert entry['actor_role']=='Not recorded'


def test_activity_detail_has_actual_changes_and_is_admin_only(workspace):
    from app.prototype import validate_mode
    client,db,users,current,app=workspace
    app.dependency_overrides[validate_mode]=lambda:None
    current['user']=users['admin']
    configure(db,users['admin'])
    assert client.patch('/api/employees/A/calibration',json={'calibrated_rating':4,'rationale':'First explanation','rationale_reason':'No rating provided'}).status_code==200
    assert client.patch('/api/employees/A/calibration',json={'calibrated_rating':3,'rationale':'Second explanation'}).status_code==200
    response=client.get('/api/prototype/audit')
    assert response.status_code==200,response.text
    events=[e for e in response.json() if e['action']=='calibration_changed']
    latest=next(e for e in events if e['detail']['new_rating']==3)
    assert latest['detail']['previous_rating']==4
    assert latest['detail']['rationale']=='Second explanation'
    assert latest['detail']['previous_rationale']=='First explanation'
    assert latest['detail']['review_year']=='2026'
    assert latest['actor_id']==users['admin'].id
    current['user']=users['manager']
    assert client.get('/api/prototype/audit').status_code==403
