// Shreem Accounts & Handoff for Claude Code
// Switches the official Claude Code extension between accounts by setting
// CLAUDE_CONFIG_DIR in its `claudeCode.environmentVariables` user setting.
// Each config folder keeps its own login, settings and session history.
// Also installs the /handoff and /handoff-continue commands into each account
// and adds a side bar panel to move work from one account to another.
// This extension never reads, copies or changes credential files.

const vscode = require('vscode');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { HANDOFF_FILE, HANDOFF_PROMPT, ensureSkills } = require('./skills');
const { showHelp, refreshHelp } = require('./help');

const VAR = 'CLAUDE_CONFIG_DIR';
const CLAUDE_EXT = 'anthropic.claude-code';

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

// The folder Claude Code actually uses for an account.
function realDir(account, home = os.homedir()) {
  return targetDir(account, home) || path.join(home, '.claude');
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

function ago(ms, now = Date.now()) {
  const min = Math.floor((now - ms) / 60000);
  if (min < 1) return 'updated just now';
  if (min < 60) return `updated ${min} min ago`;
  const h = Math.floor(min / 60);
  if (h < 24) return `updated ${h} h ago`;
  return `updated ${Math.floor(h / 24)} d ago`;
}

// ---------- settings ----------

const cfg = () => vscode.workspace.getConfiguration('claudeAccountSwitcher');

// Same as the setting's default in package.json. Used when the setting can't be
// read, e.g. VS Code dropped its registration after another copy of this
// extension was uninstalled without a window reload.
const DEFAULT_ACCOUNTS = [
  { name: 'Account 1', configDir: '' },
  { name: 'Account 2', configDir: '~/.claude-account2' },
  { name: 'Account 3', configDir: '~/.claude-account3' },
];

function accountList(setting) {
  const list = Array.isArray(setting) ? setting.filter((a) => a && a.name) : [];
  return list.length ? list : DEFAULT_ACCOUNTS;
}

function getAccounts() {
  return accountList(cfg().get('accounts'));
}

// Status bar label: the account's name, or what the folder setting says.
function accountLabel(account, envList) {
  if (account) return account.name;
  return currentDir(envList) ? 'Custom folder' : 'Default (~/.claude)';
}

function getUserEnvList() {
  const info = vscode.workspace.getConfiguration('claudeCode').inspect('environmentVariables');
  return Array.isArray(info && info.globalValue) ? info.globalValue : [];
}

const activeAccount = () => findAccount(getAccounts(), getUserEnvList());

function describe(account) {
  return targetDir(account) || path.join(os.homedir(), '.claude') + ' (default)';
}

// ---------- handoff file ----------

function handoffUri() {
  const folder = vscode.workspace.workspaceFolders && vscode.workspace.workspaceFolders[0];
  return folder ? vscode.Uri.joinPath(folder.uri, HANDOFF_FILE) : undefined;
}

function handoffStat() {
  const uri = handoffUri();
  if (!uri) return undefined;
  try {
    return fs.statSync(uri.fsPath);
  } catch {
    return null;
  }
}

// ---------- /handoff and /handoff-continue ----------

// Installs the commands into the folder of an account. Returns the names it
// had to create, or [] when it can't or isn't allowed to.
function installSkills(account, log) {
  if (!cfg().get('installCommands', true)) return [];
  try {
    const r = ensureSkills(realDir(account));
    if (r.created.length || r.updated.length) {
      log.appendLine(`${account.name}: created [${r.created}] updated [${r.updated}] in ${realDir(account)}`);
    }
    return r.created;
  } catch (err) {
    log.appendLine(`${account.name}: could not install commands: ${err.message || err}`);
    return [];
  }
}

async function writeHandoff(log) {
  const account = activeAccount();
  const created = account ? installSkills(account, log) : [];
  // A chat that was already open when /handoff was installed doesn't know it yet:
  // give it the full prompt instead.
  const text = created.includes('handoff') ? HANDOFF_PROMPT : '/handoff';
  await vscode.env.clipboard.writeText(text);
  try {
    await vscode.commands.executeCommand('claude-vscode.focus');
  } catch {
    /* Claude Code panel not open: the message below still explains what to do */
  }
  vscode.window.showInformationMessage(
    `${text === '/handoff' ? '"/handoff" is' : 'The handoff prompt is'} copied. Paste it (Ctrl+V) into the Claude chat that has your work, and press Enter. ` +
      'When it says the handoff is ready, switch account.',
  );
}

async function continueInNewChat(log) {
  const account = activeAccount();
  if (account) installSkills(account, log);
  if (handoffStat() === null) {
    const go = await vscode.window.showWarningMessage(
      `There is no ${HANDOFF_FILE} in this folder yet. Run "Write handoff" in the account that has your work first.`,
      'Continue anyway',
    );
    if (!go) return;
  }
  // Documented link of the official extension: opens a new chat with the text typed in, not sent.
  const uri = vscode.Uri.parse(`${vscode.env.uriScheme}://${CLAUDE_EXT}/open?prompt=${encodeURIComponent('/handoff-continue')}`);
  const opened = await vscode.env.openExternal(uri).then(
    (ok) => ok,
    () => false,
  );
  if (!opened) {
    await vscode.env.clipboard.writeText('/handoff-continue');
    vscode.window.showInformationMessage('"/handoff-continue" is copied. Open a new Claude Code chat, paste it (Ctrl+V) and press Enter.');
  }
}

async function openHandoff() {
  const uri = handoffUri();
  if (!uri) return vscode.window.showWarningMessage('Open a project folder first.');
  if (handoffStat() === null) return vscode.window.showInformationMessage(`${HANDOFF_FILE} isn't written yet. Use "Write handoff" first.`);
  await vscode.window.showTextDocument(uri);
}

// ---------- switching ----------

async function switchTo(account, log) {
  const current = activeAccount();
  if (current === account) {
    vscode.window.showInformationMessage(`Claude Code already uses ${account.name}.`);
    return;
  }

  // Offer a handoff first when there's a project open and no recent one.
  const stat = handoffStat();
  const recent = stat && Date.now() - stat.mtimeMs < 30 * 60000;
  if (cfg().get('askForHandoff', true) && stat !== undefined && !recent) {
    const first = 'Write handoff first';
    const choice = await vscode.window.showInformationMessage(
      `Switch to ${account.name}? To carry your current work across, write a handoff first.`,
      { modal: true, detail: 'The other account can\'t see this account\'s chats or memory. The handoff file passes the work on.' },
      first,
      'Switch now',
    );
    if (!choice) return;
    if (choice === first) return writeHandoff(log);
  }

  const dir = targetDir(account);
  try {
    if (dir) fs.mkdirSync(dir, { recursive: true });
    await vscode.workspace
      .getConfiguration('claudeCode')
      .update('environmentVariables', withAccount(getUserEnvList(), account), vscode.ConfigurationTarget.Global);
  } catch (err) {
    vscode.window.showErrorMessage(`Could not switch the Claude account: ${err.message || err}`);
    return;
  }
  installSkills(account, log);

  const cont = 'Continue in new chat';
  const reload = 'Reload Window';
  const buttons = handoffStat() ? [cont, reload] : [reload];
  const choice = await vscode.window.showInformationMessage(
    `Claude Code now uses ${account.name} for new chats. Chats already open keep their account. ` +
      'Sign in once if this account is new. If the Claude panel still shows the old account, reload the window ' +
      '(this stops any running Claude chat, including Remote Control).',
    ...buttons,
  );
  if (choice === cont) continueInNewChat(log);
  if (choice === reload) vscode.commands.executeCommand('workbench.action.reloadWindow');
}

async function pickAndSwitch(log) {
  const accounts = getAccounts();
  if (accounts.length === 0) {
    vscode.window.showWarningMessage('No accounts are set. Add them in the setting claudeAccountSwitcher.accounts.');
    return;
  }
  const current = activeAccount();
  const pick = await vscode.window.showQuickPick(
    accounts.map((a) => ({ label: `${a === current ? '$(check) ' : ''}${a.name}`, description: describe(a), account: a })),
    { title: 'Switch Claude Code account', placeHolder: 'Choose the account for new Claude Code chats' },
  );
  if (pick) await switchTo(pick.account, log);
}

// ---------- side bar panel ----------

class Panel {
  constructor() {
    this.emitter = new vscode.EventEmitter();
    this.onDidChangeTreeData = this.emitter.event;
  }
  refresh() {
    this.emitter.fire();
  }
  getTreeItem(item) {
    return item;
  }
  getChildren(parent) {
    if (!parent) {
      return [group('accounts', 'Accounts'), group('handoff', 'Move work to another account')];
    }
    if (parent.id === 'accounts') {
      const current = activeAccount();
      return getAccounts().map((a, i) => {
        const it = new vscode.TreeItem(a.name);
        it.id = `account-${i}-${a.name}`;
        it.description = a === current ? 'active' : '';
        it.tooltip = `${a.name}\nFolder: ${describe(a)}${a === current ? '\nUsed by new Claude Code chats' : '\nClick to switch to this account'}`;
        it.iconPath = new vscode.ThemeIcon(a === current ? 'pass-filled' : 'account');
        it.command = { command: 'claudeAccountSwitcher.switchTo', title: 'Switch', arguments: [i] };
        return it;
      });
    }
    const stat = handoffStat();
    const items = [
      action('How it works', 'workflow diagram', 'question', 'claudeAccountSwitcher.help', 'Open a page that shows the steps as a diagram, with a button for each.'),
      action('1. Write handoff', '/handoff in your current chat', 'save', 'claudeAccountSwitcher.writeHandoff',
        'Copies /handoff so you can paste it into the chat that has your work. Claude writes SESSION_HANDOFF.md.'),
      action('2. Switch account', '', 'arrow-swap', 'claudeAccountSwitcher.switch', 'Choose the account for new chats.'),
      action('3. Continue in a new chat', '/handoff-continue', 'debug-continue', 'claudeAccountSwitcher.continue',
        'Opens a new Claude Code chat with /handoff-continue typed in. Press Enter to start.'),
    ];
    const file = action(HANDOFF_FILE, stat === undefined ? 'no folder open' : stat === null ? 'not written yet' : ago(stat.mtimeMs),
      stat ? 'go-to-file' : 'circle-slash', 'claudeAccountSwitcher.openHandoff', 'Open the handoff file.');
    return [...items, file];
  }
}

function group(id, label) {
  const it = new vscode.TreeItem(label, vscode.TreeItemCollapsibleState.Expanded);
  it.id = id;
  return it;
}

function action(label, description, icon, command, tooltip) {
  const it = new vscode.TreeItem(label);
  it.id = `action-${command}`;
  it.description = description;
  it.tooltip = tooltip;
  it.iconPath = new vscode.ThemeIcon(icon);
  it.command = { command, title: label };
  return it;
}

// ---------- activation ----------

function activate(context) {
  const log = vscode.window.createOutputChannel('Shreem Accounts & Handoff for Claude Code');
  const item = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 100);
  item.command = 'claudeAccountSwitcher.switch';
  item.name = 'Claude Account';
  const panel = new Panel();
  const helpDeps = {
    state: () => {
      const a = activeAccount();
      const st = handoffStat();
      return { account: a ? a.name : '', file: st === undefined ? 'no folder open' : st === null ? 'not written yet' : ago(st.mtimeMs) };
    },
    run: (step) => {
      const cmd = { write: 'writeHandoff', switch: 'switch', continue: 'continue', open: 'openHandoff' }[step];
      if (cmd) vscode.commands.executeCommand('claudeAccountSwitcher.' + cmd);
    },
  };
  const refreshAll = () => {
    panel.refresh();
    refreshHelp(helpDeps);
  };

  const refresh = () => {
    const account = activeAccount();
    item.text = `$(account) Claude: ${accountLabel(account, getUserEnvList())}`;
    item.tooltip = account
      ? `Claude Code account: ${account.name}\nFolder: ${describe(account)}\nClick to switch`
      : `CLAUDE_CONFIG_DIR is set to a folder not in your account list:\n${currentDir(getUserEnvList())}\nClick to switch`;
    item.show();
    refreshAll();
  };

  const watcher = vscode.workspace.createFileSystemWatcher(`**/${HANDOFF_FILE}`);
  [watcher.onDidCreate, watcher.onDidChange, watcher.onDidDelete].forEach((ev) => context.subscriptions.push(ev(() => refreshAll())));
  const timer = setInterval(() => refreshAll(), 60000); // keeps "updated N min ago" current

  context.subscriptions.push(
    log,
    item,
    watcher,
    { dispose: () => clearInterval(timer) },
    vscode.window.registerTreeDataProvider('claudeAccounts.panel', panel),
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (e.affectsConfiguration('claudeAccountSwitcher') || e.affectsConfiguration('claudeCode.environmentVariables')) refresh();
    }),
    vscode.workspace.onDidChangeWorkspaceFolders(() => refreshAll()),
    vscode.commands.registerCommand('claudeAccountSwitcher.help', () => showHelp(helpDeps)),
    vscode.commands.registerCommand('claudeAccountSwitcher.switch', () => pickAndSwitch(log)),
    vscode.commands.registerCommand('claudeAccountSwitcher.switchTo', (i) => {
      const a = getAccounts()[i];
      if (a) return switchTo(a, log);
    }),
    vscode.commands.registerCommand('claudeAccountSwitcher.writeHandoff', () => writeHandoff(log)),
    vscode.commands.registerCommand('claudeAccountSwitcher.continue', () => continueInNewChat(log)),
    vscode.commands.registerCommand('claudeAccountSwitcher.openHandoff', () => openHandoff()),
    vscode.commands.registerCommand('claudeAccountSwitcher.installCommands', () => {
      const names = [];
      for (const a of getAccounts()) {
        try {
          fs.mkdirSync(realDir(a), { recursive: true });
          const r = ensureSkills(realDir(a));
          names.push(`${a.name}: ${r.created.length + r.updated.length ? 'installed' : 'ready'}`);
        } catch (err) {
          names.push(`${a.name}: failed (${err.message || err})`);
        }
      }
      vscode.window.showInformationMessage(`/handoff and /handoff-continue — ${names.join('; ')}.`);
    }),
  );

  // Keep the commands current in every account folder that already exists.
  for (const a of getAccounts()) if (fs.existsSync(realDir(a))) installSkills(a, log);
  refresh();

  // Show the help page once after installing (and after an update that changes it).
  const HELP_VERSION = '1.1';
  if (context.globalState.get('helpShown') !== HELP_VERSION) {
    context.globalState.update('helpShown', HELP_VERSION);
    showHelp(helpDeps);
  }
}

function deactivate() {}

module.exports = {
  activate,
  deactivate,
  _test: { expandHome, samePath, targetDir, realDir, currentDir, findAccount, withAccount, ago, accountList, accountLabel, DEFAULT_ACCOUNTS },
};
