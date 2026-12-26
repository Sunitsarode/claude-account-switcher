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

check('realDir of Account 1 is ~/.claude', () => assert.strictEqual(t.realDir(accounts[0], home), path.join(home, '.claude')));
check('ago', () => {
  const now = 10 * 86400000;
  assert.strictEqual(t.ago(now - 20000, now), 'updated just now');
  assert.strictEqual(t.ago(now - 5 * 60000, now), 'updated 5 min ago');
  assert.strictEqual(t.ago(now - 3 * 3600000, now), 'updated 3 h ago');
  assert.strictEqual(t.ago(now - 2 * 86400000, now), 'updated 2 d ago');
});

const defaults = [1, 2, 3, 4].map((i) => ({ name: `Account ${i}`, configDir: i === 1 ? '' : `~/.claude-account${i}` }));
check('missing or empty account setting falls back to the 4 defaults', () => {
  for (const v of [undefined, null, [], [{}], [{ displayName: '  ' }], 'x']) assert.deepStrictEqual(t.accountList(v), defaults);
});
check('displayName is the shown name; the older name still works', () => {
  assert.deepStrictEqual(t.accountList([{ displayName: 'Work', configDir: '~/.w' }]), [{ name: 'Work', configDir: '~/.w' }]);
  assert.deepStrictEqual(t.accountList([{ name: 'Old', configDir: '' }]), [{ name: 'Old', configDir: '' }]);
  assert.deepStrictEqual(t.accountList([{ displayName: ' New ', name: 'Old' }]), [{ name: 'New', configDir: '' }]);
});
check('with the default list, no folder set means Account 1', () =>
  assert.strictEqual(t.findAccount(t.accountList(undefined), [], home).name, 'Account 1'));
check('label: no folder set and no match says Default, never Custom folder', () => {
  assert.strictEqual(t.accountLabel(undefined, ''), 'Default (~/.claude)');
  assert.strictEqual(t.accountLabel(undefined, '/x'), 'Custom folder');
  assert.strictEqual(t.accountLabel({ name: 'Account 2' }, ''), 'Account 2');
});

check("a window keeps its own account", () =>
  assert.strictEqual(t.startDir({ own: '', last: dir2, pinned: dir2 }, home), ''));
check('a new window takes over a folder set for all windows', () =>
  assert.strictEqual(t.startDir({ own: undefined, last: '', pinned: '~/.claude-account2' }, home), dir2));
check('a new window starts with the account picked last', () =>
  assert.strictEqual(t.startDir({ own: undefined, last: dir2, pinned: '' }, home), dir2));
check('first window ever uses the default', () => assert.strictEqual(t.startDir({}, home), ''));
check('~/.claude set for all windows means the default', () =>
  assert.strictEqual(t.startDir({ pinned: path.join(home, '.claude') }, home), ''));
check('package.json default matches the built-in default', () =>
  assert.deepStrictEqual(require('../package.json').contributes.configuration.properties['claudeAccountSwitcher.accounts'].default, t.DEFAULT_ACCOUNTS));
check('it does not depend on Claude Code (a dependency would start first, before the window account is set)', () => {
  const p = require('../package.json');
  assert.strictEqual(p.extensionDependencies, undefined);
  assert.deepStrictEqual(p.activationEvents, ['*']);
});

const none = () => false;
check('a new account gets the next free name and folder', () => {
  assert.deepStrictEqual(t.suggestAccount(accounts, home, none), { name: 'Account 4', configDir: '~/.claude-account4' });
  const taken = [...accounts, { name: 'Work', configDir: '~/.claude-account5' }];
  assert.strictEqual(t.suggestAccount(taken, home, none).name, 'Account 6');
});
check('a new account does not reuse a folder already on disk', () =>
  assert.strictEqual(t.suggestAccount(accounts, home, (d) => d.endsWith('account4')).configDir, '~/.claude-account5'));
check('a new account needs an unused name and folder', () => {
  assert.ok(t.nameProblem('  ', accounts) && t.nameProblem(' Account 2 ', accounts));
  assert.strictEqual(t.nameProblem('Work', accounts), undefined);
  for (const f of ['', 'relative/dir', '~', '~/.claude', '~/.claude-account2/']) assert.ok(t.folderProblem(f, accounts, home), f);
  assert.strictEqual(t.folderProblem('~/.claude-work', accounts, home), undefined);
});
check('a new account folder must be separate, and new, empty or already used by Claude', () => {
  const fs = require('fs');
  const h = fs.mkdtempSync(path.join(require('os').tmpdir(), 'cas-home-'));
  try {
    for (const d of ['docs', 'empty', 'claude-old']) fs.mkdirSync(path.join(h, d));
    fs.writeFileSync(path.join(h, 'docs', 'letter.txt'), '');
    fs.writeFileSync(path.join(h, 'claude-old', '.claude.json'), '{}');
    for (const f of ['~/docs', '~/docs/letter.txt', '~/.claude/sub', '~/.claude-account2/sub', path.dirname(h), path.parse(h).root]) {
      assert.ok(t.folderProblem(f, accounts, h), f);
    }
    for (const f of ['~/new', '~/empty', '~/claude-old', '~/.claude-account22']) assert.strictEqual(t.folderProblem(f, accounts, h), undefined, f);
  } finally {
    fs.rmSync(h, { recursive: true, force: true });
  }
});
check('every command in package.json is registered', () => {
  const src = require('fs').readFileSync(path.join(__dirname, '..', 'extension.js'), 'utf8');
  for (const c of require('../package.json').contributes.commands) assert.ok(src.includes(`registerCommand('${c.command}'`), c.command);
});

// ---------- skills ----------
const os = require('os');
const fsx = require('fs');
const { ensureSkills, SKILLS, MARKER } = require('../skills.js');
const tmp = fsx.mkdtempSync(path.join(os.tmpdir(), 'cas-test-'));
const file = (name) => path.join(tmp, 'skills', name, 'SKILL.md');
try {
  check('skill names are handoff and handoff-continue', () => assert.deepStrictEqual(Object.keys(SKILLS), ['handoff', 'handoff-continue']));
  check('skills have the right name and are not started by Claude on its own', () => {
    for (const [name, text] of Object.entries(SKILLS)) {
      assert.ok(text.startsWith('---\nname: ' + name + '\n'), name);
      assert.ok(text.includes('disable-model-invocation: true'), name);
      assert.ok(text.includes(MARKER), name);
    }
  });
  check('first run creates both', () => assert.deepStrictEqual(ensureSkills(tmp).created, ['handoff', 'handoff-continue']));
  check('second run changes nothing', () => {
    const r = ensureSkills(tmp);
    assert.deepStrictEqual([r.created, r.updated, r.kept], [[], [], ['handoff', 'handoff-continue']]);
  });
  check('an outdated managed file is updated', () => {
    fsx.writeFileSync(file('handoff'), MARKER + '\nold text');
    assert.deepStrictEqual(ensureSkills(tmp).updated, ['handoff']);
    assert.strictEqual(fsx.readFileSync(file('handoff'), 'utf8'), SKILLS.handoff);
  });
  check("the user's own file (no marker) is never replaced", () => {
    fsx.writeFileSync(file('handoff-continue'), 'my own version');
    const r = ensureSkills(tmp);
    assert.ok(r.kept.includes('handoff-continue') && !r.updated.includes('handoff-continue'));
    assert.strictEqual(fsx.readFileSync(file('handoff-continue'), 'utf8'), 'my own version');
  });
} finally {
  fsx.rmSync(tmp, { recursive: true, force: true });
}

console.log(`\n${n} tests passed`);
