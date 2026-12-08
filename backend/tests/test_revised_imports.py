import base64
import io
import json
from pathlib import Path

from fastapi import HTTPException
from openpyxl import Workbook
import pytest
from sqlalchemy import select

from app.models import AppDataState, AppUser, Employee, EmployeeAssessment, ImportRun, ReviewCycle, WorkforceSnapshot
from app.revised_imports import WF_COLUMNS, PDP_COLUMNS, read_table, build_revised_plan, csv_bytes
from test_prototype import pilot, login


def workforce_rows():
    rows = []
    for eid, position, parent in [('000001','P1','outside'), ('000002','P2','P1'), ('000003','P2','P1'), ('000004','P3','P2')]:
        row = dict.fromkeys(WF_COLUMNS, '')
        row.update({'User/Employee ID': eid, 'First Name': 'Fictional', 'Last Name': eid, 'Title': 'Sample role',
                    'Position ID': position, 'Manager Position ID': parent, 'Manager Name': 'Source manager display',
                    'Department': 'Example', 'Position Level': 'D', 'Employment Status': 'Working',
                    'Age': '42', 'Start Date': '2020-01-01', 'Gender': 'Female', 'Pay Grade': 'PG_D', 'FTE': '1'})
        rows.append(row)
    return rows


def pdp_rows(year='2026'):
    def row(section, name):
        r = dict.fromkeys(PDP_COLUMNS, '')
        r.update({'Employee User ID': '000004', 'Goal Key': section + name, 'Section': section, 'Goal Name': name,
                  'Preferred Name': 'Fictional', 'Last Name': '000004'})
        return r
    if year == '2025':
        goal = row('Performance', 'Goal');goal.update({'Weight':'100','Official Rating — year-end':'3'})
        summary = row('Overall Rating', 'Overall');summary.update({'Overall Rating':'3.5','Calculated Overall Rating':'3.55'})
        return [goal,summary]
    goals = []
    for i, section in enumerate(['Performance','Performance','Values','Team']):
        r = row(section, 'Goal');r.update({'Goal Key': section, 'Metric / Description':f'Measure {i}', 'Weight':'0.25',
             'Official Rating — year-end':'3', 'Self Rating — year-end':'4',
             'Year-end — employee comment':'Employee goal evidence', 'Year-end — other reviewer comments':'Reviewer goal evidence',
             'Mid-year — employee section comment':'Shared section evidence' if section=='Performance' else ''})
        goals.append(r)
    summary = row('Overall Rating', 'Overall');summary.update({'Overall Rating':'3','Calculated Overall Rating':'3.625',
        'Official Rating — year-end':'4','Self Rating — year-end':'5', 'Year-end — employee comment':'Employee overall evidence',
        'Year-end — other reviewer comments':'Reviewer overall evidence'})
    return goals+[summary]


def workbook(rows, sheet='First Release', unsafe_sheet=False):
    wb=Workbook();ws=wb.active;ws.title=sheet
    ws.append(list(rows[0]));
    for row in rows:ws.append(list(row.values()))
    if unsafe_sheet:
        other=wb.create_sheet('Sheet1');other.append(['Date of Birth','Amount']);other.append(['1980-01-01','999999'])
    out=io.BytesIO();wb.save(out);return out.getvalue()


def files(years=('2025','2026'), xlsx=False):
    w=workforce_rows();wf={'name':'Workforce.xlsx' if xlsx else 'Workforce.csv', 'data':workbook(w,unsafe_sheet=True) if xlsx else csv_bytes(w)}
    reviews=[{'year':y, 'name':f'{y} PDP.xlsx' if xlsx else f'{y} PDP.csv',
        'data':workbook(pdp_rows(y),'Master Goals Anonymised') if xlsx else csv_bytes(pdp_rows(y)),
        'weight_unit':'percent' if y=='2025' else 'fraction','round_overall':y=='2025'} for y in years]
    return wf,reviews


def request_body(wf,reviews):
    def encoded(f):return {'name':f['name'],'data_base64':base64.b64encode(f['data']).decode()}
    return {'workforce':encoded(wf),'years':[{**encoded(r),'year':r['year'],'weight_unit':r['weight_unit'],'round_overall':r['round_overall']} for r in reviews],
            'current_year':'2026','comparison_year':'2025' if len(reviews)>1 else None}


def preview(client,body):
    result=client.post('/api/import-runs/preview',json=body)
    assert result.status_code==200,result.text
    return result.json()


def test_xlsx_and_csv_produce_same_allowed_mapping_and_preserve_evidence():
    plans=[]
    for xlsx in [False,True]:
        wf,rs=files(xlsx=xlsx);w,wm=read_table(wf['data'],wf['name'],kind='workforce')
        r,m=read_table(rs[1]['data'],rs[1]['name'],kind='pdp')
        plan,meta=build_revised_plan(w,wm,r,m,cycle='2026',weight_unit='fraction')
        assert plan.summary()['valid']
        assert plan.workforce['000004']['manager_employee_id']=='000002'
        assert plan.workforce['000004']['age']==42
        assert not {'birth_date','gross_amount','currency'} & set(plan.workforce['000004'])
        evidence=plan.assessments['000004']
        assert evidence['overall']['value']==3 and evidence['overall_review']['official_rating']=='4'
        assert str(evidence['calculated'])=='3.625'
        assert len([g for g in evidence['goals'] if g['section']=='My Performance Goals'])==2
        mids=[g for g in evidence['goals'] if g['section']=='Mid-Year Assessment']
        assert len(mids)==1 and mids[0]['comments'][0]['employee_comment']=='Shared section evidence'
        assert str(evidence['goals'][0]['weight'])=='25.00'
        plans.append((plan.workforce,plan.assessments,wm['normalized_sha256'],m['normalized_sha256']))
    assert plans[0]==plans[1]


def test_2025_half_up_rounding_leaves_calculated_rating_unchanged():
    wf,rs=files();w,wm=read_table(wf['data'],wf['name'],kind='workforce');r,m=read_table(rs[0]['data'],rs[0]['name'],kind='pdp')
    p,_=build_revised_plan(w,wm,r,m,cycle='2025',weight_unit='percent',round_overall=True)
    assert p.assessments['000004']['overall']['value']==4
    assert str(p.assessments['000004']['calculated'])=='3.55'
    assert p.assessments['000004']['original_overall']=='3.5'


def test_rejects_wrong_sheet_formulas_private_columns_and_duplicate_employee_ids():
    rows=workforce_rows();data=workbook(rows,unsafe_sheet=True)
    with pytest.raises(ValueError,match='Missing columns|First Release'):
        read_table(data,'workforce.xlsx',kind='workforce',sheet='Sheet1')
    rows[0]['Title']='=1+1'
    with pytest.raises(ValueError,match='Formula'):
        read_table(workbook(rows),'workforce.xlsx',kind='workforce')
    rows=workforce_rows();rows[0]['Date of Birth']='1980-01-01'
    # A consistent extra column must still be rejected.
    for r in rows[1:]:r['Date of Birth']=''
    with pytest.raises(ValueError,match='outside this import scope'):
        read_table(csv_bytes(rows),'workforce.csv',kind='workforce')


def test_multi_year_api_loads_once_and_maps_profile_summary_comparison_and_table(pilot,monkeypatch):
    client,factory=pilot;login(client)
    wf,rs=files(xlsx=True);body=request_body(wf,rs)
    result=preview(client,body)
    assert result['population']['incoming']==4
    assert client.post(f"/api/import-runs/{result['id']}/commit",json={}).status_code==422
    response=client.post(f"/api/import-runs/{result['id']}/commit",json={'acknowledge_warnings':True})
    assert response.status_code==200,response.text
    data=response.json();current=data['current_cycle_id']
    person=client.get('/api/employees/000004',params={'cycle_id':current}).json()
    assert person['age']==42 and person['rating_overall_last_year']==4
    assert person['overall_summary_comments']=='Reviewer overall evidence' and person['self_overall']=='Employee overall evidence'
    assert person['official_rating_overall']==3.625 and person['self_rating_overall']==4
    assert len(client.get('/api/employees').json())==4
    table=client.get(f'/api/imports/data/{current}/pdp').json()
    assert 'Year-end — other reviewer comments' in table['columns'] and table['employee_count']==1
    assert table['total'] == 5
    assert table['columns'][:len(PDP_COLUMNS)] == PDP_COLUMNS
    workforce=client.get(f'/api/imports/data/{current}/workforce').json()
    assert 'Age' in workforce['columns'] and 'Date of Birth' not in workforce['columns']
    with factory() as db:
        assert db.get(ImportRun,result['id']).data is None
        revision=db.get(AppDataState,1).revision
    duplicate=client.post(f"/api/import-runs/{result['id']}/commit",json={'acknowledge_warnings':True})
    assert duplicate.status_code==200 and duplicate.json()['duplicate']
    with factory() as db:assert db.get(AppDataState,1).revision==revision
    assert preview(client,body)['status']=='committed'
    from app.access import descendants
    with factory() as db:
        assert descendants(db,'000002')=={'000004'} and descendants(db,'000003')==set()
        assert not {'birth_date','gross_amount'} & set(db.get(WorkforceSnapshot,'000004').data)


def test_group_rolls_back_all_years_on_second_apply_failure(pilot,monkeypatch):
    from app import import_runs
    client,factory=pilot;login(client);wf,rs=files()
    result=preview(client,request_body(wf,rs));original=import_runs.commit_import;calls=[]
    def failing(*args,**kwargs):
        calls.append(1)
        if len(calls)==2:raise HTTPException(409,'Simulated second-year failure')
        return original(*args,**kwargs)
    monkeypatch.setattr(import_runs,'commit_import',failing)
    response=client.post(f"/api/import-runs/{result['id']}/commit",json={'acknowledge_warnings':True})
    assert response.status_code==409
    with factory() as db:
        assert not db.get(Employee,'000004')
        assert not db.scalar(select(ReviewCycle).where(ReviewCycle.name=='2025'))
        assert db.get(ImportRun,result['id']).status=='validated'
        assert db.get(ImportRun,result['id']).data


def test_stale_preview_and_locked_year_prevent_commit_and_keep_population(pilot,monkeypatch):
    client,factory=pilot;login(client);wf,rs=files();body=request_body(wf,rs)
    result=preview(client,body)
    client.patch('/api/review-cycles/prototype-2026',json={'locked':True})
    assert client.post(f"/api/import-runs/{result['id']}/commit",json={'acknowledge_warnings':True}).status_code==409
    with factory() as db:assert not db.get(Employee,'000004')
    refreshed=preview(client,body)
    assert refreshed['id']==result['id']
    assert client.post(f"/api/import-runs/{result['id']}/commit",json={'acknowledge_warnings':True}).status_code==200
    client.patch('/api/review-cycles/'+client.get('/api/review-cycles').json()['active_cycle_id'],json={'locked':True})
    assert client.post('/api/import-runs/preview',json=body).status_code==409


def test_arbitrary_valid_extracts_are_accepted_and_administrator_check_remains(pilot):
    client,_=pilot;login(client);wf,rs=files()
    assert client.post('/api/import-runs/preview',json=request_body(wf,rs)).status_code==200
    login(client,'demo-finance-manager')
    assert client.post('/api/import-runs/preview',json={}).status_code==403
    assert client.post('/api/import-runs/not-found/commit',json={}).status_code==403


def test_position_derived_manager_scope_and_session_outputs_are_enforced(pilot,monkeypatch):
    from app.models import TeamGrant
    client,factory=pilot;login(client);wf,rs=files()
    result=preview(client,request_body(wf,rs))
    loaded=client.post(f"/api/import-runs/{result['id']}/commit",json={'acknowledge_warnings':True}).json()
    current=loaded['current_cycle_id']
    with factory() as db:
        db.get(AppUser,'demo-finance-manager').employee_id='000002'
        db.get(AppUser,'demo-member-manager').employee_id='000003'
        db.add(TeamGrant(user_id='demo-hr-partner',manager_employee_id='000002',can_calibrate=False))
        prior=db.get(ReviewCycle,db.get(ReviewCycle,current).previous_cycle_id).id
        db.commit()
    login(client,'demo-finance-manager')
    for cycle in [current,prior]:
        rows=client.get('/api/employees',params={'cycle_id':cycle}).json()
        assert {r['employee_id'] for r in rows}=={'000004'}
        assert client.get('/api/employees/000002',params={'cycle_id':cycle}).status_code==404
        assert client.get('/api/employees/000001',params={'cycle_id':cycle}).status_code==404
    session=client.post('/api/sessions',json={'name':'Confidential','manager_employee_id':'000002','cycle_id':current}).json()
    assert client.put(f"/api/sessions/{session['id']}/exclusions/000004",json={'hidden':True}).status_code==200
    assert client.get('/api/employees',params={'session_id':session['id']}).json()==[]
    assert client.get('/api/employees/000004',params={'session_id':session['id']}).status_code==404
    assert client.get('/api/health',params={'session_id':session['id']}).json()['employee_count']==0
    login(client,'demo-member-manager')
    assert client.get('/api/employees').json()==[]
    assert client.get('/api/employees/000004').status_code==404
    login(client,'demo-hr-partner')
    assert {r['employee_id'] for r in client.get('/api/employees').json()}=={'000004'}
    assert client.patch('/api/employees/000004/calibration',json={'calibrated_rating':4}).status_code==404


def test_numeric_precision_and_invalid_unadjusted_scores_fail_before_staging():
    rows=workforce_rows();rows[0]['FTE']='1e999999'
    with pytest.raises(ValueError,match='supported precision'):
        read_table(csv_bytes(rows),'workforce.csv',kind='workforce')
    wf,rs=files();w,wm=read_table(wf['data'],wf['name'],kind='workforce')
    r,m=read_table(rs[1]['data'],rs[1]['name'],kind='pdp')
    next(row for row in r if row['Section']=='Overall Rating')['Unadjusted Overall Rating']='NaN'
    with pytest.raises(ValueError,match='Unadjusted overall rating'):
        build_revised_plan(w,wm,r,m,cycle='2026',weight_unit='fraction')


def test_company_profile_cannot_stage_or_commit_legacy_profile_fields(pilot,monkeypatch):
    from app.config import settings
    from app.prototype import fixture
    from app.import_service import stage_import,commit_import
    client,factory=pilot;login(client)
    monkeypatch.setattr(settings,'deployment_profile','company_azure')
    with factory() as db:
        actor=db.get(AppUser,'demo-administrator')
        with pytest.raises(HTTPException) as staged:
            stage_import(db,actor,*fixture(),cycle_name='2026')
        assert staged.value.status_code==422
        with pytest.raises(HTTPException) as committed:
            commit_import(db,actor,'any-legacy-batch')
        assert committed.value.status_code==422
        assert db.query(ImportRun).count()==0


def test_company_revised_service_can_load_group_without_legacy_ingress(pilot,monkeypatch):
    from app.config import settings
    from app.import_runs import stage_run,commit_run
    client,factory=pilot
    monkeypatch.setattr(settings,'deployment_profile','company_azure')
    monkeypatch.setattr(settings,'prototype_mode',False)
    wf,years=files()
    with factory() as db:
        actor=db.get(AppUser,'demo-administrator')
        staged=stage_run(db,actor,wf,years,current_year='2026',comparison_year='2025')
        loaded=commit_run(db,actor,staged['id'],acknowledge_warnings=True)
        assert loaded['status']=='committed'
        assert db.get(Employee,'000004').manager_employee_id=='000002'


def test_distinct_goal_keys_with_identical_names_and_metrics_remain_distinct():
    wf,rs=files();w,wm=read_table(wf['data'],wf['name'],kind='workforce')
    rows=pdp_rows();rows[0]['Goal Key']='goal-A';rows[1]['Goal Key']='goal-B'
    rows[1]['Metric / Description']=rows[0]['Metric / Description']
    r,m=read_table(csv_bytes(rows),'2026.csv',kind='pdp')
    plan,_=build_revised_plan(w,wm,r,m,cycle='2026',weight_unit='fraction')
    assert plan.summary()['valid']
    goals=[g for g in plan.assessments['000004']['goals'] if g['section']=='My Performance Goals']
    assert len(goals)==2 and {g['source_key'] for g in goals}=={'goal-A','goal-B'}


def test_midyear_reviewer_contexts_are_preserved_while_repeated_text_is_displayed_once():
    from app.assessment_data import join_comments
    wf,rs=files();w,wm=read_table(wf['data'],wf['name'],kind='workforce')
    rows=pdp_rows()
    for row,owner in zip(rows[:2],['reviewer-A','reviewer-B']):
        row['Mid-year — other reviewer section comments']='Same corroborating evidence'
        row['Mid-year — other reviewer IDs']=owner
    r,m=read_table(csv_bytes(rows),'2026.csv',kind='pdp')
    plan,_=build_revised_plan(w,wm,r,m,cycle='2026',weight_unit='fraction')
    mids=[g for g in plan.assessments['000004']['goals'] if g['section']=='Mid-Year Assessment']
    assert len(mids)==1
    assert {c['reviewer_ids'] for c in mids[0]['comments'] if c.get('reviewer_ids')}=={'reviewer-A','reviewer-B'}
    assert join_comments(mids[0],'manager_comment')=='Same corroborating evidence'



def commit_preview(client, body):
    staged = preview(client, body)
    assert staged['valid'], staged
    response = client.post(f"/api/import-runs/{staged['id']}/commit", json={'acknowledge_warnings': True})
    assert response.status_code == 200, response.text
    return response.json()


def test_independent_workforce_then_pdp_preserves_hierarchy_and_moderation(pilot):
    client, factory = pilot; login(client)
    wf, years = files(years=('2026',))
    body = request_body(wf, years)
    first = commit_preview(client, {**body, 'years': []})
    cycle = first['current_cycle_id']
    with factory() as db:
        before = db.get(WorkforceSnapshot, '000004').data.copy()
    second = commit_preview(client, {**body, 'workforce': None})
    assert second['workforce_uploaded'] is False
    with factory() as db:
        assert db.get(WorkforceSnapshot, '000004').data == before
        assert db.get(Employee, '000004').manager_employee_id == '000002'
        assessment = db.scalar(select(EmployeeAssessment).where(EmployeeAssessment.employee_id == '000004', EmployeeAssessment.cycle_id == cycle))
        assert assessment.source['overall']['value'] == 3
        assert assessment.calibrated_rating == 3
        assessment.moderated = True; assessment.calibrated_rating = 5; assessment.rationale = 'Retained decision'
        db.commit()
    # Replace PDP with new source evidence; preserve an explicit moderation decision.
    rows = pdp_rows(); rows[-1]['Overall Rating'] = '4'
    years[0]['data'] = csv_bytes(rows)
    changed = request_body(wf, years)
    commit_preview(client, {**changed, 'workforce': None})
    # Then update only Workforce. Source evidence must survive.
    workforce = workforce_rows(); workforce[-1]['Title'] = 'Updated title'
    wf['data'] = csv_bytes(workforce)
    commit_preview(client, {**request_body(wf, years), 'years': []})
    with factory() as db:
        assessment = db.scalar(select(EmployeeAssessment).where(EmployeeAssessment.employee_id == '000004', EmployeeAssessment.cycle_id == cycle))
        assert assessment.source['overall']['value'] == 4
        assert assessment.calibrated_rating == 5 and assessment.rationale == 'Retained decision'
        assert assessment.review_required
        assert db.get(Employee, '000004').position_title == 'Updated title'
    catalog = client.get('/api/imports/data').json()
    loaded_cycle = next(c for c in catalog['cycles'] if c['id'] == cycle)
    assert loaded_cycle['filenames'] == {'workforce': 'Workforce.csv', 'pdp': '2026 PDP.csv'}


def test_pdp_can_arrive_before_workforce_without_granting_team_membership(pilot):
    client, factory = pilot; login(client)
    wf, years = files(years=('2026',)); body = request_body(wf, years)
    first = commit_preview(client, {**body, 'workforce': None})
    assert any(i['code'] == 'pdp_waiting_for_workforce' for i in first['years'][0]['validation']['issues'])
    cycle = first['current_cycle_id']
    with factory() as db:
        assert db.get(Employee, '000004').active is False
        assert db.get(Employee, '000004').manager_employee_id is None
        assert db.get(WorkforceSnapshot, '000004') is None
    assert client.get(f'/api/imports/data/{cycle}/pdp').json()['employee_count'] == 1
    assert client.get(f'/api/imports/data/{cycle}/workforce').json()['employee_count'] == 0
    commit_preview(client, {**body, 'years': []})
    with factory() as db:
        assert db.get(Employee, '000004').active is True
        assert db.get(Employee, '000004').manager_employee_id == '000002'
        assessment = db.scalar(select(EmployeeAssessment).where(EmployeeAssessment.employee_id == '000004', EmployeeAssessment.cycle_id == cycle))
        assert assessment.source['overall']['value'] == 3
        assert 'goals' not in assessment.source and 'overall_review' not in assessment.source
        assert len(assessment.source['rows']) == 5
        assert assessment.source['rows'][-1]['Year-end — other reviewer comments'] == 'Reviewer overall evidence'


def test_sheet_detection_ignores_names_and_non_extract_sheets():
    data = workbook(workforce_rows(), sheet='Any workforce name', unsafe_sheet=True)
    rows, meta = read_table(data, 'renamed.xlsx', kind='workforce')
    assert len(rows) == 4 and meta['sheet'] == 'Any workforce name'
    data = workbook(pdp_rows(), sheet='Any PDP name')
    rows, meta = read_table(data, 'renamed.xlsx', kind='pdp')
    assert len(rows) == 5 and meta['sheet'] == 'Any PDP name'
    wb = Workbook(); wb.active.append(['Read me']); ws = wb.create_sheet('Evidence')
    ws.append(PDP_COLUMNS)
    for row in pdp_rows(): ws.append([row[k] for k in PDP_COLUMNS])
    out = io.BytesIO(); wb.save(out)
    assert read_table(out.getvalue(), 'notes-first.xlsx', kind='pdp')[1]['sheet'] == 'Evidence'


def test_ambiguous_and_missing_extract_sheets_have_actionable_errors():
    wb = Workbook()
    for ws in [wb.active, wb.create_sheet('Second extract')]:
        ws.append(PDP_COLUMNS)
        for row in pdp_rows(): ws.append([row[k] for k in PDP_COLUMNS])
    out = io.BytesIO(); wb.save(out)
    with pytest.raises(ValueError, match='Multiple worksheets'):
        read_table(out.getvalue(), 'ambiguous.xlsx', kind='pdp')
    with pytest.raises(ValueError, match='No worksheet contains'):
        read_table(workbook([{'Wrong header': 'data'}]), 'missing.xlsx', kind='pdp')


def test_empty_upload_is_rejected_and_invalid_pdp_still_fails(pilot):
    client, _ = pilot; login(client)
    response = client.post('/api/import-runs/preview', json={'current_year': '2026'})
    assert response.status_code == 422
    wf, years = files(years=('2026',))
    rows = pdp_rows(); rows[-1]['Overall Rating'] = '99'; years[0]['data'] = csv_bytes(rows)
    response = client.post('/api/import-runs/preview', json={**request_body(wf, years), 'workforce': None})
    assert response.status_code == 422


def test_restart_accepts_independent_non_allowlisted_uploads(pilot):
    from app.prototype import seed_prototype
    client, factory = pilot; login(client)
    wf, years = files(years=('2026',)); body = request_body(wf, years)
    commit_preview(client, {**body, 'workforce': None})
    with factory() as db:
        seed_prototype(db)
        assert not db.get(Employee, '000004').active
    commit_preview(client, {**body, 'years': []})
    with factory() as db:
        seed_prototype(db)
        assert db.get(Employee, '000004').active
        assert db.scalar(select(EmployeeAssessment).where(EmployeeAssessment.employee_id == '000004')).source['overall']['value'] == 3


def test_historical_pdp_upload_links_existing_current_without_replacing_it(pilot):
    client, factory = pilot; login(client)
    wf, years = files(years=('2026',))
    first = commit_preview(client, request_body(wf, years))
    current_id = first['current_cycle_id']
    with factory() as db:
        assessment = db.scalar(select(EmployeeAssessment).where(EmployeeAssessment.cycle_id == current_id, EmployeeAssessment.employee_id == '000004'))
        assessment.moderated = True; assessment.calibrated_rating = 5; assessment.rationale = 'Keep current decision'
        db.commit()
    _, historical = files(years=('2025',))
    historical_body = {**request_body(wf, historical), 'workforce': None, 'comparison_year': '2025', 'preserve_comparison': True}
    result = commit_preview(client, historical_body)
    assert result['current_cycle_id'] == current_id
    assert result['years'][0]['role'] == 'comparison'
    with factory() as db:
        state = db.get(AppDataState, 1)
        current = db.get(ReviewCycle, current_id)
        assert state.active_cycle_id == current_id
        assert db.get(ReviewCycle, current.previous_cycle_id).name == '2025'
        assessment = db.scalar(select(EmployeeAssessment).where(EmployeeAssessment.cycle_id == current_id, EmployeeAssessment.employee_id == '000004'))
        assert assessment.calibrated_rating == 5 and assessment.rationale == 'Keep current decision'
        previous_id = current.previous_cycle_id
    # Refresh current PDP without having to re-upload history or losing its link.
    rows = pdp_rows(); rows[-1]['Overall Rating'] = '4'; years[0]['data'] = csv_bytes(rows)
    commit_preview(client, {**request_body(wf, years), 'workforce': None, 'preserve_comparison': True})
    with factory() as db:
        assert db.get(ReviewCycle, current_id).previous_cycle_id == previous_id
        assert db.get(AppDataState, 1).active_cycle_id == current_id


def test_historical_upload_requires_existing_current_and_an_earlier_year(pilot):
    client, factory = pilot; login(client)
    wf, historical = files(years=('2025',))
    body = {**request_body(wf, historical), 'workforce': None, 'comparison_year': '2025'}
    response = client.post('/api/import-runs/preview', json=body)
    assert response.status_code == 422 and 'Load current data first' in response.text
    wf, current = files(years=('2026',))
    first = commit_preview(client, request_body(wf, current))
    response = client.post('/api/import-runs/preview', json={**body, 'comparison_year': '2026'})
    assert response.status_code == 422
    with factory() as db:
        cycle = db.get(ReviewCycle, first['current_cycle_id']); cycle.locked = True; db.commit()
    response = client.post('/api/import-runs/preview', json=body)
    assert response.status_code == 409


@pytest.mark.parametrize('xlsx', [False, True])
def test_percentage_weights_and_decimal_ratings_survive_import_and_api(pilot, xlsx):
    client, factory = pilot; login(client)
    wf, _ = files(years=('2026',), xlsx=xlsx)
    rows = pdp_rows()
    # One weight style per file (weights.py): a percentage file, with a decimal percentage kept exactly.
    for r in rows[1:]:
        if r['Weight']:
            r['Weight'] = '25'
    rows[0]['Weight'] = '12.75'
    rows[0]['Official Rating — year-end'] = '3.25'
    rows[0]['Self Rating — year-end'] = '4.125'
    rows[-1]['Overall Rating'] = '3.5'
    rows[-1]['Official Rating — year-end'] = '3.75'
    rows[-1]['Self Rating — year-end'] = '4.25'
    data = workbook(rows, 'PDP') if xlsx else csv_bytes(rows)
    reviews = [{'year':'2026', 'name':'PDP.xlsx' if xlsx else 'PDP.csv', 'data':data, 'weight_unit':'percent', 'round_overall':False}]
    result = commit_preview(client, request_body(wf, reviews))
    response = client.get('/api/employees/000004', params={'cycle_id':result['current_cycle_id']})
    assert response.status_code == 200, response.text
    employee = response.json()
    assert employee['rating_overall_current'] == 3.5
    assert employee['rating_overall_calibrated'] == 3.5
    assert employee['official_rating_overall'] == 3.625
    assert employee['self_rating_overall'] == pytest.approx((12.75 * 4.125 + 75 * 4) / 87.75)
    goal = employee['goals'][0]
    assert goal['weight'] == 12.75
    assert goal['rating'] == 3.25 and goal['self_rating'] == 4.125
    with factory() as db:
        assessment = db.scalar(select(EmployeeAssessment).where(EmployeeAssessment.employee_id=='000004', EmployeeAssessment.cycle_id==result['current_cycle_id']))
        assert assessment.calibrated_rating == 3.5
        assert assessment.source['original_overall'] == '3.5'
    # A decimal current rating must also survive list serialization and reversion.
    assert client.get('/api/employees').status_code == 200
    assert client.post('/api/employees/000004/revert', params={'cycle_id':result['current_cycle_id']}).status_code == 200


def test_reset_clears_loaded_data_keeps_accounts_and_allows_fresh_uploads(pilot):
    from sqlalchemy import func, text
    from app.models import CalibrationSession, TeamGrant, AppUser, CalibrationEvent, ImportBatch, ImportRun
    from app.prototype import seed_prototype
    client, factory = pilot; login(client)
    wf, years = files()
    commit_preview(client, request_body(wf, years))
    token = client.get('/api/admin/data/reset/preview').json()['token']
    # Explicit confirmation and an unchanged preview are required.
    assert client.post('/api/admin/data/reset', json={'confirmation':'wrong','token':token}).status_code == 422
    assert client.post('/api/admin/data/reset', json={'confirmation':'RESET','token':'0'*64}).status_code == 409
    with factory() as db:
        accounts = db.scalar(select(func.count()).select_from(AppUser))
        db.connection().exec_driver_sql('PRAGMA foreign_keys=ON')
    response = client.post('/api/admin/data/reset', json={'confirmation':'RESET','token':token})
    assert response.status_code == 200, response.text
    assert client.get('/api/employees').json() == []
    assert client.get('/api/imports').json() == []
    assert client.get('/api/review-cycles').json()['cycles'] == []
    with factory() as db:
        for model in (Employee, EmployeeAssessment, CalibrationSession, TeamGrant, CalibrationEvent, ImportBatch, ImportRun):
            assert db.scalar(select(func.count()).select_from(model)) == 0
        assert db.scalar(select(func.count()).select_from(AppUser)) == accounts
        assert not db.execute(text('PRAGMA foreign_key_check')).all()
        seed_prototype(db)  # Restart must remain empty rather than re-seeding sample employees.
        assert db.scalar(select(func.count()).select_from(Employee)) == 0
    fresh = commit_preview(client, request_body(wf, years))
    assert fresh['status'] == 'committed'
    with factory() as db:
        seed_prototype(db)  # Restart after re-import must accept the new population.
        assert db.scalar(select(func.count()).select_from(Employee)) == 4


def test_reset_requires_administrator(pilot):
    client, _ = pilot
    login(client, 'demo-finance-manager')
    assert client.get('/api/admin/data/reset/preview').status_code == 403
    assert client.post('/api/admin/data/reset', json={'confirmation':'RESET','token':'0'*64}).status_code == 403


def test_upload_cannot_clear_calibration_and_clear_button_preserves_extracts(pilot):
    from app.models import CalibrationEvent, CalibrationSession, TeamGrant
    client, factory = pilot; login(client)
    wf, years = files()
    first = commit_preview(client, request_body(wf, years))
    with factory() as db:
        for assessment in db.scalars(select(EmployeeAssessment)):
            assessment.moderated=True; assessment.calibrated_rating=5; assessment.rationale='Keep me'
        db.commit()
    body = {**request_body(wf, years), 'workforce':None, 'preserve_comparison':True}
    assert client.post('/api/import-runs/preview', json={**body, 'calibration_policy':'refresh'}).status_code == 422
    # Even an already staged refresh from a previous build cannot clear decisions.
    staged = preview(client, body)
    with factory() as db:
        run = db.get(ImportRun, staged['id']); run.summary = {**run.summary, 'calibration_policy':'refresh'}; db.commit()
    assert client.post(f"/api/import-runs/{staged['id']}/commit", json={'acknowledge_warnings':True}).status_code == 409
    token = client.get('/api/admin/data/clear-calibrations/preview').json()['token']
    with factory() as db:
        sources = [(a.id, a.source) for a in db.scalars(select(EmployeeAssessment).order_by(EmployeeAssessment.id))]
        cycle_ids = set(db.scalars(select(ReviewCycle.id)))
        employee_ids = set(db.scalars(select(Employee.employee_id)))
    assert client.post('/api/admin/data/clear-calibrations', json={'confirmation':'wrong', 'token':token}).status_code == 422
    response = client.post('/api/admin/data/clear-calibrations', json={'confirmation':'CLEAR', 'token':token})
    assert response.status_code == 200, response.text
    with factory() as db:
        for a in db.scalars(select(EmployeeAssessment)):
            assert a.calibrated_rating == a.source['overall']['value']
            assert not a.rationale and not a.moderated
        assert sources == [(a.id,a.source) for a in db.scalars(select(EmployeeAssessment).order_by(EmployeeAssessment.id))]
        assert cycle_ids == set(db.scalars(select(ReviewCycle.id)))
        assert employee_ids == set(db.scalars(select(Employee.employee_id)))
    # The preview used above is now stale.
    assert client.post('/api/admin/data/clear-calibrations', json={'confirmation':'CLEAR','token':token}).status_code == 409
    login(client, 'demo-finance-manager')
    assert client.post('/api/admin/data/clear-calibrations', json={'confirmation':'CLEAR','token':token}).status_code == 403


def test_reset_preview_counts_deletions_and_unique_calibration_records(pilot):
    from sqlalchemy import func
    from app.models import CalibrationSession, ReviewCycle
    client, factory = pilot; login(client)
    wf, years = files()
    first = commit_preview(client, request_body(wf, years))
    with factory() as db:
        a = db.scalar(select(EmployeeAssessment).where(EmployeeAssessment.employee_id=='000004', EmployeeAssessment.cycle_id==first['current_cycle_id']))
        a.calibrated_rating=5; a.moderated=True; a.rationale='Count once with both changes'
        employee = db.get(Employee, '000004'); employee.rating_overall_calibrated=5; employee.rationale=a.rationale
        db.commit()
        employees = db.scalar(select(func.count()).select_from(Employee))
        assessments = db.scalar(select(func.count()).select_from(EmployeeAssessment))
    reset = client.get('/api/admin/data/reset/preview')
    assert reset.status_code == 200, reset.text
    impact = reset.json()
    assert impact['deletes']['Employee records (including inactive)'] == employees
    assert impact['deletes']['PDP assessments (all review years)'] == assessments
    assert impact['records_to_delete'] == sum(impact['deletes'].values())
    clear = client.get('/api/admin/data/clear-calibrations/preview').json()
    # One record with both a rating change and a rationale (assessment plus legacy row) counts once.
    counted = {k: clear['counts'][k] for k in ('records_restored', 'ratings_restored', 'rationales_cleared')}
    assert counted == {'records_restored': 1, 'ratings_restored': 1, 'rationales_cleared': 1}
    # Previews are read-only.
    with factory() as db:
        assert db.scalar(select(func.count()).select_from(Employee)) == employees
    result = client.post('/api/admin/data/clear-calibrations', json={'confirmation':'CLEAR','token':clear['token']})
    assert result.status_code == 200 and result.json()['counts']['records_restored'] == 1
    assert client.get('/api/admin/data/clear-calibrations/preview').json()['counts']['records_restored'] == 0
    login(client, 'demo-finance-manager')
    assert client.get('/api/admin/data/clear-calibrations/preview').status_code == 403


def test_retained_rows_are_the_extract_not_generated_evidence(pilot):
    client, factory = pilot; login(client)
    wf, years = files(years=('2026',))
    workforce = workforce_rows()
    workforce[-1]['Email'] = 'fictional@example.invalid'
    wf['data'] = csv_bytes(workforce)
    rows = pdp_rows()
    rows.insert(1, dict(rows[0]))  # Retain even repeated input rows for inspection.
    years[0]['data'] = csv_bytes(rows)
    result = commit_preview(client, request_body(wf, years))
    cycle = result['current_cycle_id']
    table = client.get(f'/api/imports/data/{cycle}/pdp').json()
    assert table['total'] == len(rows)
    assert table['columns'] == list(rows[0])
    assert not {'Position ID', 'Position title', 'Email', 'Review Checks'} & set(table['columns'])
    for expected, actual in zip(rows, table['rows']):
        assert {column: actual[table['columns'].index(column)] for column in expected} == expected
    with factory() as db:
        assessment = db.scalar(select(EmployeeAssessment).where(EmployeeAssessment.employee_id=='000004', EmployeeAssessment.cycle_id==cycle))
        assert 'goals' not in assessment.source and 'overall_review' not in assessment.source
        assert len(assessment.source['rows']) == len(rows)
    detail = client.get('/api/employees/000004', params={'cycle_id':cycle}).json()
    assert detail['rating_overall_current'] == 3
    assert detail['official_rating_overall'] == 3.625
    assert detail['self_rating_overall'] == 4
    assert detail['calculated_self_rating'] == 4
    mids = [g for g in detail['goals'] if g['section']=='Mid-Year Assessment']
    assert len(mids) == 1
    assert mids[0]['self_comment'] == 'Shared section evidence'


def test_weighted_self_requires_all_positive_weight_ratings():
    from app.pdp_source import weighted_self
    source = {'goals': [
        {'weight': 12.5, 'self_rating': {'value': 5}},
        {'weight': 37.5, 'self_rating': {'value': 3}},
        {'weight': 50, 'self_rating': {'value': 4}},
        {'weight': None, 'self_rating': {'value': None}},
        {'section': 'My Development Goals', 'weight': 100, 'self_rating': {'value': 1}},
    ]}
    assert weighted_self(source) == 3.75
    source['goals'][0]['self_rating']['value'] = None
    assert weighted_self(source) is None


def test_pdp_audit_retains_uploaded_column_order_and_optional_checks(pilot):
    client, _ = pilot; login(client)
    wf, years = files(years=('2026',))
    rows = [{**row, 'Review Checks': 'Source check'} for row in pdp_rows()]
    rows = [dict(reversed(list(row.items()))) for row in rows]
    years[0]['data'] = csv_bytes(rows)
    result = commit_preview(client, request_body(wf, years))
    table = client.get(f"/api/imports/data/{result['current_cycle_id']}/pdp").json()
    assert table['columns'] == list(rows[0])
    assert table['rows'] == [list(row.values()) for row in rows]


def test_api_calibration_and_rationale_survive_reload_and_replacement_upload(pilot):
    client, factory = pilot; login(client)
    wf, years = files(years=('2026',))
    result = commit_preview(client, request_body(wf, years))
    cycle = result['current_cycle_id']
    params = {'cycle_id': cycle}
    # Match the UI: rating and rationale are saved in separate requests.
    response = client.patch('/api/employees/000004/calibration', params=params, json={'calibrated_rating': 2})
    assert response.status_code == 200, response.text
    response = client.patch('/api/employees/000004/calibration', params=params, json={'rationale': 'Retain this rating with its evidence.'})
    assert response.status_code == 200, response.text
    factory.kw['bind'].dispose()  # Close pooled connections; read the saved SQLite file afresh.
    def verify():
        detail = client.get('/api/employees/000004', params=params).json()
        assert detail['rating_overall_calibrated'] == 2
        assert detail['rationale'] == 'Retain this rating with its evidence.'
        summary = next(p for p in client.get('/api/employees', params={**params, 'summary':True}).json() if p['employee_id']=='000004')
        assert summary['rating_overall_calibrated'] == 2
        with factory() as db:
            assessment = db.scalar(select(EmployeeAssessment).where(EmployeeAssessment.employee_id=='000004', EmployeeAssessment.cycle_id==cycle))
            assert assessment.calibrated_rating == 2 and assessment.moderated
            assert assessment.rationale == 'Retain this rating with its evidence.'
    verify()
    rows = pdp_rows(); rows[-1]['Overall Rating'] = '5'
    years[0]['data'] = csv_bytes(rows)
    commit_preview(client, {**request_body(wf, years), 'workforce': None, 'preserve_comparison': True})
    factory.kw['bind'].dispose()
    verify()



def test_historical_leader_and_self_scores_are_available_for_curve_comparisons(pilot):
    client,_ = pilot; login(client)
    wf,years = files()
    prior = pdp_rows('2025'); prior[0]['Self Rating — year-end'] = '4.25'
    years[0]['data'] = csv_bytes(prior)
    result = commit_preview(client,request_body(wf,years))
    params={'cycle_id':result['current_cycle_id']}
    detail=client.get('/api/employees/000004',params=params).json()
    summary=next(e for e in client.get('/api/employees',params={**params,'summary':True}).json() if e['employee_id']=='000004')
    for person in [detail,summary]:
        assert person['calculated_rating'] == 3.625
        assert person['calculated_self_rating'] == 4
        assert person['leader_rating_last_year'] == 3.55
        assert person['self_rating_last_year'] == 4.25
        assert person['rating_overall_last_year'] == 4
    # Historical scores come from that employee's comparison assessment, not overall or this year.
    settings=client.get('/api/imports/data').json()
    prior_cycle=settings['comparison_cycle_id']
    no_history=client.get('/api/employees/000004',params={'cycle_id':prior_cycle}).json()
    assert no_history['leader_rating_last_year'] is None
    assert no_history['self_rating_last_year'] is None


@pytest.mark.parametrize('status', ['Unrated', 'Too New To Rate'])
def test_unadjusted_status_text_is_stored_as_null_and_employee_list_still_loads(pilot, status):
    client, _ = pilot; login(client)
    wf, _ = files(years=('2026',))
    rows = pdp_rows()
    next(r for r in rows if r['Section'] == 'Overall Rating')['Unadjusted Overall Rating'] = status
    reviews = [{'year':'2026', 'name':'PDP.csv', 'data':csv_bytes(rows), 'weight_unit':'fraction', 'round_overall':False}]
    result = commit_preview(client, request_body(wf, reviews))
    listing = client.get('/api/employees')
    assert listing.status_code == 200, listing.text
    assert all(e['unadjusted_rating'] is None for e in listing.json())
    detail = client.get('/api/employees/000004', params={'cycle_id':result['current_cycle_id']})
    assert detail.status_code == 200, detail.text
    assert detail.json()['unadjusted_rating'] is None


def test_revised_plan_stores_numeric_unadjusted_or_null_with_status():
    wf, rs = files(years=('2026',))
    w, wm = read_table(wf['data'], wf['name'], kind='workforce')
    expected = {'3.5': (3.5, None), 'Unrated': (None, 'Unrated'), 'Too New To Rate': (None, 'Too New To Rate'), '': (None, None)}
    for text, (value, status) in expected.items():
        r, m = read_table(rs[0]['data'], rs[0]['name'], kind='pdp')
        next(row for row in r if row['Section'] == 'Overall Rating')['Unadjusted Overall Rating'] = text
        plan, _ = build_revised_plan(w, wm, r, m, cycle='2026', weight_unit='fraction')
        stored = plan.assessments['000004']
        assert stored['unadjusted'] == value and stored['unadjusted_status'] == status


def test_already_stored_status_text_in_assessment_source_does_not_break_employee_list(pilot):
    client, factory = pilot; login(client)
    wf, reviews = files(years=('2026',))
    result = commit_preview(client, request_body(wf, reviews))
    with factory() as db:
        assessment = db.scalar(select(EmployeeAssessment).where(EmployeeAssessment.employee_id=='000004', EmployeeAssessment.cycle_id==result['current_cycle_id']))
        # Shape written by earlier imports: raw status text stored as the rating values.
        assessment.source = {**assessment.source, 'unadjusted': 'Unrated', 'calculated': 'Too New To Rate'}
        db.commit()
    listing = client.get('/api/employees')
    assert listing.status_code == 200, listing.text
    assert all(e['unadjusted_rating'] is None for e in listing.json())
    detail = client.get('/api/employees/000004', params={'cycle_id':result['current_cycle_id']})
    assert detail.status_code == 200, detail.text
    assert detail.json()['unadjusted_rating'] is None and detail.json()['calculated_rating'] is None


def test_numeric_rating_helper_coerces_numbers_and_drops_everything_else():
    from app.imports import numeric_rating
    assert numeric_rating(3) == 3.0 and isinstance(numeric_rating(3), float)
    assert numeric_rating(3.25) == 3.25
    assert numeric_rating('3.5') == 3.5
    assert numeric_rating(' 4 ') == 4.0
    for bad in [None, '', '  ', 'Unrated', 'Too New To Rate', 'abc', 'nan', 'inf', float('nan'), float('inf'), True, False, [], {}, 10**400]:
        assert numeric_rating(bad) is None
