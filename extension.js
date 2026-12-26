// Multiple Claude Switch (by Shreem)
// Switches the official Claude Code extension between accounts by pointing
// CLAUDE_CONFIG_DIR at the account's folder. Each config folder keeps its own
// login, settings and session history.
//
// Two ways to apply it:
// - Each window its own account (default): CLAUDE_CONFIG_DIR is set in this
//   window's extension host process, before Claude Code starts there. Claude
//   Code starts its CLI with a copy of process.env, so each window (each has
//   its own extension host) runs its own account. The user setting
//   `claudeCode.environmentVariables` must then not set CLAUDE_CONFIG_DIR,
//   because it would win over process.env in every window.
// - One account for all windows: CLAUDE_CONFIG_DIR in that user setting.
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

// The folder a window starts with: its own earlier choice; else an account set
// for all windows (in 1.1 or in the all-windows mode), which is taken over;
// else the account last picked in any window; else the default.
function startDir({ own, last, pinned }, home = os.homedir()) {
  if (typeof own === 'string') return own;
  if (pinned) return targetDir({ configDir: pinned }, home);
  return typeof last === 'string' ? last : '';
}

// Why a name or folder can't be used for a new account, or undefined if it can.
function nameProblem(name, accounts) {
  const n = name.trim();
  if (!n) return 'Enter a name.';
  return accounts.some((a) => a.name === n) ? 'Another account has this name.' : undefined;
}

// True when `dir` is somewhere below `parent`.
function isInside(dir, parent) {
  const rel = path.relative(parent, dir);
  return rel !== '' && rel !== '..' && !rel.startsWith('..' + path.sep) && !path.isAbsolute(rel);
}

// Files that show a folder is already a Claude config folder.
const CLAUDE_FILES = ['.claude.json', '.credentials.json'];

function folderProblem(folder, accounts, home = os.homedir()) {
  const f = folder.trim();
  if (!f) return 'Enter a folder.';
  if (!path.isAbsolute(expandHome(f, home))) return 'Enter a full path, or one that starts with ~/';
  const dir = realDir({ configDir: f }, home);
  if (samePath(dir, home)) return 'Choose a folder inside your user folder, not the user folder itself.';
  const other = accounts.find((a) => samePath(realDir(a, home), dir));
  if (other) return `${other.name} already uses this folder.`;
  const near = accounts.find((a) => isInside(dir, realDir(a, home)) || isInside(realDir(a, home), dir));
  if (near) return `This folder overlaps with the folder of ${near.name}. Choose a separate one.`;
  // Only a new or empty folder, or one Claude Code already uses: never mix its
  // files into something else, such as Documents.
  let files;
  try {
    files = fs.readdirSync(dir);
  } catch (err) {
    return err.code === 'ENOENT' ? undefined : `This folder can't be used (${err.code || err.message}).`;
  }
  if (files.length && !CLAUDE_FILES.some((x) => files.includes(x))) return 'This folder has other files in it. Choose a new or empty folder.';
  return undefined;
}

// Name and folder suggested for a new account: the first number whose name and
// folder are both unused. Folders already on disk are skipped too, so a new
// account doesn't start with an old login.
function suggestAccount(accounts, home = os.homedir(), exists = fs.existsSync) {
  for (let i = accounts.length + 1; ; i++) {
    const s = { name: `Account ${i}`, configDir: `~/.claude-account${i}` };
    if (!nameProblem(s.name, accounts) && !folderProblem(s.configDir, accounts, home) && !exists(targetDir(s, home))) return s;
  }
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
  { displayName: 'Account 1', configDir: '' },
  { displayName: 'Account 2', configDir: '~/.claude-account2' },
  { displayName: 'Account 3', configDir: '~/.claude-account3' },
  { displayName: 'Account 4', configDir: '~/.claude-account4' },
];

// `displayName` is the name shown everywhere; `name` is its older spelling.
function displayNameOf(a) {
  const n = a && (typeof a.displayName === 'string' && a.displayName.trim() ? a.displayName : a.name);
  return typeof n === 'string' ? n.trim() : '';
}

// The accounts as { name, configDir }, where name is the display name.
function accountList(setting) {
  const list = Array.isArray(setting) ? setting.filter((a) => displayNameOf(a)) : [];
  return (list.length ? list : DEFAULT_ACCOUNTS).map((a) => ({
    name: displayNameOf(a),
    configDir: typeof a.configDir === 'string' ? a.configDir : '',
  }));
}

function getAccounts() {
  return accountList(cfg().get('accounts'));
}

const sameAccount = (a, b) => !!a && !!b && targetDir(a) === targetDir(b);

// Status bar label: the account's name, or what the folder in use says.
function accountLabel(account, dir) {
  if (account) return account.name;
  return dir ? 'Custom folder' : 'Default (~/.claude)';
}

function getUserEnvList() {
  const info = vscode.workspace.getConfiguration('claudeCode').inspect('environmentVariables');
  return Array.isArray(info && info.globalValue) ? info.globalValue : [];
}

// ---------- which account a window uses ----------

let ctx; // the ExtensionContext, set in activate()
let changed = () => {}; // refreshes the status bar and panel, set in activate()

const OWN_KEY = 'claudeAccount.dir'; // workspaceState: this window's folder ('' = default)
const LAST_KEY = 'claudeAccount.lastDir'; // globalState: last folder picked in any window

const perWindow = () => cfg().get('eachWindowOwnAccount', true);

// CLAUDE_CONFIG_DIR set for all windows in the user setting. It wins over the
// window's own account, even in the per-window mode.
const pinnedDir = () => currentDir(getUserEnvList());

const LAUNCH_DIR = process.env[VAR]; // as VS Code was started, before this extension changed it

const windowDir = () => (process.env[VAR] ? String(process.env[VAR]).trim() : '');

// The folder Claude Code uses in this window ('' = default ~/.claude).
function dirInUse() {
  return perWindow() && !pinnedDir() ? windowDir() : pinnedDir();
}

function activeAccount() {
  return findAccount(getAccounts(), [{ name: VAR, value: dirInUse() }]);
}

// Points this window's Claude Code, and the terminals opened in it, at a folder.
function setWindowDir(dir) {
  if (dir) process.env[VAR] = dir;
  else delete process.env[VAR];
  const env = ctx.environmentVariableCollection;
  if (dir) env.replace(VAR, dir);
  else env.delete(VAR);
}

// Removes CLAUDE_CONFIG_DIR from the user setting so each window's own value counts.
function unpin() {
  if (!pinnedDir()) return Promise.resolve();
  return vscode.workspace
    .getConfiguration('claudeCode')
    .update('environmentVariables', withAccount(getUserEnvList(), { configDir: '' }), vscode.ConfigurationTarget.Global);
}

// Runs first in activate(), so Claude Code (which starts later in the window)
// sees this window's folder.
function startWindowAccount(log, quiet = false) {
  if (!perWindow()) {
    // Back to what VS Code was started with: the user setting decides.
    if (LAUNCH_DIR === undefined) delete process.env[VAR];
    else process.env[VAR] = LAUNCH_DIR;
    ctx.environmentVariableCollection.clear();
    return;
  }
  const before = windowDir();
  const pinned = pinnedDir();
  const dir = startDir({ own: ctx.workspaceState.get(OWN_KEY), last: ctx.globalState.get(LAST_KEY), pinned });
  setWindowDir(dir);
  ctx.workspaceState.update(OWN_KEY, dir);
  if (pinned) {
    // Taken over from the all-windows setting: new windows start with it too.
    ctx.globalState.update(LAST_KEY, targetDir({ configDir: pinned }));
    unpin().then(undefined, (err) => log.appendLine(`Could not remove ${VAR} from claudeCode.environmentVariables: ${err.message || err}`));
  }
  const claude = vscode.extensions.getExtension(CLAUDE_EXT);
  if (!quiet && claude && claude.isActive && !samePath(before || path.join(os.homedir(), '.claude'), dir || path.join(os.homedir(), '.claude'))) {
    log.appendLine('Claude Code started before this window\'s account was set.');
    vscode.window
      .showWarningMessage('Claude Code started in this window before its account was set. Reload the window so Claude Code uses it.', 'Reload Window')
      .then((c) => c && vscode.commands.executeCommand('workbench.action.reloadWindow'));
  }
}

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
  const where = perWindow() ? ' in this window' : '';
  if (sameAccount(current, account)) {
    vscode.window.showInformationMessage(`Claude Code already uses ${account.name}${where}.`);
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
    if (perWindow()) {
      setWindowDir(dir);
      await ctx.workspaceState.update(OWN_KEY, dir);
      await ctx.globalState.update(LAST_KEY, dir);
      await unpin(); // a folder set for all windows would win over this window's
    } else {
      await vscode.workspace
        .getConfiguration('claudeCode')
        .update('environmentVariables', withAccount(getUserEnvList(), account), vscode.ConfigurationTarget.Global);
    }
  } catch (err) {
    vscode.window.showErrorMessage(`Could not switch the Claude account: ${err.message || err}`);
    return;
  }
  changed();
  installSkills(account, log);

  const cont = 'Continue in new chat';
  const reload = 'Reload Window';
  const buttons = handoffStat() ? [cont, reload] : [reload];
  const choice = await vscode.window.showInformationMessage(
    perWindow()
      ? `This window now uses ${account.name} for new Claude Code chats and terminals. Other windows keep their own account, and chats already open keep theirs. ` +
          'Sign in once if this account is new. If the Claude panel still shows the old account, reload this window ' +
          '(this stops any running Claude chat in it, including Remote Control).'
      : `Claude Code now uses ${account.name} for new chats in all windows. Chats already open keep their account. ` +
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
    [
      ...accounts.map((a) => ({ label: `${sameAccount(a, current) ? '$(check) ' : ''}${a.name}`, description: describe(a), account: a })),
      { label: '$(add) Add account...', description: 'name and folder for another account', alwaysShow: true },
    ],
    perWindow()
      ? { title: 'Claude Code account for this window', placeHolder: 'Choose the account for new Claude Code chats in this window' }
      : { title: 'Switch Claude Code account', placeHolder: 'Choose the account for new Claude Code chats in all windows' },
  );
  if (!pick) return;
  if (pick.account) await switchTo(pick.account, log);
  else await addAccount(log);
}

// Asks for a name and a folder, adds the account to the setting, and offers to
// switch to it. There is no limit on the number of accounts.
async function addAccount(log) {
  const accounts = getAccounts();
  const suggested = suggestAccount(accounts);
  const name = await vscode.window.showInputBox({
    title: 'Add Claude account (1/2): name',
    prompt: 'Shown in the status bar and the panel, for example Personal or Work.',
    value: suggested.name,
    ignoreFocusOut: true,
    validateInput: (v) => nameProblem(v, accounts),
  });
  if (name === undefined) return;
  const folder = await vscode.window.showInputBox({
    title: `Add Claude account (2/2): folder for ${name.trim()}`,
    prompt: "Keeps this account's login, settings and chats. Press Enter to use the suggested new folder.",
    value: suggested.configDir,
    ignoreFocusOut: true,
    validateInput: (v) => folderProblem(v, accounts),
  });
  if (folder === undefined) return;
  const account = { name: name.trim(), configDir: folder.trim() };
  // Read the list again: another window may have changed it in the meantime.
  const now = getAccounts();
  const problem = nameProblem(account.name, now) || folderProblem(account.configDir, now);
  if (problem) {
    vscode.window.showErrorMessage(`Could not add the account: ${problem}`);
    return;
  }
  const list = [...now, account].map((a) => ({ displayName: a.name, configDir: a.configDir }));
  try {
    await cfg().update('accounts', list, vscode.ConfigurationTarget.Global);
  } catch (err) {
    vscode.window.showErrorMessage(`Could not add the account: ${err.message || err}`);
    return;
  }
  const go = await vscode.window.showInformationMessage(
    `Added ${account.name}. Switch to it and open a new Claude Code chat to sign in.`,
    'Switch now',
  );
  if (go) await switchTo(account, log);
}

// Changes an account's display name. `arg` is its index, or a panel item.
async function renameAccount(arg) {
  const accounts = getAccounts();
  let i = typeof arg === 'number' ? arg : arg && typeof arg.accountIndex === 'number' ? arg.accountIndex : undefined;
  if (i === undefined) {
    const pick = await vscode.window.showQuickPick(
      accounts.map((a, j) => ({ label: a.name, description: describe(a), index: j })),
      { title: 'Rename Claude account', placeHolder: 'Choose the account to rename' },
    );
    if (!pick) return;
    i = pick.index;
  }
  const account = accounts[i];
  if (!account) return;
  const name = await vscode.window.showInputBox({
    title: `Display name for ${account.name}`,
    prompt: `Folder: ${describe(account)}`,
    value: account.name,
    validateInput: (v) => (!v.trim() ? 'Enter a name.' : accounts.some((a, j) => j !== i && a.name === v.trim()) ? 'Another account has this name.' : undefined),
  });
  if (name === undefined || name.trim() === account.name) return;
  // Read the list again: another window may have changed it in the meantime.
  const now = getAccounts();
  const at = now.findIndex((a) => sameAccount(a, account));
  const problem = at < 0 ? 'It is no longer in the list.' : nameProblem(name, now.filter((a, j) => j !== at));
  if (problem) {
    vscode.window.showErrorMessage(`Could not rename the account: ${problem}`);
    return;
  }
  const list = now.map((a, j) => ({ displayName: j === at ? name.trim() : a.name, configDir: a.configDir }));
  try {
    await cfg().update('accounts', list, vscode.ConfigurationTarget.Global);
  } catch (err) {
    vscode.window.showErrorMessage(`Could not rename the account: ${err.message || err}`);
  }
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
      const win = perWindow();
      const items = getAccounts().map((a, i) => {
        const on = sameAccount(a, current);
        const it = new vscode.TreeItem(a.name);
        it.id = `account-${i}`;
        it.accountIndex = i;
        it.contextValue = 'account';
        it.description = on ? (win ? 'this window' : 'active') : '';
        it.tooltip =
          `${a.name}\nFolder: ${describe(a)}` +
          (on ? `\nUsed by new Claude Code chats${win ? ' in this window' : ''}` : `\nClick to use this account${win ? ' in this window' : ''}`) +
          '\nPencil button: change the display name';
        it.iconPath = new vscode.ThemeIcon(on ? 'pass-filled' : 'account');
        it.command = { command: 'claudeAccountSwitcher.switchTo', title: 'Switch', arguments: [i] };
        return it;
      });
      return [...items, action('Add account...', '', 'add', 'claudeAccountSwitcher.addAccount', 'Add another Claude account: choose its name and folder.')];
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
  ctx = context;
  const log = vscode.window.createOutputChannel('Multiple Claude Switch');
  // First, before Claude Code starts in this window.
  try {
    startWindowAccount(log);
  } catch (err) {
    log.appendLine(`Could not set this window's account: ${err.message || err}`);
  }
  if (!vscode.extensions.getExtension(CLAUDE_EXT)) {
    vscode.window
      .showWarningMessage('Multiple Claude Switch works with the official Claude Code extension, which is not installed.', 'Show Claude Code')
      .then((c) => c && vscode.commands.executeCommand('workbench.extensions.search', CLAUDE_EXT));
  }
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
    const dir = dirInUse();
    const scope = perWindow() && !pinnedDir() ? 'this window' : 'all windows';
    item.text = `$(account) Claude: ${accountLabel(account, dir)}`;
    item.tooltip = account
      ? `Claude Code account for ${scope}: ${account.name}\nFolder: ${describe(account)}\nClick to switch`
      : `Claude Code uses a folder not in your account list (${scope}):\n${dir}\nClick to switch`;
    item.show();
    refreshAll();
  };
  changed = refresh;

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
      if (e.affectsConfiguration('claudeAccountSwitcher.eachWindowOwnAccount')) {
        // Turning it on: this window keeps the account it uses now.
        if (perWindow() && pinnedDir()) ctx.workspaceState.update(OWN_KEY, targetDir({ configDir: pinnedDir() }));
        startWindowAccount(log, true);
        vscode.window
          .showInformationMessage(
            perWindow()
              ? 'Each window now keeps its own Claude account. Reload other open windows so they use theirs.'
              : 'All windows now share one Claude account. Pick it with Switch Account, then reload other open windows.',
            'Reload Window',
          )
          .then((c) => c && vscode.commands.executeCommand('workbench.action.reloadWindow'));
      }
      if (e.affectsConfiguration('claudeAccountSwitcher') || e.affectsConfiguration('claudeCode.environmentVariables')) refresh();
    }),
    vscode.workspace.onDidChangeWorkspaceFolders(() => refreshAll()),
    vscode.commands.registerCommand('claudeAccountSwitcher.help', () => showHelp(helpDeps)),
    vscode.commands.registerCommand('claudeAccountSwitcher.switch', () => pickAndSwitch(log)),
    vscode.commands.registerCommand('claudeAccountSwitcher.switchTo', (i) => {
      const a = getAccounts()[i];
      if (a) return switchTo(a, log);
    }),
    vscode.commands.registerCommand('claudeAccountSwitcher.rename', (arg) => renameAccount(arg)),
    vscode.commands.registerCommand('claudeAccountSwitcher.addAccount', () => addAccount(log)),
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
  const HELP_VERSION = '1.2';
  if (context.globalState.get('helpShown') !== HELP_VERSION) {
    context.globalState.update('helpShown', HELP_VERSION);
    showHelp(helpDeps);
  }
}

function deactivate() {}

module.exports = {
  activate,
  deactivate,
  _test: { expandHome, samePath, targetDir, realDir, currentDir, findAccount, withAccount, startDir, suggestAccount, nameProblem, folderProblem, ago, accountList, accountLabel, DEFAULT_ACCOUNTS },
};
