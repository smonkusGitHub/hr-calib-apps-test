"""Shared rating-category rule (half-up at .5, clamped to 1-5) and descriptions. Fictional data only."""
from decimal import Decimal

import pytest

from app.movement import summarize_movement
from app.rating_rules import rating_category, rating_description


@pytest.mark.parametrize("score, category", [
    (1.49, 1), (1.5, 2), (2.4, 2), (2.5, 3), (3.4, 3), (3.5, 4), (4.4, 4), (4.5, 5),  # agreed bands
    (3.73, 4), (3.49, 3), (2.45, 2), (2.1, 2), (3.8, 4),   # exact value, never pre-rounded to one decimal
    (3.4999999, 3), (Decimal("3.4999999"), 3), ("3.5", 4), (Decimal("3.50"), 4),
    (0, 1), (0.5, 1), (1, 1), (2.0, 2), (5, 5), (4.99, 5),  # clamped to the 1-5 scale
])
def test_half_up_rule(score, category):
    assert rating_category(score) == category


def test_whole_numbers_are_unchanged_and_missing_values_stay_missing():
    for whole in range(1, 6):
        assert rating_category(whole) == whole
    for missing in (None, "", "Unrated", float("nan"), True):
        assert rating_category(missing) is None


def test_binary_float_noise_never_moves_a_score_across_the_boundary():
    assert 4.1 - 0.6 == 3.4999999999999996             # binary-float noise just below .5
    assert rating_category(4.1 - 0.6) == 4
    assert rating_category(1.1 * 3 + 0.2) == 4         # 3.5000000000000004


@pytest.mark.parametrize("score, text", [
    (3.8, "3.8 – Advancing"), (3.73, "3.73 – Advancing"), (3.49, "3.49 – Performing"), (2.1, "2.1 – Varying"),
    (4.5, "4.5 – Role modelling"), (4, "4 – Advancing"), (Decimal("3.50"), "3.5 – Advancing"), (1, "1 – Underperforming"),
])
def test_descriptions_show_the_recorded_score_with_its_category(score, text):
    assert rating_description(score) == text
    assert "source score" not in text.lower()


def test_movement_uses_prior_year_categories_not_raw_decimals():
    # Prior 3.5 is Advancing (4): staying at 4 is sustained high, not an emerging lift; 3.49 is Performing (3).
    summary = summarize_movement([{"ly": rating_category(3.5), "cy": 4}, {"ly": rating_category(3.49), "cy": 4}])
    assert summary["counts"]["sustainedHigh"] == 1
    assert summary["counts"]["emerging"] == 1
