import importlib.util
import json
from collections import Counter
from pathlib import Path
import pytest

spec = importlib.util.spec_from_file_location("uat_fixtures", Path(__file__).resolve().parents[2] / "scripts/generate_uat_fixtures.py")
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)


@pytest.mark.parametrize("demographics", [False, True])
def test_user_acceptance_fixtures_have_reconciled_business_oracles(tmp_path, demographics):
    output = tmp_path / "fixtures"
    module.generate(output, demographics)
    expected = json.loads((output / "expected-results.json").read_text())
    assert expected["workforce_employees"] == 36
    assert expected["source_rows"] == {"2026": 122, "2025": 104}
    assert expected['nine_row_variant']['employee_rows'] == 9
    rows, _ = module.read_table((output / 'pdp-2026-nine-rows.csv').read_bytes(), 'variant.csv', kind='pdp')
    assert len(rows) == 127 and sum(row['Employee User ID'] == 'QA-55' for row in rows) == 9
    assert expected["self_weighted_excluding_development"] == 4.25
    assert Counter(case["movement"] for case in expected["cases"]) == {
        "Sustained underperformer": 4, "Lifted to performing": 2, "Breakthrough performer": 4,
        "Underperforming": 4, "Consistently performing": 2, "Emerging performer": 4,
        "Falling Star": 4, "Natural regression": 3, "Sustained high performer": 3, "No Rating": 2,
    }
    assert expected["demographics_included"] is demographics
    data = (output / "pdp-2026.csv").read_text(encoding="utf-8-sig")
    assert "QA-55" in data and "2026 overall leader evidence" in data
    assert "Email" not in data.splitlines()[0] and "Position ID" not in data.splitlines()[0]
    before = (output / "expected-results.json").read_bytes()
    with pytest.raises(ValueError, match="existing files"):
        module.generate(output, demographics)
    assert (output / "expected-results.json").read_bytes() == before
