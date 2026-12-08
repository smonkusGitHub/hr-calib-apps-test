"""Versioned Excel/CSV adapter. Parsing is read-only; only allowed fields survive."""
from collections import Counter, defaultdict
import csv
from datetime import date, datetime
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP
from hashlib import sha256
import io
import json
from pathlib import Path
import re
import zipfile

from openpyxl import load_workbook
from defusedxml.common import DefusedXmlException
from openpyxl.utils.exceptions import InvalidFileException
from xml.etree.ElementTree import ParseError

from .imports import ImportPlan, WORKFORCE_FIELDS, WORKFORCE_REQUIRED, PDP_REQUIRED, build_import_plan, numeric_rating

VERSION = 'workforce-pdp-v5'
MAX_FILE = 25 * 1024 * 1024
MAX_ROWS = 100_000
SECTIONS = {'Performance': 'My Performance Goals', 'Development': 'My Development Goals',
            'Values': 'My Values Goal', 'Team': 'My Team Goal', 'Leadership': 'My Leadership Goal'}
PDP_COLUMNS = ['Goal Key', 'Employee User ID', 'Preferred Name', 'Last Name', 'Section', 'Goal Name',
    'Category', 'Metric / Description', 'Weight', 'Self Rating — year-end', 'Official Rating — year-end',
    'Year-end — employee comment', 'Year-end — other reviewer comments', 'Year-end — other reviewer IDs',
    'Mid-year — employee section comment', 'Mid-year — other reviewer section comments', 'Mid-year — other reviewer IDs',
    'Unadjusted Overall Rating', 'Calculated Overall Rating', 'Overall Rating']
WF_COLUMNS = [k for k in WORKFORCE_FIELDS if k not in {'Manager Employee ID', 'Login Email', 'Currency'}] + [
    'Start Date', 'Contract End Date', 'Age', 'FTE', 'Reportable FTE',
    # Optional OLT flag: 1 = OLT, blank = not OLT. Missing from older extracts, which read as blank.
    'OLT']
WF_REQUIRED = {'User/Employee ID', 'First Name', 'Last Name', 'Title', 'Position ID', 'Manager Position ID',
               'Manager Name', 'Department', 'Employment Status', 'Position Level'}
FORBIDDEN = {'date of birth', 'amount', 'gross amount', 'full time gross amount', 'full time fixed salary',
             'hourly pay', 'hourly salary', 'currency'}


def cell_text(value, number_format=''):
    if value is None:
        return ''
    if isinstance(value, (datetime, date)):
        return value.strftime('%Y-%m-%d')
    if isinstance(value, (int, float, Decimal)) and not isinstance(value, bool):
        number = Decimal(str(value))
        if not number.is_finite():
            raise ValueError('Non-finite number in worksheet')
        if re.fullmatch('0+', number_format) and number == number.to_integral():
            return str(int(number)).zfill(len(number_format))
        return format(number.normalize(), 'f')
    return str(value).strip()


def read_table(data, filename, *, kind, sheet=None):
    if not data or len(data) > MAX_FILE:
        raise ValueError('Each extract must contain data and be no larger than 25 MB')
    suffix = Path(filename).suffix.lower()
    chosen = None
    if suffix == '.csv':
        if sheet:
            raise ValueError('CSV files do not have worksheets')
        try:
            reader = csv.reader(io.StringIO(data.decode('utf-8-sig'), newline=''))
            matrix = []
            for n, row in enumerate(reader):
                if n > MAX_ROWS or len(row) > 100:
                    raise ValueError('Extract exceeds row or column limits')
                matrix.append(row)
        except (UnicodeDecodeError, csv.Error):
            raise ValueError('CSV must be well-formed UTF-8') from None
    elif suffix == '.xlsx':
        try:
            with zipfile.ZipFile(io.BytesIO(data)) as archive:
                entries = archive.infolist()
                if len(entries) > 2000 or sum(e.file_size for e in entries) > 200 * 1024 * 1024:
                    raise ValueError('Workbook exceeds decompressed limits')
                if any(e.file_size > 60 * 1024 * 1024 or e.flag_bits & 1 or
                       'vbaproject' in e.filename.lower() or 'externallinks/' in e.filename.lower()
                       for e in entries):
                    raise ValueError('Encrypted, macro or externally linked workbooks are unsupported')
            workbook = load_workbook(io.BytesIO(data), read_only=True, data_only=False, keep_links=False)
            try:
                if len(workbook.sheetnames) > 20:
                    raise ValueError('Workbook has too many worksheets')
                required = WF_REQUIRED if kind == 'workforce' else set(PDP_COLUMNS)
                candidates = []
                for candidate in workbook.worksheets:
                    first = next(candidate.iter_rows(min_row=1, max_row=1, max_col=100, values_only=True), ())
                    headers = {str(v).strip() for v in first if v is not None}
                    if required <= headers and not (kind == 'workforce' and FORBIDDEN & {h.casefold() for h in headers}):
                        candidates.append(candidate.title)
                # Legacy callers can still select a sheet explicitly; the UI uses column detection.
                chosen = sheet or (candidates[0] if len(candidates) == 1 else None)
                if sheet and sheet not in workbook.sheetnames:
                    raise ValueError('Worksheet not found')
                if not chosen:
                    if len(candidates) > 1:
                        raise ValueError('Multiple worksheets contain the required columns. Upload a workbook with one extract worksheet: ' + ', '.join(candidates))
                    raise ValueError('No worksheet contains the required ' + kind + ' columns within this import scope: ' + ', '.join(sorted(required)))
                ws = workbook[chosen]
                if (ws.max_row or 0) > MAX_ROWS + 1 or (ws.max_column or 0) > 100:
                    raise ValueError('Worksheet exceeds row or column limits')
                matrix = []
                for n, row in enumerate(ws.iter_rows()):
                    if n > MAX_ROWS or len(row) > 100:
                        raise ValueError('Worksheet exceeds row or column limits')
                    if any(c.data_type in {'f', 'e'} for c in row):
                        raise ValueError(f'Formula or error cell at worksheet row {n + 1}; upload values only')
                    matrix.append([cell_text(c.value, c.number_format) for c in row])
            finally:
                workbook.close()
        except (zipfile.BadZipFile, KeyError, OSError, TypeError, ParseError, DefusedXmlException, InvalidFileException):
            raise ValueError('XLSX must be a valid, unencrypted workbook') from None
    else:
        raise ValueError('Use .xlsx or .csv; legacy .xls and macro files are unsupported')
    if not matrix:
        raise ValueError('Extract is empty')
    headers = [str(h).strip() for h in matrix[0]]
    while headers and not headers[-1]:
        headers.pop()
    if not headers or any(not h for h in headers) or len(set(headers)) != len(headers):
        raise ValueError('Extract headers must be non-empty and unique')
    required = WF_REQUIRED if kind == 'workforce' else set(PDP_COLUMNS)
    if not required <= set(headers):
        raise ValueError('Missing columns: ' + ', '.join(sorted(required - set(headers))))
    if kind == 'workforce' and FORBIDDEN & {h.casefold() for h in headers}:
        raise ValueError('Date-of-birth and pay-amount columns are outside this import scope; upload an extract without these columns')
    rows = []
    for n, values in enumerate(matrix[1:], 2):
        if not any(cell_text(v) for v in values):
            continue
        if any(cell_text(v) for v in values[len(headers):]) or len(values) < len(headers):
            raise ValueError(f'Wrong number of columns at row {n}')
        if any(len(cell_text(v)) > 65536 for v in values):
            raise ValueError(f'Cell exceeds text limits at row {n}')
        rows.append({h: cell_text(v) for h, v in zip(headers, values)})
    if not rows:
        raise ValueError('Extract has no data rows')
    columns = WF_COLUMNS if kind == 'workforce' else [h for h in headers if h in PDP_COLUMNS or h == 'Review Checks']
    rows = [{k: row.get(k, '') for k in columns} for row in rows]
    numeric = {'Age', 'FTE', 'Reportable FTE'} if kind == 'workforce' else {
        'Weight', 'Self Rating — year-end', 'Official Rating — year-end',
        'Unadjusted Overall Rating', 'Calculated Overall Rating', 'Overall Rating'}
    for row in rows:
        for key in numeric:
            try:
                number = Decimal(row.get(key, ''))
                if number.is_finite():
                    if number and abs(number.adjusted()) > 12:
                        raise ValueError('Numeric value exceeds supported precision')
                    row[key] = format(number.normalize(), 'f')
            except InvalidOperation:
                pass  # Preserve explicit missing states; validation handles invalid numbers.
        if kind == 'workforce':
            for key in ('Start Date', 'Contract End Date'):
                value = row[key].removesuffix(' 00:00:00').removesuffix('T00:00:00')
                for fmt in ('%Y-%m-%d', '%d/%m/%Y'):
                    try:
                        row[key] = datetime.strptime(value, fmt).date().isoformat()
                        break
                    except ValueError:
                        pass
    fingerprint = sha256(json.dumps(rows, sort_keys=True, ensure_ascii=False, separators=(',', ':')).encode()).hexdigest()
    return rows, {'filename': Path(filename.replace('\\', '/')).name, 'sheet': chosen,
                  'sha256': sha256(data).hexdigest(), 'normalized_sha256': fingerprint, 'rows': len(rows), 'columns': columns,
                  # Columns outside the approved mapping are not imported; listed so nothing is dropped silently.
                  'ignored_columns': [h for h in headers if h not in columns]}


def csv_bytes(rows):
    stream = io.StringIO(newline='')
    writer = csv.DictWriter(stream, fieldnames=list(rows[0]))
    writer.writeheader(); writer.writerows(rows)
    return stream.getvalue().encode()


def score(value, *, rounded=False):
    if value in {'', 'Unrated', 'Too New To Rate'}:
        return value
    try:
        number = Decimal(value)
        if not number.is_finite() or not 1 <= number <= 5:
            raise InvalidOperation
        if rounded:
            return str(int(number.quantize(Decimal(1), rounding=ROUND_HALF_UP)))
        return value
    except InvalidOperation:
        raise ValueError('Overall ratings must be finite scores from 1 to 5') from None


def build_revised_plan(workforce_rows, workforce_meta, pdp_rows, pdp_meta, *, cycle, weight_unit=None, round_overall=False):
    if not re.fullmatch(r'\d{4}', cycle):
        raise ValueError('Assign a four-digit review year to every revised PDP extract')
    if weight_unit is None:
        # Agreed automatic rule (see weights.py): all non-zero weights <= 1 means fractions, else percentages.
        from .weights import detect_weight_unit
        weight_unit = detect_weight_unit(r.get('Weight') for r in pdp_rows if r.get('Section') != 'Overall Rating')
        if weight_unit == 'mixed':
            raise ValueError('Goal weights mix fractions (below 1, such as 0.125) and percentages (above 1, such as 25). '
                             'Use one style for the whole PDP extract and correct it in the source system.')
    if weight_unit not in {'percent', 'fraction'}:
        raise ValueError('Goal weight unit must be percent or fraction')
    positions = defaultdict(list)
    for row in workforce_rows:
        if not row['Position ID'] or not row['User/Employee ID']:
            raise ValueError('Employee ID and Position ID must be supplied')
        positions[row['Position ID']].append(row['User/Employee ID'])
    normalized = []
    resolutions = []
    for row in workforce_rows:
        record = {k: row.get(k, '') for k in set(WORKFORCE_FIELDS) | WORKFORCE_REQUIRED | {'Start Date', 'Contract End Date', 'FTE', 'Reportable FTE', 'OLT'}}
        candidates = positions.get(row['Manager Position ID'], [])
        record['Manager Employee ID'] = candidates[0] if candidates else ''
        for key in ('Start Date', 'Contract End Date'):
            if record[key]:
                record[key] = record[key].removesuffix(' 00:00:00').removesuffix('T00:00:00')
        normalized.append(record)
        if len(candidates) > 1 or (row['Manager Position ID'] and not candidates):
            resolutions.append({'employee_id': row['User/Employee ID'], 'manager_position_id': row['Manager Position ID'],
                                'selected_employee_id': candidates[0] if candidates else None,
                                'candidate_employee_ids': candidates, 'rule': 'first_incumbent' if candidates else 'outside_extract'})
    overall = {}
    by_employee = defaultdict(list)
    for row in pdp_rows:
        if not row['Goal Key']:
            raise ValueError('Every revised PDP row requires a Goal Key')
        by_employee[row['Employee User ID']].append(row)
        if row['Section'] == 'Overall Rating':
            if row['Employee User ID'] in overall:
                raise ValueError('Each employee must have exactly one Overall Rating row')
            overall[row['Employee User ID']] = row
        elif row['Section'] not in SECTIONS:
            raise ValueError('Unknown PDP section in revised extract')
    if set(by_employee) != set(overall):
        raise ValueError('Every PDP employee requires an Overall Rating row')
    canonical = []
    for eid, rows in by_employee.items():
        summary = overall[eid]
        if summary['Unadjusted Overall Rating'] not in {'', 'Unrated', 'Too New To Rate'}:
            try:
                original = Decimal(summary['Unadjusted Overall Rating'])
                if not original.is_finite() or not 0 <= original <= 5:
                    raise InvalidOperation
            except InvalidOperation:
                raise ValueError('Unadjusted overall rating must be a finite score from 0 to 5') from None
        category = score(summary['Overall Rating'], rounded=round_overall)
        source_goals = [r for r in rows if r['Section'] != 'Overall Rating'] or [None]
        for row in source_goals:
            target = dict.fromkeys(sorted(PDP_REQUIRED) + ['Goal Key', 'Reviewer IDs'], '')
            target.update({'Employee User ID': eid, 'Overall Goal Rating': category,
                           'Calculated Overall Goal Rating': summary['Calculated Overall Rating']})
            if row:
                weight = row['Weight']
                if weight:
                    try:
                        number = Decimal(weight)
                        if not number.is_finite() or not 0 <= number <= (1 if weight_unit == 'fraction' else 100):
                            raise InvalidOperation
                        weight = format(number * (100 if weight_unit == 'fraction' else 1), 'f')
                    except InvalidOperation:
                        raise ValueError('Goal weights must be numbers from 0 to 1 (fractions) or 0 to 100 (percentages)') from None
                target.update({'Section Name': SECTIONS[row['Section']], 'Goal Name': row['Goal Name'],
                    'Goal Key': row['Goal Key'], 'Reviewer IDs': row['Year-end — other reviewer IDs'],
                    'Goal Metric': row['Metric / Description'], 'Goal Category': row['Category'], 'Goal Weight': weight,
                    'Goal Self Rating': row['Self Rating — year-end'], 'Goal Official Rating': row['Official Rating — year-end'],
                    'Employee Comment': row['Year-end — employee comment'], 'Manager Comment': row['Year-end — other reviewer comments'],
                    'Comment Owner User ID': ''})
            else:
                target.update({'Section Name': 'My Performance Goals', 'Goal Category': ''})
            canonical.append(target)
    canonical_data = csv_bytes(canonical) if canonical else (','.join(sorted(PDP_REQUIRED)) + '\n').encode()
    plan = build_import_plan(csv_bytes(normalized), canonical_data, cycle=cycle,
                             goal_key_column='Goal Key', comment_context_column='Reviewer IDs', allow_empty_pdp=not pdp_rows)
    plan.workforce_sha256 = workforce_meta['sha256']; plan.pdp_sha256 = pdp_meta['sha256']
    for source in workforce_rows:
        record = plan.workforce.get(source['User/Employee ID'])
        if not record:
            continue
        for key in ('birth_date', 'gross_amount', 'full_time_gross_amount', 'full_time_fixed_salary', 'hourly_pay', 'currency', 'login_email'):
            record.pop(key, None)
        age = source.get('Age', '')
        if age and (not age.isdigit() or not 0 <= int(age) <= 130):
            plan.issue('error', 'invalid_age')
        record['age'] = int(age) if age.isdigit() and 0 <= int(age) <= 130 else None
    for eid, assessment in plan.assessments.items():
        summary = overall[eid]
        assessment['schema_version'] = VERSION
        assessment['rows'] = [dict(row) for row in by_employee[eid]]
        assessment['columns'] = pdp_meta.get('columns', list(pdp_rows[0]) if pdp_rows else list(PDP_COLUMNS))
        assessment['weight_unit'] = weight_unit
        assessment['weight_unit_rule'] = 'auto'
        assessment['original_overall'] = summary['Overall Rating']
        # Numeric score only; "Unrated" / "Too New To Rate" are kept as status text beside it, never as the value.
        assessment['unadjusted'] = numeric_rating(summary['Unadjusted Overall Rating'])
        assessment['unadjusted_status'] = (summary['Unadjusted Overall Rating'] or None) if assessment['unadjusted'] is None else None
        assessment['overall_review'] = {'employee_comment': summary['Year-end — employee comment'] or None,
            'reviewer_comment': summary['Year-end — other reviewer comments'] or None,
            'reviewer_ids': summary['Year-end — other reviewer IDs'] or None,
            'self_rating': score(summary['Self Rating — year-end']), 'official_rating': score(summary['Official Rating — year-end'])}
        lookup = defaultdict(list)
        for row in by_employee[eid]:
            if row['Section'] in SECTIONS:
                lookup[(SECTIONS[row['Section']], row['Goal Key'], row['Metric / Description'])].append(row)
        kept = []
        for goal in assessment['goals']:
            sources = lookup.get((goal['section'], goal.get('source_key'), goal['metric']))
            if not sources:
                continue
            row = sources[0]
            if not goal['name'] and not goal['metric'] and not any(c.get('manager_comment') or c.get('employee_comment') for c in goal['comments']):
                continue
            goal.update(source_key=row['Goal Key'], source_weight=row['Weight'], weight_unit=weight_unit,
                        reviewer_ids='; '.join(dict.fromkeys(r['Year-end — other reviewer IDs'] for r in sources if r['Year-end — other reviewer IDs'])) or None,
                        comment_label='Reviewer comments')
            if not goal['name']:
                goal['name'] = row['Section'] + ' section evidence'
            kept.append(goal)
        assessment['goals'] = kept
        mids = defaultdict(lambda: {'reviewers': {}, 'employee': []})
        for row in by_employee[eid]:
            group = mids[row['Section']]
            employee_comment = row['Mid-year — employee section comment']
            if employee_comment and employee_comment not in group['employee']:
                group['employee'].append(employee_comment)
            reviewer_comment = row['Mid-year — other reviewer section comments']
            reviewer_ids = row['Mid-year — other reviewer IDs']
            if reviewer_comment or reviewer_ids:
                context = tuple(sorted(set(v.strip() for v in reviewer_ids.split(';') if v.strip())))
                group['reviewers'][(context, reviewer_comment)] = {'manager_comment': reviewer_comment,
                    'employee_comment': None, 'comment_owner_id': None, 'reviewer_ids': reviewer_ids or None}
        for section, comments in mids.items():
            if not comments['reviewers'] and not comments['employee']:
                continue
            contributions = list(comments['reviewers'].values())
            if comments['employee']:
                contributions.insert(0, {'manager_comment': None, 'employee_comment': '\n\n'.join(comments['employee']),
                                         'comment_owner_id': None, 'reviewer_ids': None})
            assessment['goals'].append({'section': 'Mid-Year Assessment', 'name': section + ' mid-year', 'metric': '',
                'category': section, 'evidence_phase': 'midyear', 'comment_label': 'Reviewer comments', 'weight': None,
                'self_rating': {'value': None, 'status': 'missing'}, 'official_rating': {'value': None, 'status': 'missing'},
                'reviewer_ids': '; '.join(dict.fromkeys(c['reviewer_ids'] for c in contributions if c['reviewer_ids'])) or None,
                'comments': contributions})
    keys = Counter(r['Goal Key'] for r in pdp_rows)
    if any(n > 1 for n in keys.values()):
        plan.issue('warning', 'duplicate_goal_keys_preserved', sum(n > 1 for n in keys.values()))
    if resolutions:
        plan.issue('warning', 'position_resolution', len(resolutions))
    checks = sum(bool(r.get('Review Checks')) for r in pdp_rows)
    if checks:
        plan.issue('warning', 'source_review_checks', checks)
    totals = []
    for eid, rows in by_employee.items():
        total = sum(Decimal(r['Weight']) * (100 if weight_unit == 'fraction' else 1) for r in rows if r['Weight'])
        if total != 100:
            totals.append({'employee_id': eid, 'total_percent': str(total)})
    if totals:
        plan.issue('warning', 'weights_not_one_hundred', len(totals))
    plan.counts.update(pdp_rows=len(pdp_rows), pdp_employees=len(by_employee))
    metadata = {'schema_version': VERSION, 'workforce': workforce_meta, 'pdp': pdp_meta, 'weight_unit': weight_unit,
        'round_overall': round_overall, 'position_resolutions': resolutions,
        'source_review_checks': [{'employee_id': r['Employee User ID'], 'section': r['Section'],
                                 'source_key': r['Goal Key'], 'note': r['Review Checks']}
                                for r in pdp_rows if r.get('Review Checks')],
        'shared_positions': [{'position_id': key, 'selected_employee_id': ids[0], 'employee_ids': ids}
                             for key, ids in positions.items() if len(ids) > 1], 'weight_totals_to_review': totals}
    return plan, metadata
