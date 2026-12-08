import {defineConfig, devices} from '@playwright/test';
import {existsSync} from 'node:fs';
import path from 'node:path';

const localPython = path.resolve('..', '.venv', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python');
const python = process.env.E2E_PYTHON || (existsSync(localPython) ? localPython : process.platform === 'win32' ? 'python' : 'python3');

export default defineConfig({
  testDir: './e2e', fullyParallel: false, workers: 1, retries: 0,
  timeout: 45_000, expect: {timeout: 10_000},
  reporter: [['list'], ['html', {open: 'never'}], ['junit', {outputFile: 'test-results/results.xml'}]],
  use: {baseURL: 'http://127.0.0.1:8022', trace: 'retain-on-failure', screenshot: 'only-on-failure'},
  // PLAYWRIGHT_CHANNEL=chrome|msedge uses an installed browser instead of Playwright's download,
  // for networks that block cdn.playwright.dev (CPA private runners, corporate laptops).
  projects: [{name: 'chromium', use: {...devices['Desktop Chrome'], channel: process.env.PLAYWRIGHT_CHANNEL || undefined}}],
  webServer: {
    command: `"${python}" ../scripts/run_e2e.py`,
    url: 'http://127.0.0.1:8022/__e2e__/ready',
    reuseExistingServer: false, timeout: 60_000,
  },
});
