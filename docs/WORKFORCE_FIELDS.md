# Workforce extract field mapping

How each column of the approved Workforce extract (Configure → Data) is imported, where it is stored, and whether the browser receives it. Source of truth: `WF_COLUMNS` in `backend/app/revised_imports.py`, `WORKFORCE_FIELDS` in `backend/app/imports.py`, and `imported_payload` in `backend/app/assessment_data.py`.

**Where data lives.** Every imported row is stored whole, as JSON, in `workforce_snapshots.data` (the current year) and `cycle_workforce_snapshots.data` (each review year). The `employees` table only has the columns the app filters, sorts and checks access on. A field that isn't a column on `employees` is **not lost**: it's in the snapshot.

**Workforce fields never grant access.** Names, emails and any role-like columns are data only. Access comes only from `app_users` accounts and HR team grants created by administrators.

| Extract column | Snapshot key | Also on `employees` | Returned to the browser | Notes |
|---|---|---|---|---|
| User/Employee ID | `employee_id` | `employee_id` (key) | Yes | Text. Leading zeros kept, including XLSX cells formatted as `000000` |
| First Name / Last Name | `first_name`, `last_name` | `employee_name` (joined, single spaces) | Yes | |
| Title | `position_title` | `position_title` | Yes | |
| Position ID / Manager Position ID | `position_id`, `manager_position_id` | — | Yes | Used to work out the manager |
| *(derived)* | `manager_employee_id` | `manager_employee_id` | Yes (as `ancestor_ids`, scoped) | First employee holding the Manager Position ID. Drives manager access |
| Manager Name | `manager_name` | `reports_to` | Yes | |
| Function, Team, Location, Employment Category | `function`, `team`, `location`, `employment_category` | — | Yes | |
| Department | `department` | `department` | Yes | |
| Employment Status | `employment_status` | `employment_status` | Yes | |
| Position Level | `position_level` | `position_level` | Yes | |
| Cost Centre / Cost Centre Code | `cost_centre`, `cost_centre_code` | — | Yes (details only) | |
| **Email** | `email` | **`email`** (added in upgrade 0012) | Yes | Contact data only. Blank stays blank (NULL) |
| Gender | `gender` | `gender` | Yes | |
| Age | `age` | `age` | Yes | Whole years, 0 to 130. Other values become NULL |
| Start Date / Contract End Date | `start_date`, `contract_end_date` (`{value, precision}`) | — | Yes | ISO dates. Tenure is calculated from Start Date |
| FTE / Reportable FTE | `fte`, `reportable_fte` | — | Yes | Decimal text, normalised (no float rounding) |
| Pay Grade | `pay_grade` | — | **No** | **Restricted.** Stored, never sent to the browser |
| **OLT** *(optional)* | `olt` (true/false) | **`olt`** (added in upgrade 0013) | Yes (`olt` on each employee) | `1` = OLT; blank = not OLT. Any other value, including `0`, is rejected in the preview. An extract without the column imports normally, and the latest extract is authoritative, so nobody is then marked as OLT. The flag belongs to the individual (never inherited by their reports) and never grants access. Drives the All / OLT / Not OLT filter |

## Deliberate privacy exclusions

- **Rejected at upload** (`FORBIDDEN`): an extract containing *Date of Birth*, *Amount*, *Gross Amount*, *Full Time Gross Amount*, *Full Time Fixed Salary*, *Hourly Pay*, *Hourly Salary* or *Currency* is refused with an explanation. Upload an extract without these columns.
- **Stored but never returned to the browser** (`RESTRICTED_WORKFORCE_KEYS`): pay grade, birth date, pay amounts, login email and currency. The last four only apply to the older CSV import path.

## Columns outside this list

Any other column is **not imported**. Since upgrade 0012 the upload preview lists these columns as "Not imported (outside the approved Workforce fields)", so nothing is dropped silently. To keep another column, it has to be added to the approved mapping in code. Values from earlier uploads that weren't imported can't be recovered: re-upload the extract after the mapping change.

## Backfill (upgrade 0012)

`database/upgrades/0012_identity_mappings_and_email.sql` adds `employees.email` and fills it from each employee's current `workforce_snapshots.data` email. Blank, missing or over-long (more than 254 characters) values stay NULL. Nothing is invented. Every later Workforce upload keeps the column up to date. Other snapshot-only fields need no backfill: they were never lost.

## OLT (upgrade 0013)

`database/upgrades/0013_employee_olt.sql` adds `employees.olt` (`BOOLEAN NOT NULL DEFAULT false`). There is no backfill: earlier extracts had no OLT column, so everyone starts as not OLT until an extract with the column is uploaded.

## Identity mappings (separate from Workforce)

`employee_identities` links an employee to their Microsoft Entra **user** Object ID. It's imported separately under Configure → Access → **Import identity mappings**, from a CSV with exactly `Employee ID,Entra Object ID`. Workforce uploads never change it, and rows left out of a later mapping file are kept. A mapping fills in the Object ID when an administrator adds an account, but it never grants access, assigns a role or creates HR team permissions.

### Correcting someone's Entra identity (approved process)

The mapping import refuses to give an employee a different Object ID while an **active** account still holds the old one (`account_identity_conflict`). That safeguard stays. There is no separate identity-editing feature; correct an identity with the existing screens:

1. **Record what the person has** in Configure → Access and Configure → Lock access: role, proxy (team) grants and whether calibration is locked.
2. **Deactivate** the old account in Configure → Access. Deactivation removes its proxy grants. The old identity can no longer sign in, and it is never reactivated automatically.
3. **Import the corrected mapping** in Configure → Access → Import identity mappings (preview, then confirm that exact file).
4. **Give the corrected identity its access again:**
   - *Default manager* (with `DEFAULT_MANAGER_ACCESS` on): at their next sign-in they get a **new** default manager account, **unlocked**. To keep them locked, lock them in Lock access, either before they sign in (this creates the locked default account for the new identity) or afterwards.
   - *HR partner or administrator* (or any explicitly configured role): add a new account in Access with the corrected Object ID and role, then add their proxy grants again and, for an HR partner, lock it again if needed.
5. **Optionally remove** the old deactivated record (Access → Remove, type `REMOVE`). Removal deletes that record with its lock, proxies and saved-view memberships; history keeps the recorded name, and identity mappings are kept. Owners of active saved views must archive them first.

Locks, roles and proxy grants belong to the account record, not to the employee or the mapping. A new account therefore starts with the default role (Manager for default access), no proxy grants and **no lock** until an administrator applies them again. Covered by `test_documented_identity_correction_process` in `backend/tests/test_lock_access.py`.
