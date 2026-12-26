#!/usr/bin/env node
// RGNV harness: proves the tests can fail, and fail for the reason they claim.
//
// Each file in rgnv/breaks/<suite>/*.patch is a small change to production code (never to a test)
// that makes one claimed fact false. Its header names the claim, the arm, the suite, and, written
// before it was ever run, the exact tests that must fail ("kill:" lines). For every break this
// script applies the patch, runs the suite, compares the failing tests with the prediction, then
// reverses the patch and checks the working tree is back to the commit.
//
//   node rgnv/run.mjs                      every suite, 3 runs per stage
//   node rgnv/run.mjs --suite backend-unit --runs 1
//   node rgnv/run.mjs --break close-room-no-owner-check
//
// Order: harness self-check (a deliberately wrong prediction must be reported as a mismatch),
// baseline (must be green), then per break: mutant runs, reverse, restored runs (must be green).
// Exit 0 only if every stage came out as required. Words follow the rgnv vocabulary: assertions
// pass/fail, runs are green/red, mutants are killed/survived/non-viable, kills are exact or not.

import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const out = join(root, "rgnv/out");
const jestOf = (dir) => join(root, dir, "node_modules/.bin/jest");

/** How each suite is run. `prepare` runs before every run (the browser test needs a fresh build). */
const SUITES = {
  "backend-unit": { cwd: "backend", args: [], limitMs: 60_000 },
  "backend-integration": { cwd: "backend", args: ["--config", "test/jest-e2e.json"], limitMs: 60_000 },
  "frontend-unit": { cwd: "frontend", args: ["--selectProjects", "unit"], esm: true, limitMs: 60_000 },
  browser: {
    limitMs: 240_000,
    cwd: "frontend",
    args: ["--selectProjects", "e2e", "--runInBand"],
    esm: true,
    prepare: { cwd: "backend", cmd: join(root, "backend/node_modules/.bin/nest"), args: ["build"] },
  },
};

// ---------- arguments ----------
const argv = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = argv.indexOf(`--${name}`);
  return i === -1 ? fallback : argv[i + 1];
};
const RUNS = Number(opt("runs", 3));
const onlySuite = opt("suite", null);
const onlyBreak = opt("break", null);
/** A run longer than this is a hang (Stryker's "timeout"), not a result. */
const RUN_LIMIT_MS = Number(opt("limit", 0)) * 1000 || undefined;

// ---------- breaks ----------
/** Header lines are `key: value` before the first `diff --git`; git apply skips them. */
function loadBreak(file) {
  const text = readFileSync(file, "utf8");
  const header = text.slice(0, text.indexOf("diff --git"));
  const meta = { file, name: file.split("/").pop().replace(/\.patch$/, ""), kill: [], message: [] };
  for (const line of header.split("\n")) {
    const m = line.match(/^([a-z-]+):\s?(.*)$/);
    if (!m) continue;
    const [, key, value] = m;
    if (key === "kill") meta.kill.push(value.trim());
    else if (key === "expect-message") meta.message.push(value);
    else meta[key] = value.trim();
  }
  for (const k of ["claim", "arm", "suite", "break"])
    if (!meta[k]) throw new Error(`${relative(root, file)}: header lacks "${k}:"`);
  if (!SUITES[meta.suite]) throw new Error(`${relative(root, file)}: unknown suite ${meta.suite}`);
  if (meta.arm === "neutral" ? meta.kill.length : !meta.kill.length)
    throw new Error(`${relative(root, file)}: a ${meta.arm} break must ${meta.arm === "neutral" ? "predict no kills" : "predict its kill set"}`);
  return meta;
}

const breaks = readdirSync(join(root, "rgnv/breaks"))
  .flatMap((suite) =>
    readdirSync(join(root, "rgnv/breaks", suite))
      .filter((f) => f.endsWith(".patch"))
      .map((f) => loadBreak(join(root, "rgnv/breaks", suite, f))),
  )
  .filter((b) => (!onlySuite || b.suite === onlySuite) && (!onlyBreak || b.name === onlyBreak));
if (!breaks.length) throw new Error("no breaks selected");
const suites = [...new Set(breaks.map((b) => b.suite))];

// ---------- git ----------
const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8" });
const treeState = () => git("status", "--porcelain");
/** The break currently applied, so an interrupted run can put the code back. */
let applied = null;
const apply = (b, reverse = false) => {
  const flags = reverse ? ["--reverse"] : [];
  git("apply", "--check", ...flags, b.file);
  git("apply", ...flags, b.file);
  applied = reverse ? null : b;
};
// Interrupted (Ctrl-C, kill): stop the running suite, reverse the applied break, exit. Suites run
// asynchronously so this happens at once, not after the run.
for (const signal of ["SIGINT", "SIGTERM"])
  process.on(signal, () => {
    current?.kill("SIGKILL");
    if (applied) {
      const name = applied.name;
      try {
        apply(applied, true);
        console.error(`interrupted: reversed ${name}`);
      } catch (e) {
        console.error(`interrupted, and could not reverse the applied break: ${e.message}`);
      }
    }
    process.exit(130);
  });

// ---------- one run ----------
let runCounter = 0;
/** The suite process running now, so an interrupt can stop it. */
let current = null;

/** Runs a command to the end (or its time limit) without blocking, so signals are handled at once. */
function exec(cmd, args, { cwd, env, limit }) {
  return new Promise((resolve) => {
    const child = spawn(cmd, args, { cwd, env, stdio: ["ignore", "ignore", "ignore"] });
    current = child;
    let timedOut = false;
    const timer = limit ? setTimeout(() => ((timedOut = true), child.kill("SIGKILL")), limit) : null;
    child.on("exit", (status) => {
      if (timer) clearTimeout(timer);
      current = null;
      resolve({ status, timedOut });
    });
  });
}
/** Runs a suite once; returns failing test names and whether the run measured anything. */
async function runSuite(name) {
  const suite = SUITES[name];
  if (suite.prepare) {
    const p = await exec(suite.prepare.cmd, suite.prepare.args, { cwd: join(root, suite.prepare.cwd), env: process.env });
    if (p.status !== 0) return { valid: false, reason: "exception: prepare failed", nonViable: true, failed: new Set(), messages: "" };
  }
  const file = join(out, `run-${++runCounter}.json`);
  rmSync(file, { force: true });
  const env = { ...process.env, ...(suite.esm ? { NODE_OPTIONS: "--experimental-vm-modules" } : {}) };
  const started = Date.now();
  const limit = RUN_LIMIT_MS ?? suite.limitMs;
  const proc = await exec(jestOf(suite.cwd), [...suite.args, "--silent", "--json", `--outputFile=${file}`], {
    cwd: join(root, suite.cwd),
    env,
    limit,
  });
  if (proc.timedOut) return { valid: true, timeout: true, failed: new Set(), messages: "", seconds: limit / 1000 };
  const seconds = Math.round((Date.now() - started) / 100) / 10;
  if (!existsSync(file)) return { valid: false, reason: "exception: no jest report", failed: new Set(), messages: "" };
  const report = JSON.parse(readFileSync(file, "utf8"));
  const failed = new Set();
  let messages = "";
  let execErrors = 0;
  for (const t of report.testResults) {
    if (t.assertionResults.length === 0 && t.status === "failed") execErrors++; // did not load
    for (const a of t.assertionResults)
      if (a.status === "failed") {
        failed.add(a.fullName);
        messages += a.failureMessages.join("\n");
      }
  }
  if (execErrors) return { seconds, valid: true, nonViable: true, failed, messages: messages + report.testResults.map((t) => t.message).join("\n"), total: report.numTotalTests };
  if (report.numTotalTests === 0) return { valid: false, reason: "zero-tests", failed, messages };
  if (report.numFailedTests !== failed.size) return { valid: false, reason: "count-mismatch", failed, messages };
  return { valid: true, failed, messages, total: report.numTotalTests, seconds };
}

/** Compares a mutant run with its prediction (axes F and G). */
function classify(run, b) {
  if (!run.valid) return `invalid:${run.reason}`;
  if (run.timeout) return "timeout";
  if (run.nonViable) return "non-viable";
  if (run.failed.size === 0) return "survived";
  const missing = b.kill.filter((k) => !run.failed.has(k));
  const extra = [...run.failed].filter((k) => !b.kill.includes(k));
  const badMessage = b.message.filter((m) => !run.messages.includes(m));
  if (!missing.length && !extra.length && !badMessage.length) return "killed exact";
  return [
    "killed",
    missing.length && `missing:${missing.map((m) => JSON.stringify(m)).join(",")}`,
    extra.length && `extra:${extra.map((m) => JSON.stringify(m)).join(",")}`,
    badMessage.length && `wrong-reason:${badMessage.map((m) => JSON.stringify(m)).join(",")}`,
  ].filter(Boolean).join(" ");
}

// ---------- the cycle ----------
mkdirSync(out, { recursive: true });
const sha = git("rev-parse", "--short", "HEAD").trim();
const branch = git("rev-parse", "--abbrev-ref", "HEAD").trim();
const date = new Date().toISOString().slice(0, 10);
const startTree = treeState();
const log = [];
const logFile = join(out, "report.txt");
writeFileSync(logFile, "");
const say = (s) => {
  console.log(s);
  log.push(s);
  writeFileSync(logFile, log.join("\n") + "\n");
};
let ok = true;
const fail = (s) => {
  ok = false;
  say(`  ✗ ${s}`);
};

say(`RGNV ${branch}@${sha} ${date} · node ${process.version} · ${RUNS} run(s) per stage · ${breaks.length} breaks in ${suites.join(", ")}`);
if (startTree !== "") {
  say("invalid:tree-dirty: commit or stash first, so every restore can be checked against the commit");
  process.exit(2);
}

// Harness self-check: the cheapest selected break, with a prediction known to be wrong.
const probe = breaks.find((b) => b.arm !== "neutral") ?? breaks[0];
apply(probe);
const probeRun = await runSuite(probe.suite);
apply(probe, true);
const probeResult = classify(probeRun, { ...probe, kill: ["__deliberately wrong prediction__"], message: [] });
if (treeState() !== startTree) {
  say(`invalid:tree-dirty after the self-check:\n${treeState()}`);
  process.exit(2);
}
if (probeResult === "killed exact" || !probeRun.valid || probeRun.timeout || probeRun.nonViable) {
  say(`invalid:guard-probe-undetected (${probeResult})`);
  process.exit(2);
}
say(`harness self-check: wrong prediction on mutant:${probe.name} reported as "${probeResult.slice(0, 60)}…" → harness valid`);

// Baselines.
const baselineNames = {};
for (const s of suites) {
  let green = 0;
  for (let i = 0; i < RUNS; i++) {
    const r = await runSuite(s);
    if (r.valid && !r.nonViable && r.failed.size === 0) green++;
    else fail(`baseline ${s} run ${i + 1}: ${r.valid ? [...r.failed].join("; ") : r.reason}`);
    baselineNames[s] = r.total;
  }
  say(`baseline ${s}: green ${green}/${RUNS} (${baselineNames[s]} tests)`);
}

// Mutants.
const results = [];
for (const b of breaks) {
  const outcomes = [];
  const failedSets = [];
  try {
    apply(b);
  } catch (e) {
    fail(`mutant:${b.name} does not apply: ${String(e.message).split("\n")[0]}`);
    continue;
  }
  for (let i = 0; i < RUNS; i++) {
    const r = await runSuite(b.suite);
    outcomes.push(classify(r, b));
    failedSets.push(r.failed);
    say(`    mutant:${b.name} run ${i + 1}: ${outcomes.at(-1).slice(0, 100)} (${r.seconds}s)`);
  }
  apply(b, true);
  const clean = treeState() === startTree;
  let restoredGreen = 0;
  for (let i = 0; i < RUNS; i++) {
    const r = await runSuite(b.suite);
    if (r.valid && !r.nonViable && r.failed.size === 0) restoredGreen++;
  }
  const expected = b.arm === "neutral" ? "survived" : "killed exact";
  const same = outcomes.every((o) => o === outcomes[0]);
  const stable = same ? `${outcomes.filter((o) => o === expected).length}/${RUNS}` : `flaky`;
  const good = same && outcomes[0] === expected && clean && restoredGreen === RUNS;
  if (!good) ok = false;
  results.push({ b, outcomes, failed: failedSets[0], clean, restoredGreen });
  say(
    `${good ? "✓" : "✗"} ${b.claim} [${b.arm}] | mutant:${b.name} ${same ? outcomes[0] : outcomes.join(" / ")} ${stable}` +
      ` | restored ${clean ? "clean" : "TREE-DIRTY"}, green ${restoredGreen}/${RUNS}`,
  );
}

// Kill matrix per suite: rows are tests some break reaches, columns are breaks.
// k = predicted and failed, K! = failed but not predicted, m! = predicted but passed.
for (const s of suites) {
  const rs = results.filter((r) => r.b.suite === s && r.b.arm !== "neutral");
  const rows = [...new Set(rs.flatMap((r) => [...r.b.kill, ...r.failed]))].sort();
  if (!rows.length) continue;
  const w = Math.min(70, Math.max(...rows.map((r) => r.length)));
  say(`\nkill matrix: ${s}`);
  rs.forEach((r, i) => say(`  [${i + 1}] ${r.b.name}`));
  say(`  ${"test".padEnd(w)} | ${rs.map((_, i) => String(i + 1).padEnd(2)).join(" ")}`);
  for (const row of rows)
    say(
      `  ${row.slice(0, w).padEnd(w)} | ${rs
        .map((r) => {
          const pred = r.b.kill.includes(row);
          const hit = r.failed.has(row);
          return (pred && hit ? "k" : hit ? "K!" : pred ? "m!" : ".").padEnd(2);
        })
        .join(" ")}`,
    );
}

say(`\n${ok ? "RUN-RGNV" : "NOT RGNV"} ${branch}@${sha} ${date}`);
process.exit(ok ? 0 : 1);
