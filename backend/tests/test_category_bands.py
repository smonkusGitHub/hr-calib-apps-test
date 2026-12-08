import copy
from app.category_bands import DEFAULTS, band_label
from test_prototype import pilot, login


def test_band_boundaries_and_missing_values():
    assert band_label(None, DEFAULTS['age']) == 'Not supplied'
    assert band_label(24, DEFAULTS['age']) == 'Under 25'
    assert band_label(25, DEFAULTS['age']) == '25–34'
    assert band_label(65, DEFAULTS['age']) == '65 and over'
    assert band_label(1.9, DEFAULTS['tenure']) == 'Under 2 years'
    assert band_label(2, DEFAULTS['tenure']) == '2 to 5 years'


def test_settings_require_administrator_and_reject_overlap_and_stale_revision(pilot):
    client,_ = pilot
    assert client.get('/api/settings/category-bands').status_code == 401
    login(client)
    defaults = client.get('/api/settings/category-bands').json()
    assert defaults['revision'] == 0
    invalid = copy.deepcopy(defaults); invalid['age'][1]['upper'] = 20
    assert client.put('/api/settings/category-bands',json=invalid).status_code == 422
    invalid = copy.deepcopy(defaults); invalid['age'][0]['label'] = ' '
    assert client.put('/api/settings/category-bands',json=invalid).status_code == 422
    login(client,'demo-hr-partner')
    assert client.get('/api/settings/category-bands').status_code == 200
    assert client.put('/api/settings/category-bands',json=defaults).status_code == 403
    login(client)
    response = client.put('/api/settings/category-bands',json=defaults)
    assert response.status_code == 200 and response.json()['revision'] == 1
    assert client.put('/api/settings/category-bands',json=defaults).status_code == 409


def test_shared_bands_apply_to_summary_and_details_without_changing_source_or_ratings(pilot):
    client,_ = pilot; login(client)
    before = client.get('/api/employees').json()
    settings = client.get('/api/settings/category-bands').json()
    settings['age'] = [{'label':'Under 40','upper':40},{'label':'40 and over','upper':None}]
    settings['tenure'] = [{'label':'Under 3','upper':3},{'label':'3 and over','upper':None}]
    assert client.put('/api/settings/category-bands',json=settings).status_code == 200
    summaries = client.get('/api/employees',params={'summary':True}).json()
    assert summaries
    for old,new in zip(before,summaries):
        assert new['age_band'] == band_label(old.get('age'),settings['age'])
        assert new['tenure_band'] == band_label(old.get('tenure_years'),settings['tenure'])
        assert new['age'] == old['age']
        assert new['rating_overall_calibrated'] == old['rating_overall_calibrated']
    detail = client.get('/api/employees/'+summaries[0]['employee_id']).json()
    assert detail['age_band'] == summaries[0]['age_band']
    assert client.get('/api/settings/category-bands').json()['age'] == settings['age']
