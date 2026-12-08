# Fictional data and independent expected results

Use only a disposable QA database. No supplied employee extracts are distributed with the source. The fixtures below generate invented records for repeatable testing. Any approved volume-test data must be supplied separately and kept outside Git.

## Two distinct fixture sets

**Automated browser fixture:** `scripts/run_e2e.py` creates ten invented employees. Avery Sample has four Finance descendants (Casey Fiction, Drew Example, Eden Sample and Finley Fiction); Blake Example has two Member Services descendants. Harper Demo has a Finance grant. Managers/HR cannot see their own assessment or the other ungranted team; Administrator can see all ten. The identities and scope are intentionally stable for repeatable browser checks.

**Manual score/movement fixture:** generate locally from repository root after installing backend dependencies:

```text
python scripts/generate_uat_fixtures.py --output backend/data/uat-fixtures-run01
```

The generator refuses an existing output directory. It creates `workforce.csv`, `pdp-2026.csv`, `pdp-2025.csv`, the source-audit variant `pdp-2026-nine-rows.csv`, and `expected-results.json`. It parses/validates both base years before writing files and checks a self-weighted example, but never connects to an application database or uploads files. Import them through the normal administrator workflow in the approved QA workspace. Record the generated file hashes in the run evidence. The generated directory is ignored by Git.

For Age/gender band boundaries, generate a separate fictional set with `--include-demographics`. Age is a supplied field; the fixture has no salary or DOB fields. The default set leaves demographic values blank. No test identities are automatically invited or assigned permissions by an extract. Administrators must deliberately map the intended test users/grants to the generated manager records; simulated account mapping is available only in the fictional review profile. In company mode use IT-approved Entra identities and normal invitations/grants.

### Fixture counts and filters

- 36 Workforce employees: CEO `QA-CEO`, managers `QA-FIN` and `QA-PNC`, HR `QA-HR`, plus 32 subjects. Employee IDs use clearly fictional `QA-` values and emails use `example.invalid`.
- The 32 subjects have Team **Oracle**. Filter Team=Oracle for movement reconciliation; otherwise the four leadership records also contribute to missing-data counts.
- 25 subjects cover every prior/current pair from 1 through 5: `QA-11` means LY=1/TY=1 and `QA-55` means LY=5/TY=5.
- Five subjects `QA-N1` through `QA-N5` have no historical assessment and the corresponding current rating.
- `QA-MISSING` has LY=3 and no current overall score. `QA-NEW` has no score/plan and starts on 1 August 2026, meeting the current automatic new-hire default.
- Team=Oracle therefore has **30 rated, 2 No Rating, 32 total**, before any moderation/manual eligibility changes. A calibrated change must update the oracle deliberately; reload a fresh fixture/reset between independent test cases.
- Current source has 122 PDP rows: 30 rated subjects with four rows each, plus two overall-only missing/new records. Historical source has 104 rows: 26 subjects with four rows each. Presentation of Mid-year evidence must not add source rows in the audit viewer.
- For IMP-007, use `pdp-2026-nine-rows.csv` instead of the base current file. It adds five uniquely keyed, zero-weight Performance examples for QA-55: exactly nine uploaded rows for that employee and 127 overall. Its PDP headers still contain no Email or Position ID. Return to a clean base fixture before comparing baseline movement/report counts.

### Score oracle

Each rated subject has Performance weight 75, self=4, leader=3; Values weight 25, self=5, leader=4; Development weight 100, self=1, leader=1. Development's deliberately different score/weight tests its exclusion from Self weighted. The extract's Calculated Overall Rating is 3.25; Overall Rating is the subject's own transition value. Overall rows do not repeat self/leader goal scores.

- Self weighted excluding Development = `(75Ã—4 + 25Ã—5) / (75+25)` = **4.25**.
- Leader calculated field = **3.25**; do not replace the submitted Overall with it.
- For `QA-55`, the main Overall is **5** before moderation, alongside Leader **3.25**, Self weighted **4.25**, LY **5**.
- If calibrated to 3, the main score becomes Calibrated **3**, original **5**, variance **âˆ’2**. Weighted measures do not change.
- Development makes all supplied goal weights total 200. The current importer warns about totals other than 100 even though Self weighted excludes Development. Expect a weight warning, review it and acknowledge the known fictional fixture; do not silently adjust its numbers. This warning scope is a review point for HR/test lead.
- All comments include the year, section and employee ID, so current/historical swaps and report-section leaks are obvious. Weights are supplied in percentage units (75 means 75 percent).

### Movement oracle for the 25 history-bearing subjects

| LY â†’ TY | Expected category |
| --- | --- |
| 1/2 â†’ 1/2 | Sustained underperformer |
| 1/2 â†’ 3 | Lifted to performing |
| 1/2 â†’ 4/5 | Breakthrough performer |
| 3 â†’ 1/2 | Underperforming |
| 3 â†’ 3 | Consistently performing |
| 3 â†’ 4/5 | Emerging performer |
| 4/5 â†’ 1/2 | Falling Star |
| 4/5 â†’ 3, or 5 â†’ 4 | Natural regression |
| 4 â†’ 4/5, or 5 â†’ 5 | Sustained high performer |

Missing prior rating: current 1/2 â†’ Underperforming; current 3 â†’ Consistently performing; current 4/5 â†’ Emerging performer. Descriptions must make clear that no historical improvement/consistency is established. Missing current or review-excluded â†’ No Rating.

For Team=Oracle before changes: Sustained underperformer=4, Lifted=2, Breakthrough=4, Underperforming=4 (two prior 3 plus two no-history), Consistently performing=2, Emerging=4, Falling Star=4, Natural regression=3, Sustained high=3, No Rating=2. Rated category counts sum to 30. `expected-results.json` lists each subject independently of the production classifier.

### Curves, access and benchmark variants

Use a separately recorded five-person subset rated 1/2/3/4/5 for exact chart reconciliation: each bucket is count 1 and 20 percent. Use two otherwise identical uploaded snapshots for decimal-bucket boundaries 2.49/2.5/3.5 â†’ 2/3/4. Curve bucketing must not mutate stored decimals.

For benchmark suppression create a separate QA variation with five rated people in one department and four in another; document exactly which subjects moved. Only the five-person group may be returned. The main 36-person fixture does not by itself create a four-person suppressed department. Team filters must not reduce the organisation benchmark's whole-group denominator. Inspect network/API responses with authorised test tools for absence of outside names/IDs/comments, not only hidden UI text.

Build malformed variants from a copy, record the changed header/cell and hash, and use harmless markers rather than real secrets. Variants include duplicate identities, reporting cycles, required-header omission, non-finite/range-invalid numbers, formula/external-link workbooks, forbidden-header aliases, wrong encoding and oversized files. Corporate forbidden-header rejection is a known blocked gate; accepting/stripping is not a pass. XLSX can be made from the generated CSVs as values-only sheets using the same headers; do not change IDs or numbers during conversion.

Volume tests use the owner-approved 643-person fictional dataset separately. Record exact source counts from that version; earlier 614/518 PDP totals are historical evidence, not a guaranteed oracle for newer user extracts.
