import {readFileSync, readdirSync, writeFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {createRequire} from 'node:module';
const require = createRequire(new URL('../frontend/package.json', import.meta.url));
const {generateMessages} = await import(pathToFileURL(require.resolve('@cucumber/gherkin')).href);
const {IdGenerator, SourceMediaType} = await import(pathToFileURL(require.resolve('@cucumber/messages')).href);
const directory = new URL('../tests/acceptance/features/', import.meta.url);
const ids = new Set();
const rows = [];
for (const file of readdirSync(directory).filter(f => f.endsWith('.feature')).sort()) {
  const text = readFileSync(new URL(file, directory), 'utf8');
  const envelopes = generateMessages(text, file, SourceMediaType.TEXT_X_CUCUMBER_GHERKIN_PLAIN, {
    newId: IdGenerator.incrementing(), includeSource: false, includeGherkinDocument: true, includePickles: true,
  });
  const errors = envelopes.filter(e => e.parseError);
  if (errors.length) throw new Error(`${file}: ${JSON.stringify(errors)}`);
  const document = envelopes.find(e => e.gherkinDocument)?.gherkinDocument;
  for (const child of document?.feature?.children || []) {
    const scenario = child.scenario;
    if (!scenario) continue;
    const match = /^([A-Z]+-\d{3})\s+(.+)$/.exec(scenario.name);
    if (!match || ids.has(match[1])) throw new Error(`Missing/duplicate case ID: ${scenario.name}`);
    ids.add(match[1]);
    if (scenario.steps.length < 3) throw new Error(`Insufficient acceptance steps: ${scenario.name}`);
    const tags = [...(document.feature.tags || []), ...(scenario.tags || [])].map(t => t.name);
    if (!tags.some(t => ['@P0', '@P1', '@P2'].includes(t))) throw new Error(`Missing priority: ${scenario.name}`);
    if (!tags.some(t => ['@manual', '@automated'].includes(t))) throw new Error(`Missing execution mode: ${scenario.name}`);
    rows.push({id: match[1], name: match[2], file, tags: tags.join(' ')});
  }
}
const automated = rows.filter(r => r.tags.includes('@automated'));
const spec = readFileSync(new URL('../frontend/e2e/acceptance.spec.ts', import.meta.url), 'utf8');
for (const row of automated) if (!spec.includes(`'${row.id} `)) throw new Error(`No Playwright case for ${row.id}`);
const table = ['# Acceptance case register', '', 'Generated from the Gherkin scenarios. Execution results are recorded separately; listing a case does not mean it passed.', '', '| ID | User outcome | Priority / mode / gate | Scenario file |', '| --- | --- | --- | --- |', ...rows.map(r => `| ${r.id} | ${r.name} | ${r.tags} | [Feature](features/${r.file}) |`), ''].join('\n');
const register = new URL('../tests/acceptance/CASE_REGISTER.md', import.meta.url);
if (process.argv.includes('--write')) writeFileSync(register, table);
else if (readFileSync(register, 'utf8').replaceAll('\r\n', '\n') !== table) throw new Error('Case register is stale. Run npm run test:acceptance -- --write');
console.log(`Validated ${rows.length} scenarios; ${automated.length} mapped to Playwright. Other scenarios remain manual acceptance tests.`);
