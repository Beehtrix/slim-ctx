import test from 'node:test';
import assert from 'node:assert/strict';
import { compressOutput } from '../src/compressor.js';

const covered = Array.from({length:6}, (_, i) => `module/pass_${i}.py                 40      0   100%`);
const heading = 'Name                   Stmts   Miss  Cover   Missing';
const divider = '----------------------------------------------------';
const rounded = 'module/PASSED.py               1000      1   100%   997';
const total = 'TOTAL                          1240      1   100%';
const plainTable = [heading, divider, ...covered, rounded, divider, total].join('\n');

test('coverage.py folds full statement coverage without losing filenames or rounded misses', () => {
  const trailing = 'unrelated PASSED diagnostic';
  const got = compressOutput(plainTable + '\n' + trailing);
  assert.equal(got.format, 'pytest');
  assert.match(got.output, /6 fully covered module rows folded:/);
  for (const [i,line] of covered.entries()) { assert.ok(got.output.includes(`module/pass_${i}.py`)); assert.ok(!got.output.includes(line)); }
  for (const line of [heading,rounded,total,trailing]) assert.ok(got.output.includes(line));
  assert.ok(got.stats.savedTokens > 0);
});

test('pytest-cov retains rounded branch gaps, noncovered rows and failures', () => {
  const branchHead = 'Name                 Stmts   Miss Branch BrPart Cover   Missing';
  const good = Array.from({length:6}, (_,i)=>`pkg/good_${i}.py            40      0     12      0  100%`);
  const bad = 'pkg/PASSED.py            1000      0    100      1  100%   3->5';
  const low = 'pkg/low.py                 50      4      8      2   80%   3-5, 9->exit';
  const sum = 'TOTAL                    1290      4    180      3   99%';
  const failure = 'E AssertionError: real failure';
  const raw = ['=== test session starts ===','test_a.py::test_pass PASSED','=== FAILURES ===',failure,'=== tests coverage ===','___ coverage: platform linux, python 3.13-final-0 ___',branchHead,divider,...good,bad,low,divider,sum,'=== 1 failed, 1 passed ==='].join('\n');
  const got = compressOutput(raw);
  assert.match(got.output, /6 fully covered module rows folded:/);
  for (const line of [failure,branchHead,bad,low,sum,'=== 1 failed, 1 passed ===']) assert.ok(got.output.includes(line));
  assert.doesNotMatch(got.output, /test_a\.py::test_pass PASSED/);
});

test('coverage report with no Missing column and fractional 100% folds safely', () => {
  const raw = ['Name Stmts Miss Cover',divider,...covered.map(l=>l.replace('100%','100.0%')),divider,'TOTAL 240 0 100.0%'].join('\n');
  assert.match(compressOutput(raw).output, /6 fully covered module rows folded:/);
});

test('truncated and ambiguous coverage tables are not folded', () => {
  const incomplete = [heading,divider,...covered,rounded].join('\n');
  const malformed = [heading,divider,...covered,'unrecognized line',rounded,divider,total].join('\n');
  for (const raw of [incomplete, malformed]) assert.equal(compressOutput(raw).output,raw);
});

test('coverage-looking table in pytest failure output remains unchanged', () => {
  const raw=['=== test session starts ===','=== FAILURES ===',plainTable,'=== 1 failed ==='].join('\n');
  assert.equal(compressOutput(raw).output,raw);
});


test('coverage diagnostics and filenames survive soft token budgets and quiet-on-pass', () => {
  for (const raw of [plainTable, ['=== test session starts ===','test_a.py::test_pass PASSED','=== tests coverage ===',plainTable,'=== 1 passed ==='].join('\n')]) {
    for (const options of [{maxTokens:10}, {quietOnPass:true,exitCode:0}, {maxTokens:10,quietOnPass:true,exitCode:0}]) {
      const got = compressOutput(raw, options);
      for (const row of [heading, divider, rounded, total]) assert.ok(got.output.includes(row), row);
      for (let i=0;i<6;i++) assert.ok(got.output.includes(`module/pass_${i}.py`));
      assert.match(got.output, /6 fully covered module rows folded:/);
    }
  }
});


test('all-covered --skip-covered report keeps its TOTAL and skipped-file count', () => {
  const skipped = '13 files skipped due to complete coverage.';
  const raw = [heading, divider, 'TOTAL 240 0 100%', '', skipped].join('\n');
  for (const options of [{}, {maxTokens:10}, {quietOnPass:true,exitCode:0}]) {
    const got = compressOutput(raw, options);
    for (const row of [heading, divider, 'TOTAL 240 0 100%', skipped]) assert.ok(got.output.includes(row), row);
    assert.doesNotMatch(got.output, /fully covered module rows folded:/);
  }
});

test('recognized rows in a truncated table survive soft token budgets', () => {
  const raw = [heading, divider, ...covered, rounded].join('\n');
  const got = compressOutput(raw, {maxTokens:10});
  assert.ok(got.output.includes(rounded));
  assert.ok(got.output.includes(heading));
});
