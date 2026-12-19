// Claude Account Switcher
// Switches the official Claude Code extension between accounts by setting
// CLAUDE_CONFIG_DIR in its `claudeCode.environmentVariables` user setting.
// Each config folder keeps its own login, settings and session history.
// This extension never reads, copies or changes credential files.

const vscode = require('vscode');
const fs = require('fs');
const os = require('os');
const path = require('path');

const VAR = 'CLAUDE_CONFIG_DIR';
const COMMAND = 'claudeAccountSwitcher.switch';

// ---------- pure helpers (tested in test/run.js) ----------

function expandHome(p, home = os.homedir()) {
  if (!p) return '';
  if (p === '~') return home;
  if (p.startsWith('~/') || p.startsWith('~\\')) return path.join(home, p.slice(2));
  return p;
}

function samePath(a, b, platform = process.platform) {
  const na = path.resolve(a);
  const nb = path.resolve(b);
  return platform === 'win32' ? na.toLowerCase() === nb.toLowerCase() : na === nb;
}

// An account with an empty folder (or the default ~/.claude) means
// "no CLAUDE_CONFIG_DIR": Claude Code then uses ~/.claude and ~/.claude.json.
// Setting CLAUDE_CONFIG_DIR to ~/.claude would move .claude.json, so we never do.
function targetDir(account, home = os.homedir()) {
  const dir = expandHome((account.configDir || '').trim(), home);
  if (!dir) return '';
  if (samePath(dir, path.join(home, '.claude'))) return '';
  return path.resolve(dir);
}

function currentDir(envList) {
  const entry = (Array.isArray(envList) ? envList : []).find((e) => e && e.name === VAR);
  return entry && entry.value ? String(entry.value).trim() : '';
}

function findAccount(accounts, envList, home = os.homedir()) {
  const cur = currentDir(envList);
  return accounts.find((a) => {
    const t = targetDir(a, home);
    return cur === '' ? t === '' : t !== '' && samePath(t, expandHome(cur, home));
  });
}

// Returns the new list: every other variable is kept as it was.
function withAccount(envList, account, home = os.homedir()) {
  const others = (Array.isArray(envList) ? envList : []).filter((e) => !(e && e.name === VAR));
  const dir = targetDir(account, home);
  return dir ? [...others, { name: VAR, value: dir }] : others;
}

// ---------- VS Code wiring ----------

function getAccounts() {
  const list = vscode.workspace.getConfiguration('claudeAccountSwitcher').get('accounts');
  return Array.isArray(list) ? list.filter((a) => a && a.name) : [];
}

function getUserEnvList() {
  const info = vscode.workspace.getConfiguration('claudeCode').inspect('environmentVariables');
  return Array.isArray(info && info.globalValue) ? info.globalValue : [];
}

function describe(account) {
  const dir = targetDir(account);
  return dir || path.join(os.homedir(), '.claude') + ' (default)';
}

function activate(context) {
  const item = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 100);
  item.command = COMMAND;
  item.name = 'Claude Account';

  const refresh = () => {
    const account = findAccount(getAccounts(), getUserEnvList());
    const name = account ? account.name : 'Custom folder';
    item.text = `$(account) Claude: ${name}`;
    item.tooltip = account
      ? `Claude Code account: ${account.name}\nFolder: ${describe(account)}\nClick to switch`
      : `CLAUDE_CONFIG_DIR is set to a folder not in your account list:\n${currentDir(getUserEnvList())}\nClick to switch`;
    item.show();
  };

  context.subscriptions.push(
    item,
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (e.affectsConfiguration('claudeAccountSwitcher') || e.affectsConfiguration('claudeCode.environmentVariables')) refresh();
    }),
    vscode.commands.registerCommand(COMMAND, async () => {
      const accounts = getAccounts();
      if (accounts.length === 0) {
        vscode.window.showWarningMessage('No accounts are set. Add them in the setting claudeAccountSwitcher.accounts.');
        return;
      }
      const current = findAccount(accounts, getUserEnvList());
      const pick = await vscode.window.showQuickPick(
        accounts.map((a) => ({
          label: `${a === current ? '$(check) ' : ''}${a.name}`,
          description: describe(a),
          account: a,
        })),
        { title: 'Switch Claude Code account', placeHolder: 'Choose the account for new Claude Code sessions' },
      );
      if (!pick || pick.account === current) return;

      const dir = targetDir(pick.account);
      try {
        if (dir) fs.mkdirSync(dir, { recursive: true });
        await vscode.workspace
          .getConfiguration('claudeCode')
          .update('environmentVariables', withAccount(getUserEnvList(), pick.account), vscode.ConfigurationTarget.Global);
      } catch (err) {
        vscode.window.showErrorMessage(`Could not switch the Claude account: ${err.message || err}`);
        return;
      }
      refresh();

      const reload = 'Reload Window';
      const choice = await vscode.window.showInformationMessage(
        `Claude Code now uses ${pick.account.name} for new sessions. Sessions that are already open keep their account. ` +
          'Sign in once if this account is new. If the Claude panel still shows the old account, reload the window ' +
          '(this stops any running Claude session, including Remote Control).',
        reload,
      );
      if (choice === reload) vscode.commands.executeCommand('workbench.action.reloadWindow');
    }),
  );

  refresh();
}

function deactivate() {}

module.exports = { activate, deactivate, _test: { expandHome, samePath, targetDir, currentDir, findAccount, withAccount } };
