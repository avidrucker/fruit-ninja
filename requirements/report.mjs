#!/usr/bin/env node
// Prints every requirement test with its state, as a table. A requirement test is any test whose name starts
// with "REQ ". Run from the repository root, after installing both halves:
//
//   node requirements/report.mjs
//
// States:
//   MET        the test passes.
//   GAP        the test states wanted behavior that does not hold yet, and fails as expected.
//   UNDEFINED  the requirement is named but not defined well enough to test; the name says what is missing.
//   NOW MET    a test marked as a gap passes. Remove its gap marker. (The command exits with an error.)
//   BROKEN     a test that should pass fails. (The command exits with an error.)
//
// On GitHub the same table is also written to the run's summary page.
import { execFileSync } from 'node:child_process';
import { appendFileSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = mkdtempSync(join(tmpdir(), 'requirements-'));

// Where requirement tests live: a label, the folder to run in, and the Jest arguments that select them.
const suites = [
  { level: 'backend unit', cwd: 'backend', args: ['src/requirements.spec.ts'] },
  { level: 'backend, real sockets', cwd: 'backend', args: ['--config', 'test/jest-e2e.json', 'test/requirements.e2e-spec.ts'] },
  // All the front end's unit tests run (half a second); only those named "REQ ..." are listed.
  { level: 'front end unit', cwd: 'frontend', args: ['--selectProjects', 'unit'], esm: true },
];

const rows = [];
for (const [i, suite] of suites.entries()) {
  const file = join(out, `${i}.json`);
  try {
    execFileSync('./node_modules/.bin/jest', [...suite.args, '--silent', '--json', `--outputFile=${file}`], {
      cwd: join(root, suite.cwd),
      stdio: 'ignore',
      env: { ...process.env, ...(suite.esm ? { NODE_OPTIONS: '--experimental-vm-modules' } : {}) },
    });
  } catch {
    // Jest exits with an error when a test fails; the JSON file still says which.
  }
  let results;
  try {
    results = JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    rows.push({ name: `(the ${suite.level} requirement tests did not run)`, state: 'BROKEN', level: suite.level });
    continue;
  }
  for (const testFile of results.testResults) {
    if (testFile.assertionResults.length === 0) {
      rows.push({ name: `(${testFile.name} did not run: ${String(testFile.message).split('\n')[0]})`, state: 'BROKEN', level: suite.level });
    }
    for (const t of testFile.assertionResults) {
      if (!t.title.startsWith('REQ ')) continue;
      const isGap = t.title.endsWith('[GAP]');
      const undefinedMatch = t.title.match(/ \[UNDEFINED: (.*)\]$/);
      const name = t.title.replace(/^REQ /, '').replace(/ \[GAP\]$/, '').replace(/ \[UNDEFINED: .*\]$/, '');
      let state;
      if (undefinedMatch) state = 'UNDEFINED';
      else if (isGap) state = t.status === 'passed' ? 'GAP' : 'NOW MET';
      else state = t.status === 'passed' ? 'MET' : 'BROKEN';
      rows.push({ name, state, level: suite.level, note: undefinedMatch?.[1] ?? '' });
    }
  }
}

const order = ['BROKEN', 'NOW MET', 'GAP', 'UNDEFINED', 'MET'];
rows.sort((a, b) => order.indexOf(a.state) - order.indexOf(b.state) || a.name.localeCompare(b.name, 'en', { numeric: true }));
const count = (state) => rows.filter((r) => r.state === state).length;

const lines = [
  `## Requirements: ${count('MET')} met, ${count('GAP')} gaps, ${count('UNDEFINED')} undefined` +
    (count('BROKEN') + count('NOW MET') ? `, ${count('BROKEN')} broken, ${count('NOW MET')} now met` : ''),
  '',
  '| State | Requirement | Tested at | Note |',
  '|---|---|---|---|',
  ...rows.map((r) => `| ${r.state} | ${r.name} | ${r.level} | ${r.note ?? ''} |`),
  '',
];
const report = lines.join('\n');
console.log(report);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, report + '\n');
process.exit(count('BROKEN') + count('NOW MET') > 0 ? 1 : 0);
