from app.movement import classify_movement, summarize_movement


def test_natural_regression_stays_at_three_or_above():
    assert classify_movement(5, 4) == "naturalRegression"
    assert classify_movement(5, 3) == "naturalRegression"
    assert classify_movement(4, 3) == "naturalRegression"


def test_decline_when_dropping_below_performing():
    assert classify_movement(5, 2) == "fallingStar"
    assert classify_movement(3, 1) == "declined"


def test_lifted_to_performing():
    assert classify_movement(1, 3) == "liftedToPerforming"
    assert classify_movement(2, 3) == "liftedToPerforming"
    assert classify_movement(2, 4) == "breakthrough"
    assert classify_movement(3, 3) == "performing"


def test_sustained_underperformer():
    assert classify_movement(1, 1) == "sustainedUnderperformer"
    assert classify_movement(2, 1) == "sustainedUnderperformer"
    assert classify_movement(1, 2) == "sustainedUnderperformer"


def test_held_and_emerging():
    assert classify_movement(4, 4) == "sustainedHigh"
    assert classify_movement(3, 3) == "performing"
    assert classify_movement(2, 4) == "breakthrough"
    assert classify_movement(3, None) is None


def test_verdict_band():
    pairs = [{"ly": 3, "cy": 4}] * 5 + [{"ly": 4, "cy": 2}] * 5 + [{"ly": 3, "cy": 3}] * 10
    summary = summarize_movement(pairs)
    assert summary["verdict"] == "Flat"
    improved = [{"ly": 2, "cy": 4}] * 12 + [{"ly": 3, "cy": 3}] * 8
    assert summarize_movement(improved)["verdict"] == "Improved"


def test_falling_star_is_exclusive_and_counts_towards_downward_movement():
    for ly in [4,5]:
        for cy in [1,2]:
            assert classify_movement(ly,cy) == 'fallingStar'
    assert classify_movement(4,3) == 'naturalRegression'
    assert classify_movement(3,2) == 'declined'
    assert classify_movement(None,2) == "declined"
    summary=summarize_movement([{'ly':ly,'cy':cy} for ly in range(1,6) for cy in range(1,6)])
    assert summary['counts']['fallingStar'] == 4
    assert sum(summary['counts'].values()) == 25
    assert summarize_movement([{'ly':5,'cy':2}])['verdict'] == 'Declined'


def test_no_history_is_grouped_by_current_rating_and_no_rating_is_counted_separately():
    assert [classify_movement(None,cy) for cy in range(1,6)] == ['declined','declined','performing','emerging','emerging']
    assert classify_movement(None,None) is None
    result=summarize_movement([{'ly':5,'cy':2},{'ly':None,'cy':4},{'ly':3,'cy':None},{'ly':None,'cy':None},{'ly':4,'cy':5,'excluded':True}])
    assert result['noRating'] == 3
    assert result['rated'] == 2
    assert result['compared'] == 1
    assert result['counts']['emerging'] == 1
    assert result['pct']['emerging'] == result['pct']['fallingStar'] == 50
    assert result['verdict'] == 'Declined'
    assert summarize_movement([{'ly':None,'cy':5}])['verdict'] == 'No data'


def test_emerging_breakthrough_and_sustained_high_are_distinct():
    assert classify_movement(3,4) == classify_movement(3,5) == 'emerging'
    for ly in [1,2]:
        assert classify_movement(ly,3) == 'liftedToPerforming'
        for cy in [4,5]: assert classify_movement(ly,cy) == 'breakthrough'
    assert classify_movement(4,5) == 'sustainedHigh'
    assert classify_movement(5,4) == 'naturalRegression'
    result=summarize_movement([{'ly':ly,'cy':cy} for ly in range(1,6) for cy in range(1,6)])
    assert result['counts']['emerging'] == 2
    assert result['counts']['breakthrough'] == 4
    assert result['counts']['sustainedHigh'] == 3
    assert sum(result['counts'].values()) == 25
    assert summarize_movement([{'ly':4,'cy':5}])['verdict'] == 'Improved'
