import {test, expect, type Page, type APIRequestContext} from '@playwright/test';

async function fixtureOnly(request: APIRequestContext) {
  const response = await request.get('/__e2e__/ready');
  expect(await response.json()).toEqual({fixture: 'disposable-fictional-v1'});
}
async function token(request: APIRequestContext, profile: string) {
  await fixtureOnly(request);
  const response = await request.post('/api/prototype/login', {data: {profile_id: profile}});
  expect(response.ok()).toBeTruthy();
  return (await response.json()).access_token as string;
}
async function enter(page: Page, name = 'Avery Sample') {
  await page.goto('/');
  await page.getByRole('button', {name: new RegExp(`(manager|administrator|hr partner) ${name}`, 'i')}).click();
  const calibrate = page.getByRole('navigation', {name: 'Primary'}).getByRole('button', {name: 'Calibrate', exact: true});
  await expect(page.getByRole('button', {name: 'About', exact: true})).toBeVisible();
  if (await calibrate.isDisabled()) {
    await page.getByRole('button', {name: 'About', exact: true}).click();
    await page.getByRole('checkbox', {name: /I have read the About leader guide/}).check();
    await page.getByRole('button', {name: 'Proceed to Calibrate'}).click();
  } else {
    await calibrate.click();
  }
  await expect(page.locator('#emp-card-DEMO-A1')).toBeVisible();
}
async function edit(page: Page, employee: string, rating: string, rationale: string) {
  await page.locator(`#emp-card-${employee}`).click();
  const details = page.getByRole('button', {name: 'Details', exact: true});
  if (await details.isVisible()) await details.click();
  await page.getByRole('button', {name: 'Edit rating', exact: false}).click();
  await page.getByRole('button', {name: rating, exact: false}).filter({hasText: rating}).last().click();
  await page.getByRole('textbox', {name: 'Moderation rationale'}).fill(rationale);
  await page.getByRole('button', {name: 'Save rationale', exact: true}).click();
  await expect(page.getByText('Rationale recorded', {exact: true})).toBeVisible();
  await expect(page.getByText(rationale, {exact: true})).toBeVisible();
}

test.beforeEach(async ({request}) => {await fixtureOnly(request);});

test('AUTH-001 leader guide gates first access', async ({page}) => {
  await page.goto('/');
  await page.getByRole('button', {name: /manager Avery Sample/i}).click();
  const calibrate = page.getByRole('navigation', {name: 'Primary'}).getByRole('button', {name: 'Calibrate', exact: true});
  await expect(calibrate).toBeDisabled();
  await page.getByRole('button', {name: 'About', exact: true}).click();
  await expect(page.getByRole('button', {name: 'Proceed to Calibrate'})).toBeDisabled();
  await page.getByRole('checkbox', {name: /I have read the About leader guide/}).check();
  await page.getByRole('button', {name: 'Proceed to Calibrate'}).click();
  await expect(page.locator('#emp-card-DEMO-A1')).toBeVisible();
});

test('AUTH-002 manager sees descendants but cannot request own or other-team records', async ({page, request}) => {
  await enter(page);
  await expect(page.locator('.emp-card')).toHaveCount(4);
  await expect(page.locator('#emp-card-DEMO-FIN')).toHaveCount(0);
  await expect(page.locator('#emp-card-DEMO-B1')).toHaveCount(0);
  const access = await token(request, 'demo-finance-manager');
  for (const employee of ['DEMO-FIN', 'DEMO-B1']) {
    const response = await request.get(`/api/employees/${employee}`, {headers: {Authorization: `Bearer ${access}`}});
    expect(response.status()).toBe(404);
  }
  expect((await request.get('/api/employees')).status()).toBe(401);
});

test('CAL-001 rating and rationale survive a fresh browser load', async ({page, request}) => {
  await enter(page);
  await edit(page, 'DEMO-A1', 'Role modelling', 'Reviewed across comparable roles; evidence supports rating 5.');
  const access = await token(request, 'demo-finance-manager');
  const headers = {Authorization: `Bearer ${access}`};
  await expect.poll(async () => (await (await request.get('/api/employees/DEMO-A1', {headers})).json()).rating_overall_calibrated).toBe(5);
  await page.reload();
  await enter(page);
  await page.locator('#emp-card-DEMO-A1').click();
  const details = page.getByRole('button', {name: 'Details', exact: true});
  if (await details.isVisible()) await details.click();
  await expect(page.getByText('Reviewed across comparable roles; evidence supports rating 5.', {exact: true})).toBeVisible();
  await expect(page.locator('#emp-card-DEMO-A1')).toHaveAttribute('data-calibrated', 'true');
});

test('CAL-002 later moderation retains both actors and rationales in history', async ({page, request}) => {
  const access = await token(request, 'demo-finance-manager');
  const response = await request.patch('/api/employees/DEMO-A2/calibration', {
    headers: {Authorization: `Bearer ${access}`}, data: {calibrated_rating: 5, rationale: 'First manager assessment for the full period.'},
  });
  expect(response.ok()).toBeTruthy();
  await enter(page, 'Administrator');
  await edit(page, 'DEMO-A2', 'Performing', 'Moderation panel aligned the evidence with rating 3.');
  const admin = await token(request, 'demo-administrator');
  const history = await (await request.get('/api/employees/DEMO-A2/calibration-history', {headers: {Authorization: `Bearer ${admin}`}})).json();
  const serialized = JSON.stringify(history);
  expect(serialized).toContain('First manager assessment for the full period.');
  expect(serialized).toContain('Moderation panel aligned the evidence with rating 3.');
  expect(serialized).toContain('demo-finance-manager');
  expect(serialized).toContain('demo-administrator');
  expect(history.change_count).toBeGreaterThanOrEqual(2);
});

test('CAL-003 dragging moves the selected employee to the top of the destination', async ({page, request}) => {
  await enter(page);
  const card = page.locator('#emp-card-DEMO-A3');
  const destination = page.locator('[data-review-category="1"]');
  await card.dragTo(destination);
  await expect(destination.locator('.emp-card').first()).toHaveAttribute('id', 'emp-card-DEMO-A3');
  const access = await token(request, 'demo-finance-manager');
  await expect.poll(async () => (await (await request.get('/api/employees/DEMO-A3', {headers: {Authorization: `Bearer ${access}`}})).json()).rating_overall_calibrated).toBe(1);
});

test('VIEW-001 compact view and expanded employee details remain usable across selections', async ({page}) => {
  await enter(page);
  await page.getByRole('switch', {name: 'Simple view', exact: true}).check();
  await expect(page.locator('.panel[data-simple-view="true"]')).toBeVisible();
  await page.locator('#emp-card-DEMO-A1').click();
  const details = page.getByRole('button', {name: 'Details', exact: true});
  if (await details.isVisible()) await details.click();
  await page.getByRole('button', {name: /Show more/}).click();
  await expect(page.getByRole('button', {name: /Show less/})).toBeVisible();
  await page.locator('#emp-card-DEMO-A2').click();
  await expect(page.getByRole('button', {name: /Show less/})).toBeVisible();
  await page.getByRole('button', {name: 'Arrange employees', exact: true}).click();
  await page.getByRole('option', {name: 'Name: A to Z', exact: true}).click();
  await expect(page.getByRole('button', {name: 'Arrange employees', exact: true})).toHaveText(/Name: A to Z/);
});

test('CHART-001 curve measures and collapsed benchmark sections are available', async ({page}) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await enter(page);
  await page.getByRole('button', {name: 'Curve', exact: true}).click();
  await expect(page.getByText('Distribution curve', {exact: true})).toBeVisible();
  await page.getByRole('button', {name: 'Count', exact: true}).click();
  await page.getByRole('button', {name: 'Percentage', exact: true}).click();
  await expect(page.locator('canvas')).toBeVisible();
  await expect(page.locator('details.curve-group').filter({has: page.locator('summary').filter({hasText: /^Organisation$/})})).not.toHaveAttribute('open', '');
  await expect(page.locator('details.curve-group').filter({has: page.locator('summary').filter({hasText: /^Your team$/})})).not.toHaveAttribute('open', '');
  expect(errors).toEqual([]);
});

test('VIEW-008 goal weights display as percentages using the recorded weight unit', async ({page}) => {
  await enter(page);
  const weightsShown = async () => {
    await page.locator('#emp-card-DEMO-A1').click();
    const details = page.getByRole('button', {name: 'Details', exact: true});
    if (await details.isVisible()) await details.click();
    await page.getByRole('tab', {name: 'Performance', exact: true}).click();
    await expect(page.getByText(/12\.5% weighting/).first()).toBeVisible();
    await expect(page.getByText(/0\.125%/)).toHaveCount(0);
  };
  await weightsShown();
  // A fresh browser load returns to the prototype account chooser; sign in again and re-check.
  await page.reload();
  await enter(page);
  await weightsShown();
});

test('CFG-005 administrators can open, edit and save the About page under the production CSP', async ({page}) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/');
  await page.getByRole('button', {name: /administrator/i}).first().click();
  await page.getByRole('button', {name: 'About', exact: true}).click();
  await page.getByRole('button', {name: 'Edit page', exact: true}).click();
  // The editor chunk (and its stylesheet) must load: previously a blocked third-party CSS @import stopped it.
  const save = page.getByRole('button', {name: 'Save page', exact: true});
  await expect(save).toBeVisible();
  await save.click();
  await expect(page.getByRole('status').filter({hasText: 'Saved. Your changes are visible on this page.'})).toBeVisible();
  expect(errors.filter(e => /preload CSS|Failed to fetch dynamically imported module/.test(e))).toEqual([]);
});

async function compareByDirectReport(page: Page) {
  await page.getByRole('navigation', {name: 'Calibrate layout'}).getByRole('button', {name: 'Comparison', exact: true}).click();
  await page.getByRole('combobox', {name: 'Group comparison'}).selectOption('direct_report');
  await expect(page.getByRole('combobox', {name: 'Hierarchy root'})).toHaveCount(0);   // no Comparison-only manager choice
  return page.getByTestId('comparison-column');
}

test('FLT-005 direct report and descendants grouping follows the native team without a manager choice', async ({page}) => {
  await enter(page);
  const columns = await compareByDirectReport(page);
  await expect(columns).toHaveText([/^Casey Fiction/, /^Finley Fiction/]);
  await expect(page.getByText('Outside the selected team')).toHaveCount(0);
  // Drew Example (two levels below Avery) sits under Casey Fiction, once.
  await expect(page.locator('#emp-card-DEMO-A1')).toHaveCount(1);
});

test('FLT-006 peer proxy managers combine their direct-report columns', async ({page, request}) => {
  const admin = {Authorization: `Bearer ${await token(request, 'demo-administrator')}`};
  const grant = await request.put('/api/admin/users/demo-hr-partner/teams', {headers: admin, data: {manager_employee_id: 'DEMO-MEM', can_calibrate: false}});
  expect(grant.ok()).toBeTruthy();
  try {
    await enter(page, 'Harper Demo');
    const columns = await compareByDirectReport(page);
    await expect(columns).toHaveText([/^Casey Fiction/, /^Finley Fiction/, /^Gray Example/, /^Hayden Sample/]);
    await expect(page.getByText('Outside the selected team')).toHaveCount(0);
    await expect(page.locator('#emp-card-DEMO-HR')).toHaveCount(0);                  // never their own record
  } finally {
    expect((await request.delete('/api/admin/users/demo-hr-partner/teams/DEMO-MEM', {headers: admin})).status()).toBe(204);
  }
});

test('FLT-007 a direct report hidden in a saved view keeps a named column without their own record', async ({request}) => {
  const manager = {Authorization: `Bearer ${await token(request, 'demo-finance-manager')}`};
  const hide = await request.put('/api/sessions/demo-finance-session/exclusions/DEMO-LEAD', {headers: manager, data: {hidden: true}});
  expect(hide.ok()).toBeTruthy();
  try {
    const employees = await (await request.get('/api/employees?session_id=demo-finance-session&summary=true', {headers: manager})).json();
    expect(employees.map((e: {employee_id: string}) => e.employee_id)).not.toContain('DEMO-LEAD');
    const grouping = await (await request.get('/api/comparison-groups?session_id=demo-finance-session', {headers: manager})).json();
    expect(grouping.groups).toContainEqual({head_id: 'DEMO-LEAD', name: 'Casey Fiction', hidden: true, is_root: false});
    expect(grouping.members['DEMO-A1']).toBe('DEMO-LEAD');
    expect(grouping.members['DEMO-LEAD']).toBeUndefined();
    expect(Object.keys(grouping.members).sort()).toEqual(employees.map((e: {employee_id: string}) => e.employee_id).sort());
  } finally {
    await request.put('/api/sessions/demo-finance-session/exclusions/DEMO-LEAD', {headers: manager, data: {hidden: false}});
  }
});

test('REP-005 moderation changes show raw self and calculated leader scores before Original, also in the CSV', async ({page, request}) => {
  // Independent of other tests: moderate a fictional employee through the API first.
  const manager = {Authorization: `Bearer ${await token(request, 'demo-finance-manager')}`};
  const moderated = await request.patch('/api/employees/DEMO-A2/calibration', {headers: manager, data: {calibrated_rating: 5, rationale: 'Synthetic moderation for the changes report'}});
  expect(moderated.ok()).toBeTruthy();
  await enter(page);
  await page.getByTitle('View all moderation changes').click();
  await expect(page.locator('.modal tr.changes-row', {hasText: 'Eden Sample'})).toBeVisible();
  const headers = page.locator('.modal th');
  await expect(headers).toHaveText([/^Employee/, /^Role/, /^Level/, /^Manager/, /^Overall self rating/, /^Calculated leader rating/, /^Original/, /^New/, /^Movement/, '']);
  await expect(page.locator('.modal')).not.toContainText(/\d – (Performing|Advancing|Varying)/);
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', {name: 'Export CSV'}).click();
  const csv = await (await downloadPromise).createReadStream();
  const chunks: Buffer[] = [];
  for await (const chunk of csv) chunks.push(Buffer.from(chunk));
  const text = Buffer.concat(chunks).toString('utf8').replace(/^﻿/, '');
  const header = text.split('\r\n')[0];
  expect(header).toContain('"Overall self rating","Calculated leader rating","Original rating"');
  expect(text).not.toMatch(/\d\.\d{3,}/);                                          // at most 2 decimal places
});

async function downloadedPdf(page: Page, label: string) {
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', {name: label}).click();
  const download = await downloadPromise;
  const chunks: Buffer[] = [];
  for await (const chunk of await download.createReadStream()) chunks.push(Buffer.from(chunk));
  return {name: download.suggestedFilename(), bytes: Buffer.concat(chunks)};
}

/** Picks a manager in a searchable manager menu (Manager proxy or Session manager) by typing part of the label. */
async function chooseManager(page: Page, menu: string, search: string) {
  await page.getByRole('button', {name: menu, exact: true}).click();
  await page.getByRole('searchbox', {name: `Search ${menu.toLowerCase()}`}).fill(search);
  await page.getByRole('option').filter({hasText: search}).first().click();
}

/** Applies one value of a field through the standard Filters panel (replacing any earlier filters). */
async function applyFilter(page: Page, field: string, value: string) {
  const chips = page.locator('button.chip').filter({hasText: '✕'});
  if (await chips.count()) await page.getByRole('button', {name: 'Clear all', exact: true}).click();
  await page.getByRole('button', {name: /^Filters/}).click();
  await page.getByRole('button', {name: 'Filter field', exact: true}).click();
  await page.getByRole('searchbox', {name: 'Search filter field'}).fill(field);
  await page.getByRole('option', {name: field, exact: true}).click();
  const choice = page.getByRole('button', {name: value, exact: true, pressed: false});
  if (await choice.count()) await choice.click();
  else await page.getByRole('checkbox', {name: value, exact: true}).check();
  await page.getByRole('button', {name: 'Apply', exact: true}).click();
}

test('FLT-008 OLT is a standard filter offering All, OLT and Not OLT across every view', async ({page}) => {
  await enter(page);
  await expect(page.getByRole('combobox', {name: 'OLT filter'})).toHaveCount(0);   // no standalone control
  await expect(page.locator('.emp-card')).toHaveCount(4);
  await applyFilter(page, 'OLT', 'OLT');
  await expect(page.locator('.emp-card')).toHaveCount(1);                        // fictional OLT member only
  await expect(page.locator('#emp-card-DEMO-A1')).toBeVisible();
  await applyFilter(page, 'OLT', 'Not OLT');
  await expect(page.locator('.emp-card')).toHaveCount(3);
  await expect(page.locator('#emp-card-DEMO-A1')).toHaveCount(0);
  const chip = page.locator('button.chip', {hasText: 'Not OLT'});
  await expect(chip).toBeVisible();                                              // standard active-filter chip
  await page.getByRole('button', {name: 'Dashboard', exact: true}).click();
  await expect(chip).toBeVisible();                                              // same filter in other views
  await chip.click();                                                            // All: remove the OLT filter
  await page.getByRole('button', {name: 'Calibrate', exact: true}).click();
  await expect(page.locator('.emp-card')).toHaveCount(4);
});

test('FLT-009 saved-view Self and Team exclusions keep descendants reachable through the hierarchy', async ({page, request}) => {
  const manager = {Authorization: `Bearer ${await token(request, 'demo-finance-manager')}`};
  const base = '/api/sessions/demo-finance-session/exclusion-choices';
  const choose = (id: string, hide_self: boolean, hide_team: boolean) => request.put(`${base}/${id}`, {headers: manager, data: {hide_self, hide_team}});
  const visible = async () => (await (await request.get('/api/employees?session_id=demo-finance-session&summary=true', {headers: manager})).json())
    .map((e: {employee_id: string}) => e.employee_id).sort();
  try {
    expect((await choose('DEMO-LEAD', false, false)).ok()).toBeTruthy();
    expect(await visible()).toEqual(['DEMO-A1', 'DEMO-A2', 'DEMO-A3', 'DEMO-LEAD']);          // neither: no exclusion
    expect((await choose('DEMO-LEAD', false, true)).ok()).toBeTruthy();
    expect(await visible()).toEqual(['DEMO-A3', 'DEMO-LEAD']);                                 // team only
    expect((await choose('DEMO-LEAD', true, true)).ok()).toBeTruthy();
    expect(await visible()).toEqual(['DEMO-A3']);                                              // both
    expect((await choose('DEMO-A1', true, false)).ok()).toBeTruthy();                          // overlapping rule
    expect((await choose('DEMO-LEAD', true, false)).ok()).toBeTruthy();                        // self only
    expect(await visible()).toEqual(['DEMO-A2', 'DEMO-A3']);                                   // A1 still hidden by its own rule
    expect((await request.delete(`${base}/DEMO-A1`, {headers: manager})).ok()).toBeTruthy();
    expect(await visible()).toEqual(['DEMO-A1', 'DEMO-A2', 'DEMO-A3']);
    const rows = await (await request.get('/api/employees?session_id=demo-finance-session&summary=true', {headers: manager})).json();
    const drew = rows.find((e: {employee_id: string}) => e.employee_id === 'DEMO-A1');
    expect(drew).toMatchObject({manager_employee_id: 'DEMO-LEAD', reports_to: 'Casey Fiction', ancestor_ids: ['DEMO-LEAD', 'DEMO-FIN']});
    expect((await request.get('/api/employees/DEMO-LEAD?session_id=demo-finance-session', {headers: manager})).status()).toBe(404);

    // In the browser: the saved view, the manager proxy and Manager plus descendants all keep Casey's reports.
    await enter(page);
    await page.getByRole('navigation', {name: 'Primary'}).getByRole('button', {name: 'View settings', exact: true}).click();
    await page.getByRole('combobox', {name: 'Team or session'}).selectOption({label: 'Finance — synthetic calibration'});
    await chooseManager(page, 'Manager proxy', 'DEMO-FIN');                                   // the manager-proxy path
    await page.getByRole('button', {name: 'Open calibration', exact: true}).first().click();
    await expect(page.locator('#emp-card-DEMO-A1')).toBeVisible();
    await expect(page.locator('#emp-card-DEMO-LEAD')).toHaveCount(0);
    await expect(page.locator('.emp-card')).toHaveCount(3);                                    // A1, A2 under hidden Casey, and A3
    await applyFilter(page, 'Manager plus descendants', 'Casey Fiction');
    await expect(page.locator('.emp-card')).toHaveCount(2);
    await expect(page.locator('#emp-card-DEMO-A2')).toBeVisible();
  } finally {
    await request.delete(`${base}/DEMO-LEAD`, {headers: manager});
    await request.delete(`${base}/DEMO-A1`, {headers: manager});
  }
});

test('DASH-005 Dashboard shows PDP completion with reconciled distribution counts and name lists', async ({page}) => {
  await enter(page);
  await page.getByRole('button', {name: 'Dashboard', exact: true}).click();
  const card = page.getByLabel('PDP completion status');
  await expect(card).toBeVisible();
  await expect(card.getByTestId('completion-denominator')).toContainText('Of 4 employees in this view');
  await expect(card).toContainText('Self rating complete');
  await expect(card).toContainText('Official overall rating complete');
  await expect(card).toContainText('Each person is counted once');
  await expect(card).toContainText(/In the distribution \+ excluded = 4 of 4\./);
  await expect(card.locator('.completion-names')).toHaveCount(0);                            // collapsed initially
  await card.getByRole('button', {name: /in the distribution$/}).click();
  await card.getByLabel('People in the distribution').locator('.list-row', {hasText: 'Drew Example'}).click();
  await expect(card.locator('.dash-list-expand')).toContainText('Overall commentary');      // the Dashboard's usual employee row
  await expect(page.locator('button.chip').filter({hasText: '✕'})).toHaveCount(0);            // no filters were added
});

test('FLT-010 HR partners choose any manager inside their authorised trees, and only there', async ({page, request}) => {
  const hr = {Authorization: `Bearer ${await token(request, 'demo-hr-partner')}`};
  const teams = await (await request.get('/api/teams', {headers: hr})).json();
  expect(teams.map((t: {employee_id: string}) => t.employee_id).sort()).toEqual(['DEMO-FIN', 'DEMO-LEAD']);   // root and a descendant manager
  expect((await request.post('/api/sessions', {headers: hr, data: {name: 'Outside', manager_employee_id: 'DEMO-MEM'}})).status()).toBe(403);
  const created = await request.post('/api/sessions', {headers: hr, data: {name: 'Casey team (synthetic)', manager_employee_id: 'DEMO-LEAD'}});
  expect(created.status()).toBe(201);
  const session = await created.json();
  try {
    const rows = await (await request.get(`/api/employees?session_id=${session.id}&summary=true`, {headers: hr})).json();
    expect(rows.map((e: {employee_id: string}) => e.employee_id).sort()).toEqual(['DEMO-A1', 'DEMO-A2']);
    await enter(page, 'Harper Demo');
    await page.getByRole('navigation', {name: 'Primary'}).getByRole('button', {name: 'View settings', exact: true}).click();
    await chooseManager(page, 'Manager proxy', 'Casey Fiction');
    await page.getByRole('button', {name: 'Open calibration', exact: true}).first().click();
    await expect(page.locator('.emp-card')).toHaveCount(2);                                   // Casey's team only
    await expect(page.locator('#emp-card-DEMO-A3')).toHaveCount(0);
    await expect(page.locator('#emp-card-DEMO-HR')).toHaveCount(0);                            // never their own record
  } finally {
    expect((await request.delete(`/api/sessions/${session.id}`, {headers: hr})).ok()).toBeTruthy();
  }
});

test('REP-006 Curve and complete Dashboard PDFs download for the current view and filters', async ({page}) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await enter(page);
  await applyFilter(page, 'OLT', 'Not OLT');
  await page.getByRole('button', {name: 'Curve', exact: true}).click();
  const curve = await downloadedPdf(page, 'Download Curve PDF');
  expect(curve.name).toMatch(/^CPA-calibration-curve-\d{4}-\d{2}-\d{2}\.pdf$/);
  expect(curve.bytes.subarray(0, 5).toString()).toBe('%PDF-');
  expect(curve.bytes.includes(Buffer.from('/Subtype /Image'))).toBe(true);       // the chart was drawn, not left out
  await page.getByRole('button', {name: 'Dashboard', exact: true}).click();
  await page.getByRole('button', {name: 'Movement', exact: true}).click();        // any tab: the PDF covers all three
  const dashboard = await downloadedPdf(page, 'Download Dashboard PDF');
  expect(dashboard.name).toMatch(/^CPA-calibration-dashboard-\d{4}-\d{2}-\d{2}\.pdf$/);
  expect(dashboard.bytes.subarray(0, 5).toString()).toBe('%PDF-');
  expect((dashboard.bytes.toString('latin1').match(/\/Type \/Page[^s]/g) || []).length).toBeGreaterThanOrEqual(3);   // Overview, Movement, Performers
  await expect(page.getByRole('alert')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('AUTH-014 a locked manager can view and export but cannot change calibrations', async ({page, request}) => {
  const admin = {Authorization: `Bearer ${await token(request, 'demo-administrator')}`};
  const setLock = (locked: boolean) => request.put('/api/admin/users/demo-finance-manager/calibration-lock', {headers: admin, data: {locked}});
  expect((await setLock(true)).ok()).toBeTruthy();
  try {
    const manager = {Authorization: `Bearer ${await token(request, 'demo-finance-manager')}`};
    const refused = await request.patch('/api/employees/DEMO-A2/calibration', {headers: manager, data: {calibrated_rating: 1, rationale: 'Should be refused'}});
    expect(refused.status()).toBe(403);
    expect((await request.post('/api/employees/DEMO-A2/revert', {headers: manager})).status()).toBe(403);
    expect((await request.put('/api/employees/DEMO-A2/eligibility', {headers: manager, data: {excluded: true, reason: 'Other'}})).status()).toBe(403);
    await enter(page);
    await expect(page.getByText('Your calibration access is locked by an administrator', {exact: false})).toBeVisible();
    await expect(page.locator('.emp-card')).toHaveCount(4);                           // still sees the authorised team
    await page.getByTitle('View all moderation changes').click();                     // exports stay available
    await expect(page.getByRole('button', {name: 'Export CSV'})).toBeEnabled();
  } finally {
    expect((await setLock(false)).ok()).toBeTruthy();
  }
  const manager = {Authorization: `Bearer ${await token(request, 'demo-finance-manager')}`};
  expect((await (await request.get('/api/employees/DEMO-A2', {headers: manager})).json()).can_calibrate).toBe(true);
});

test('AUTH-015 administrators lock and unlock calibration in Configure and Lock access', async ({page, request}) => {
  const admin = {Authorization: `Bearer ${await token(request, 'demo-administrator')}`};
  const before = await (await request.get('/api/admin/users', {headers: admin})).json();
  try {
    await enter(page, 'Administrator');
    await page.getByRole('button', {name: 'Configure', exact: true}).click();
    await page.getByRole('button', {name: /^Lock access/}).click();
    const screen = page.getByRole('region', {name: 'Lock access'});
    await expect(screen.getByTestId('lock-summary')).toContainText('0 locked');                // nobody locked by default
    await expect(screen.getByTestId('lock-row-DEMO-CEO')).toContainText('No Entra identity mapping');
    await expect(screen.getByRole('checkbox', {name: /^Calibration locked: Alex Sample/})).toBeDisabled();
    await screen.getByRole('searchbox', {name: 'Search managers by name or employee ID'}).fill('DEMO-FIN');
    const lock = screen.getByRole('checkbox', {name: 'Calibration locked: Avery Sample (DEMO-FIN)'});
    await lock.check();
    await expect(screen.getByRole('status').filter({hasText: 'is locked: view-only for calibration'})).toBeVisible();
    const manager = {Authorization: `Bearer ${await token(request, 'demo-finance-manager')}`};
    expect((await request.patch('/api/employees/DEMO-A2/calibration', {headers: manager, data: {calibrated_rating: 1}})).status()).toBe(403);
    await lock.uncheck();
    await expect(screen.getByRole('status').filter({hasText: 'is unlocked'})).toBeVisible();
    // Selecting a row changes nothing until Lock selected.
    await screen.getByRole('searchbox', {name: 'Search managers by name or employee ID'}).fill('');
    await screen.getByRole('checkbox', {name: 'Select Blake Example (DEMO-MEM)'}).check();
    await expect(screen.getByText('1 selected')).toBeVisible();
    expect((await (await request.get('/api/admin/calibration-locks?q=DEMO-MEM', {headers: admin})).json()).rows[0].calibration_locked).toBe(false);
    await screen.getByRole('button', {name: 'Lock selected', exact: true}).click();
    await expect(screen.getByRole('status').filter({hasText: '1 person locked.'})).toBeVisible();
    await screen.getByRole('button', {name: 'Lock all managers…'}).click();
    const confirm = screen.getByRole('alertdialog', {name: 'Confirm Lock all managers'});
    await expect(confirm).toContainText('across the whole organisation');
    await confirm.getByRole('button', {name: 'Cancel'}).click();                               // nothing locked without confirmation
    await expect(screen.getByTestId('lock-summary')).toContainText('1 locked');
  } finally {
    const unlock = await request.post('/api/admin/calibration-locks/bulk', {headers: admin, data: {employee_ids: ['DEMO-FIN', 'DEMO-MEM', 'DEMO-HR'], locked: false}});
    expect(unlock.ok()).toBeTruthy();
  }
  const after = await (await request.get('/api/admin/users', {headers: admin})).json();
  expect(after.length).toBe(before.length);                                                    // no accounts created
});

test('AUTH-013 administrators remove redundant deactivated account records', async ({request}) => {
  // Last case in this file: it removes the fictional second-manager persona from the disposable fixture.
  const admin = {Authorization: `Bearer ${await token(request, 'demo-administrator')}`};
  const id = 'demo-member-manager';
  const remove = (confirmation: string) => request.post(`/api/admin/users/${id}/remove`, {headers: admin, data: {confirmation}});
  expect((await remove('REMOVE')).status()).toBe(409);                                 // active accounts are deactivated first
  expect((await request.patch(`/api/admin/users/${id}`, {headers: admin, data: {active: false}})).ok()).toBeTruthy();
  expect((await remove('remove')).status()).toBe(422);                                 // exact typed confirmation
  const manager = {Authorization: `Bearer ${await token(request, 'demo-finance-manager')}`};
  expect((await request.post(`/api/admin/users/${id}/remove`, {headers: manager, data: {confirmation: 'REMOVE'}})).status()).toBe(403);
  const removed = await remove('REMOVE');
  expect(removed.ok()).toBeTruthy();
  expect(await removed.json()).toEqual({id, regains_default_access: false});
  const accounts = await (await request.get('/api/admin/users', {headers: admin})).json();
  expect(accounts.map((a: {id: string}) => a.id)).not.toContain(id);
});

// Destructive cases run last, against the disposable fixture only (scripts/run_e2e.py).
test('RESET-001 clear calibration previews exact counts and needs CLEAR from an administrator', async ({request}) => {
  const admin = {Authorization: `Bearer ${await token(request, 'demo-administrator')}`};
  const manager = {Authorization: `Bearer ${await token(request, 'demo-finance-manager')}`};
  expect((await request.get('/api/admin/data/clear-calibrations/preview', {headers: manager})).status()).toBe(403);
  const moderated = await request.patch('/api/employees/DEMO-A3/calibration', {headers: manager, data: {calibrated_rating: 5, rationale: 'Disposable QA rationale'}});
  expect(moderated.ok()).toBeTruthy();
  const preview = await (await request.get('/api/admin/data/clear-calibrations/preview', {headers: admin})).json();
  expect(preview.scope).toBe('all_review_years');
  expect(preview.counts.records_restored).toBeGreaterThanOrEqual(1);
  expect((await request.post('/api/admin/data/clear-calibrations', {headers: admin, data: {confirmation: 'RESET', token: preview.token}})).status()).toBe(422);
  expect((await (await request.get('/api/employees/DEMO-A3', {headers: manager})).json()).rationale).toBe('Disposable QA rationale');
});

test('RESET-002 clear calibration restores source ratings and keeps evidence', async ({request}) => {
  const admin = {Authorization: `Bearer ${await token(request, 'demo-administrator')}`};
  const preview = await (await request.get('/api/admin/data/clear-calibrations/preview', {headers: admin})).json();
  const cleared = await request.post('/api/admin/data/clear-calibrations', {headers: admin, data: {confirmation: 'CLEAR', token: preview.token}});
  expect(cleared.ok()).toBeTruthy();
  const employees = await (await request.get('/api/employees', {headers: admin})).json();
  expect(employees.length).toBeGreaterThan(0);                                      // evidence kept
  for (const e of employees) {
    expect(e.rationale).toBe('');
    expect(e.rating_overall_calibrated).toBe(e.rating_overall_current);
  }
  expect((await (await request.get('/api/admin/data/clear-calibrations/preview', {headers: admin})).json()).counts.records_restored).toBe(0);
});

test('RESET-003 reset data removes imported data and keeps accounts', async ({request}) => {
  const admin = {Authorization: `Bearer ${await token(request, 'demo-administrator')}`};
  const before = await (await request.get('/api/admin/users', {headers: admin})).json();
  const preview = await (await request.get('/api/admin/data/reset/preview', {headers: admin})).json();
  expect(preview.deletes['Employee records (including inactive)']).toBeGreaterThan(0);
  expect((await request.post('/api/admin/data/reset', {headers: admin, data: {confirmation: 'RESET', token: '0'.repeat(64)}})).status()).toBe(409);
  const reset = await request.post('/api/admin/data/reset', {headers: admin, data: {confirmation: 'RESET', token: preview.token}});
  expect(reset.ok()).toBeTruthy();
  expect(await (await request.get('/api/employees', {headers: admin})).json()).toEqual([]);
  const after = await (await request.get('/api/admin/users', {headers: admin})).json();
  expect(after.map((a: {id: string; role: string}) => [a.id, a.role]).sort()).toEqual(before.map((a: {id: string; role: string}) => [a.id, a.role]).sort());
});
