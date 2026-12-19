// Tests for the pure helpers. Run: npm test
const assert = require('assert');
const Module = require('module');
const path = require('path');

// extension.js requires 'vscode', which only exists inside VS Code: stub it.
const load = Module._load;
Module._load = (req, ...rest) => (req === 'vscode' ? {} : load(req, ...rest));
const { _test: t } = require('../extension.js');
Module._load = load;

const home = process.platform === 'win32' ? 'C:\\Users\\me' : '/home/me';
const accounts = [
  { name: 'Account 1', configDir: '' },
  { name: 'Account 2', configDir: '~/.claude-account2' },
  { name: 'Account 3', configDir: '~/.claude-account3' },
];
const dir2 = path.join(home, '.claude-account2');
let n = 0;
const check = (name, fn) => { fn(); n++; console.log('ok -', name); };

check('expands ~', () => assert.strictEqual(t.expandHome('~/.claude-account2', home), dir2));
check('empty folder means default', () => assert.strictEqual(t.targetDir(accounts[0], home), ''));
check('~/.claude also means default (never set CLAUDE_CONFIG_DIR to it)', () =>
  assert.strictEqual(t.targetDir({ name: 'x', configDir: '~/.claude' }, home), ''));
check('no variable -> Account 1', () => assert.strictEqual(t.findAccount(accounts, [], home).name, 'Account 1'));
check('variable -> Account 2', () =>
  assert.strictEqual(t.findAccount(accounts, [{ name: 'CLAUDE_CONFIG_DIR', value: dir2 }], home).name, 'Account 2'));
if (process.platform === 'win32') {
  check('Windows paths compare without case', () =>
    assert.strictEqual(t.findAccount(accounts, [{ name: 'CLAUDE_CONFIG_DIR', value: dir2.toUpperCase() }], home).name, 'Account 2'));
}
check('unknown folder -> no account', () =>
  assert.strictEqual(t.findAccount(accounts, [{ name: 'CLAUDE_CONFIG_DIR', value: path.join(home, 'other') }], home), undefined));

const other = { name: 'HTTPS_PROXY', value: 'http://proxy:8080' };
check('switching keeps other variables and adds the folder', () =>
  assert.deepStrictEqual(t.withAccount([other], accounts[1], home), [other, { name: 'CLAUDE_CONFIG_DIR', value: dir2 }]));
check('switching replaces the old folder, not duplicates it', () =>
  assert.deepStrictEqual(
    t.withAccount([{ name: 'CLAUDE_CONFIG_DIR', value: dir2 }, other], accounts[2], home),
    [other, { name: 'CLAUDE_CONFIG_DIR', value: path.join(home, '.claude-account3') }]));
check('back to Account 1 removes the variable and keeps the rest', () =>
  assert.deepStrictEqual(t.withAccount([{ name: 'CLAUDE_CONFIG_DIR', value: dir2 }, other], accounts[0], home), [other]));
check('handles a missing setting', () => assert.deepStrictEqual(t.withAccount(undefined, accounts[0], home), []));

console.log(`\n${n} tests passed`);
