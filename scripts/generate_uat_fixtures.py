"""Generate explicitly fictional, deterministic UAT extracts and an independent oracle.

Creates files only; never connects to an application or database. Existing output is refused.
"""
import argparse
import csv
from io import StringIO
import json
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))
from app.revised_imports import WF_COLUMNS, PDP_COLUMNS, read_table, build_revised_plan
from app.pdp_source import expanded_source, weighted_self


def expected_movement(prior, current, excluded=False):
    # Explicit business oracle, not a call to the production movement classifier.
    if excluded or current is None:
        return "No Rating"
    if prior is None:
        return "Underperforming" if current < 3 else "Consistently performing" if current == 3 else "Emerging performer"
    if current <= 2:
        return "Falling Star" if prior >= 4 else "Sustained underperformer" if prior <= 2 else "Underperforming"
    if current == 3:
        return "Lifted to performing" if prior <= 2 else "Consistently performing" if prior == 3 else "Natural regression"
    if prior <= 2:
        return "Breakthrough performer"
    if prior == 3:
        return "Emerging performer"
    return "Sustained high performer" if current >= prior else "Natural regression"


def table_bytes(columns, rows):
    stream = StringIO(newline="")
    writer = csv.DictWriter(stream, fieldnames=columns)
    writer.writeheader()
    writer.writerows(rows)
    return stream.getvalue().encode("utf-8-sig")


def generate(output, include_demographics=False):
    if output.exists():
        raise ValueError("Choose a new output directory; existing files will not be overwritten")
    subjects = [(f"QA-{prior}{current}", prior, current, False) for prior in range(1, 6) for current in range(1, 6)]
    subjects += [(f"QA-N{current}", None, current, False) for current in range(1, 6)]
    subjects += [("QA-MISSING", 3, None, False), ("QA-NEW", None, None, True)]
    workforce = []
    for index, eid in enumerate(["QA-CEO", "QA-FIN", "QA-PNC", "QA-HR"] + [s[0] for s in subjects]):
        manager = "" if index == 0 else "QA-CEO" if index < 4 else "QA-FIN" if index % 2 == 0 else "QA-PNC"
        row = dict.fromkeys(WF_COLUMNS, "")
        row.update({"User/Employee ID": eid, "First Name": "Fictional", "Last Name": eid,
            "Title": "UAT manager" if index < 4 else "UAT analyst", "Position ID": "POS-" + eid,
            "Manager Position ID": "POS-" + manager if manager else "", "Manager Name": "Fictional " + manager if manager else "",
            "Department": "Finance" if manager == "QA-FIN" else "People and Culture",
            "Function": "Corporate", "Team": "Leadership" if index < 4 else "Oracle",
            "Location": "Fictional Melbourne", "Employment Status": "Working", "Employment Category": "Full Time",
            "Position Level": "B" if index < 4 else "D", "Email": eid.lower() + "@example.invalid",
            "Start Date": "2026-08-01" if eid == "QA-NEW" else "2020-01-01", "FTE": "1", "Reportable FTE": "1"})
        if include_demographics:
            row.update(Age=str([24, 25, 34, 35, 44, 45, 54, 55, 64, 65][index % 10]), Gender="Female" if index % 2 else "Male")
        workforce.append(row)
    years = {}
    for year in (2026, 2025):
        rows = []
        for eid, prior, current, excluded in subjects:
            value = current if year == 2026 else prior
            if year == 2025 and prior is None:
                continue
            for section, weight, own, leader in ([('Performance', '75', '4', '3'), ('Values', '25', '5', '4'), ('Development', '100', '1', '1')] if value is not None else []):
                row = dict.fromkeys(PDP_COLUMNS, "")
                row.update({'Goal Key': f'{year}-{eid}-{section}', 'Employee User ID': eid, 'Preferred Name': 'Fictional', 'Last Name': eid,
                    'Section': section, 'Goal Name': f'{section} fictional objective', 'Metric / Description': 'Measurable fictional outcome',
                    'Weight': weight, 'Self Rating — year-end': own, 'Official Rating — year-end': leader,
                    'Year-end — employee comment': f'{year} {section} employee evidence for {eid}',
                    'Year-end — other reviewer comments': f'{year} {section} leader evidence for {eid}',
                    'Mid-year — employee section comment': f'{year} {section} mid-year evidence for {eid}'})
                rows.append(row)
            row = dict.fromkeys(PDP_COLUMNS, "")
            row.update({'Goal Key': f'{year}-{eid}-overall', 'Employee User ID': eid, 'Preferred Name': 'Fictional', 'Last Name': eid,
                'Section': 'Overall Rating', 'Overall Rating': str(value) if value is not None else '',
                'Calculated Overall Rating': '3.25' if value is not None else '',
                'Year-end — employee comment': f'{year} overall employee evidence for {eid}',
                'Year-end — other reviewer comments': f'{year} overall leader evidence for {eid}'})
            rows.append(row)
        years[year] = rows
    files = {'workforce.csv': table_bytes(WF_COLUMNS, workforce), **{f'pdp-{year}.csv': table_bytes(PDP_COLUMNS, rows) for year, rows in years.items()}}
    nine_rows = [dict(row) for row in years[2026]]
    sample = next(row for row in nine_rows if row['Employee User ID'] == 'QA-55' and row['Section'] == 'Performance')
    for index in range(5):
        nine_rows.append({**sample, 'Goal Key': f'2026-QA-55-extra-{index}', 'Goal Name': f'Zero-weight audit example {index}', 'Weight': '0'})
    files['pdp-2026-nine-rows.csv'] = table_bytes(PDP_COLUMNS, nine_rows)
    wf, meta = read_table(files['workforce.csv'], 'workforce.csv', kind='workforce')
    for year in years:
        pdp, pdp_meta = read_table(files[f'pdp-{year}.csv'], f'pdp-{year}.csv', kind='pdp')
        plan, _ = build_revised_plan(wf, meta, pdp, pdp_meta, cycle=str(year), weight_unit='percent')
        errors = [issue for issue in plan.issues if issue['severity'] == 'error']
        if errors:
            raise ValueError(f'Generated {year} fixture did not validate: {errors}')
        assert weighted_self(expanded_source(plan.assessments['QA-55'])) == 4.25
    output.mkdir(parents=True)
    for name, data in files.items():
        (output / name).write_bytes(data)
    manifest = {'fictional_only': True, 'workforce_employees': len(workforce), 'oracle_team': 'Oracle',
        'oracle_subjects': len(subjects), 'current_rated_subjects': 30, 'current_no_rating_subjects': 2,
        'source_rows': {str(year): len(rows) for year, rows in years.items()},
        'nine_row_variant': {'file': 'pdp-2026-nine-rows.csv', 'employee_id': 'QA-55', 'employee_rows': 9, 'total_rows': len(nine_rows)},
        'demographics_included': include_demographics, 'leader_calculated': 3.25, 'self_weighted_excluding_development': 4.25,
        'cases': [{'employee_id': eid, 'ly': prior, 'ty': current, 'excluded': excluded, 'movement': expected_movement(prior, current, excluded)} for eid, prior, current, excluded in subjects]}
    (output / 'expected-results.json').write_text(json.dumps(manifest, indent=2) + '\n', encoding='utf-8')
    print(f'Created fictional fixtures in {output}; {len(workforce)} employees and {len(subjects)} oracle cases. No application data changed.')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--output', type=Path, required=True)
    parser.add_argument('--include-demographics', action='store_true', help='Fictional Age/Gender boundary examples; corporate approval still required')
    args = parser.parse_args()
    try:
        generate(args.output, args.include_demographics)
    except ValueError as error:
        parser.exit(1, str(error) + '\n')
