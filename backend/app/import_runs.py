"""Preview and atomically load Workforce and PDP extracts together or independently."""
from hashlib import sha256
import json
from uuid import uuid4

from fastapi import HTTPException
from sqlalchemy import select, update
from sqlalchemy.exc import IntegrityError

from .import_service import commit_import, serializable, state_for
from .models import AccessAudit, AppDataState, Employee, ImportBatch, ImportRun, ReviewCycle, StagedImport
from .revised_imports import VERSION, read_table, build_revised_plan


def run_payload(run):
    return {'id': run.id, 'status': run.status, 'created_at': run.created_at.isoformat() if run.created_at else None, **run.summary}


def stage_run(db, actor, workforce, years, *, current_year, comparison_year=None, preserve_comparison=False, calibration_policy='preserve'):
    from .imports import WORKFORCE_FIELDS, DECIMAL_FIELDS
    from .models import WorkforceSnapshot
    from .revised_imports import WF_COLUMNS
    if not workforce and not years:
        raise HTTPException(422, 'Choose a Workforce extract or at least one PDP extract')
    if len({r['year'] for r in years}) != len(years):
        raise HTTPException(422, 'Choose distinct review years')
    year_names = {r['year'] for r in years}
    if calibration_policy != 'preserve':
        raise HTTPException(422, 'Uploads preserve calibration. Use Clear calibrated data separately.')
    state = state_for(db)
    current_cycle = db.scalar(select(ReviewCycle).where(ReviewCycle.name == current_year))
    historical_only = bool(years) and current_year not in year_names
    if historical_only and (workforce or not current_cycle or state.active_cycle_id != current_cycle.id
                            or comparison_year not in year_names):
        raise HTTPException(422, 'Load current data first, then add historical PDP data for comparison')
    if comparison_year and (comparison_year == current_year or int(comparison_year) >= int(current_year)):
        raise HTTPException(422, 'Historical data must be from an earlier year than current data')
    if comparison_year and comparison_year not in year_names:
        raise HTTPException(422, 'Choose the historical year from the uploaded PDP files')
    if preserve_comparison and not comparison_year and current_cycle and current_cycle.previous_cycle_id:
        previous = db.get(ReviewCycle, current_cycle.previous_cycle_id)
        comparison_year = previous.name if previous else None
    workforce_uploaded = workforce is not None
    # Capture the revision before reusing stored Workforce; commits reject any intervening change.
    state = state_for(db)
    baseline_revision = state.revision
    try:
        parsed = [(item, *read_table(item['data'], item['name'], kind='pdp', sheet=item.get('sheet'))) for item in years]
        if workforce_uploaded:
            wf, wf_meta = read_table(workforce['data'], workforce['name'], kind='workforce', sheet=workforce.get('sheet'))
            known_ids = {r['User/Employee ID'] for r in wf}
        else:
            # Only persisted Workforce grants membership and reporting relationships.
            stored = {s.employee_id: s.data for s in db.scalars(select(WorkforceSnapshot).join(Employee).where(Employee.active.is_(True)).order_by(WorkforceSnapshot.employee_id))}
            known_ids = set(stored)
            wf = []
            for eid, record in stored.items():
                row = {column: str(record.get(field) or '') for column, field in {**WORKFORCE_FIELDS, **DECIMAL_FIELDS}.items() if column in WF_COLUMNS}
                row.update({'User/Employee ID': eid, 'Position ID': 'employee:' + eid,
                            'Manager Position ID': 'employee:' + record['manager_employee_id'] if record.get('manager_employee_id') in stored else '',
                            'Age': str(record.get('age') or '')})
                for column, key in [('Start Date', 'start_date'), ('Contract End Date', 'contract_end_date')]:
                    value = record.get(key)
                    row[column] = value.get('value', '') if isinstance(value, dict) else value or ''
                wf.append(row)
            missing = {}
            for _, rows, _ in parsed:
                for row in rows:
                    eid = row['Employee User ID']
                    if eid not in known_ids:
                        missing[eid] = row
            for eid, person in missing.items():
                row = dict.fromkeys(WF_COLUMNS, '')
                row.update({'User/Employee ID': eid, 'Position ID': 'pending:' + eid,
                            'First Name': person['Preferred Name'], 'Last Name': person['Last Name']})
                wf.append(row)
            wf_meta = {'filename': 'Existing Workforce', 'sheet': None, 'sha256': sha256(json.dumps(wf, sort_keys=True).encode()).hexdigest(),
                       'normalized_sha256': sha256(json.dumps(wf, sort_keys=True).encode()).hexdigest(), 'rows': len(stored), 'reused': True}
        plans, provenance = {}, {}
        # A Workforce-only upload validates the population without replacing any PDP.
        inputs = parsed or [({'year': current_year, 'round_overall': False}, [],
                            {'filename': None, 'sheet': None, 'sha256': sha256(b'').hexdigest(), 'normalized_sha256': sha256(b'').hexdigest(), 'rows': 0})]
        for item, rows, meta in inputs:
            plan, mapping = build_revised_plan(wf, wf_meta, rows, meta, cycle=item['year'],
                weight_unit=item.get('weight_unit'), round_overall=item['round_overall'])
            if not workforce_uploaded:
                # Do not rewrite actual Workforce fields with synthetic adapter join keys.
                for eid, record in stored.items():
                    plan.workforce[eid] = record
                for eid in set(plan.workforce) - known_ids:
                    plan.workforce[eid]['_pending_workforce'] = True
                pending = len(set(plan.assessments) - known_ids)
                if pending:
                    plan.issue('warning', 'pdp_waiting_for_workforce', pending)
                    plan.counts['matched_employees'] -= pending
                plan.counts['pending_workforce_employees'] = pending
            if not years:
                plan.issues = [i for i in plan.issues if i['code'] != 'workforce_employee_without_pdp']
            mapping['pdp_uploaded'] = bool(years)
            plans[item['year']] = plan
            provenance[item['year']] = mapping
    except ValueError as error:
        raise HTTPException(422, str(error)) from None
    for name in plans:
        cycle = db.scalar(select(ReviewCycle).where(ReviewCycle.name == name))
        if cycle and cycle.locked:
            raise HTTPException(409, f'Review {name} is locked')
    if historical_only and current_cycle.locked:
        raise HTTPException(409, f'Review {current_year} is locked')
    fingerprint = sha256(json.dumps([VERSION, calibration_policy, workforce_uploaded, bool(years), wf_meta['normalized_sha256'], current_year, comparison_year,
        sorted((name, meta['pdp']['normalized_sha256'], meta['weight_unit'], meta['round_overall']) for name, meta in provenance.items())], sort_keys=True).encode()).hexdigest()
    incoming = next(iter(plans.values())).workforce
    current_ids = set(db.scalars(select(Employee.employee_id).where(Employee.active.is_(True))))
    parents = dict(db.execute(select(Employee.employee_id, Employee.manager_employee_id).where(Employee.active.is_(True))).all())
    hierarchy_changes = [{'employee_id': eid, 'previous_manager_employee_id': parents[eid],
                          'new_manager_employee_id': record['manager_employee_id']}
                         for eid, record in incoming.items() if workforce_uploaded and eid in parents and parents[eid] != record['manager_employee_id']]
    valid = all(p.summary()['valid'] for p in plans.values())
    summary = {'schema_version': VERSION, 'current_year': current_year, 'comparison_year': comparison_year, 'calibration_policy': calibration_policy,
        'workforce_uploaded': workforce_uploaded, 'pdp_uploaded': bool(years),
        'population': {'incoming': len(incoming), 'new': len(set(incoming) - current_ids) if workforce_uploaded else 0,
                       'absent_from_workforce': len(current_ids - set(incoming)) if workforce_uploaded else 0},
        'years': [{'year': name, 'role': 'current' if name == current_year else 'comparison' if name == comparison_year else 'historical',
                   'validation': plan.summary(), 'provenance': provenance[name]} for name, plan in sorted(plans.items(), reverse=True)],
        'hierarchy_changes': hierarchy_changes, 'valid': valid, 'baseline_revision': baseline_revision}
    existing = db.scalar(select(ImportRun).where(ImportRun.fingerprint == fingerprint))
    if existing and existing.status == 'committed' and baseline_revision != existing.baseline_revision + 1:
        # A previously loaded file can replace a later revision; it is not a permanent no-op.
        fingerprint = sha256((fingerprint + ':' + str(baseline_revision)).encode()).hexdigest()
        existing = db.scalar(select(ImportRun).where(ImportRun.fingerprint == fingerprint))
    if existing:
        if existing.status == 'validated':
            existing.baseline_revision = baseline_revision
            existing.summary = summary
            db.commit()
        return {**run_payload(existing), 'duplicate': True}
    run = ImportRun(id=str(uuid4()), fingerprint=fingerprint, actor_id=actor.id,
        status='validated' if valid else 'rejected', baseline_revision=baseline_revision, summary=summary,
        data=serializable({'workforce': incoming, 'assessments': {name: p.assessments for name, p in plans.items()}}) if valid else None)
    db.add(run)
    db.add(AccessAudit(actor_id=actor.id, action='import_run_preview', target_id=run.id,
                       detail={'years': sorted(plans), 'status': run.status, 'schema_version': VERSION,
                               'workforce_uploaded': workforce_uploaded, 'pdp_uploaded': bool(years)}))
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, 'This upload was previewed concurrently; review it again') from None
    return {**run_payload(run), 'duplicate': False}


def commit_run(db, actor, run_id, *, acknowledge_warnings=False):
    try:
        run = db.scalar(select(ImportRun).where(ImportRun.id == run_id).with_for_update().execution_options(populate_existing=True))
        if not run:
            raise HTTPException(404, 'Upload not found')
        if run.summary.get('calibration_policy', 'preserve') != 'preserve':
            raise HTTPException(409, 'Review this upload again. Calibration can only be cleared with Clear calibrated data.')
        if run.status == 'committed':
            return {**run_payload(run), 'duplicate': True}
        if run.status != 'validated' or not run.data:
            raise HTTPException(409, 'Only a valid, reviewed upload can be loaded')
        if (any(y['validation']['issues'] for y in run.summary['years']) or run.summary.get('hierarchy_changes') or
                run.summary['population']['new'] or run.summary['population']['absent_from_workforce']) and not acknowledge_warnings:
            raise HTTPException(422, 'Review and acknowledge the warnings before loading')
        state_for(db)
        lock = db.execute(update(AppDataState).where(AppDataState.id == 1, AppDataState.revision == run.baseline_revision)
                          .values(revision=AppDataState.revision + 1))
        if lock.rowcount != 1:
            raise HTTPException(409, 'Data or configuration changed after preview; review the upload again')
        cycles = {}
        for year in run.summary['years']:
            name = year['year']
            cycle = db.scalar(select(ReviewCycle).where(ReviewCycle.name == name).with_for_update())
            if not cycle:
                cycle = ReviewCycle(id=str(uuid4()), name=name, locked=False)
                db.add(cycle); db.flush()
            if cycle.locked:
                raise HTTPException(409, f'Review {name} is locked')
            cycles[name] = cycle
        batches = []
        # Apply historical rows first; the current Workforce is activated once, last.
        ordered = sorted(run.summary['years'], key=lambda y: y['year'] == run.summary['current_year'])
        for year in ordered:
            name = year['year']; meta = year['provenance']; cycle = cycles[name]
            batch = ImportBatch(id=str(uuid4()), cycle_id=cycle.id, source='revised_upload', actor_id=actor.id,
                workforce_sha256=meta['workforce']['sha256'], pdp_sha256=meta['pdp']['sha256'], status='validated',
                summary={'run_id': run.id, 'schema_version': VERSION, 'validation': year['validation'],
                    'provenance': meta, 'filenames': {'workforce': meta['workforce']['filename'], 'pdp': meta['pdp']['filename']},
                    'population': run.summary['population'], 'unmatched_pdp_ids': [], 'excluded_pdp_ids': [],
                    'baseline_revision': run.baseline_revision,
                    'workforce_uploaded': run.summary.get('workforce_uploaded', True),
                    'pdp_uploaded': run.summary.get('pdp_uploaded', True)})
            db.add(batch); db.flush()
            db.add(StagedImport(batch_id=batch.id, fingerprint=sha256((run.id + name).encode()).hexdigest(),
                baseline_revision=run.baseline_revision, data={'workforce': run.data['workforce'], 'assessments': run.data['assessments'][name]}))
            db.flush()
            batches.append(commit_import(db, actor, batch.id, activate=name == run.summary['current_year'], _group=True))
        current = cycles.get(run.summary['current_year']) or db.scalar(select(ReviewCycle).where(ReviewCycle.name == run.summary['current_year']).with_for_update())
        if not current or current.locked:
            raise HTTPException(409, 'Current review is unavailable or locked; review the upload again')
        if run.summary.get('pdp_uploaded', True):
            comparison_name = run.summary.get('comparison_year')
            previous = (cycles.get(comparison_name) or db.scalar(select(ReviewCycle).where(ReviewCycle.name == comparison_name))) if comparison_name else None
            current.previous_cycle_id = previous.id if previous else None
        run.status = 'committed'; run.data = None
        run.summary = {**run.summary, 'current_cycle_id': current.id, 'batches': batches,
                       'warnings_acknowledged': acknowledge_warnings}
        db.add(AccessAudit(actor_id=actor.id, action='import_run_commit', target_id=run.id,
                           detail={'years': sorted(cycles), 'current_cycle_id': current.id, 'warnings_acknowledged': acknowledge_warnings,
                                   'calibration_policy': run.summary.get('calibration_policy', 'preserve')}))
        db.commit()
        return {**run_payload(run), 'duplicate': False}
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, 'The upload changed concurrently; preview again') from None
    except Exception:
        db.rollback()
        raise
