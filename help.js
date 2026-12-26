// "How it works" page: a workflow diagram of moving work from one account to
// another, with a button for each step. Uses the VS Code theme colours.

const vscode = require('vscode');
const crypto = require('crypto');

let panel; // one page at a time

function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

// deps: { state(): { account, file }, run(step) }
function showHelp(deps) {
  if (panel) {
    panel.reveal();
    update(deps);
    return;
  }
  panel = vscode.window.createWebviewPanel('claudeAccounts.help', 'How it works: Claude Accounts', vscode.ViewColumn.Active, {
    enableScripts: true,
    localResourceRoots: [],
  });
  panel.onDidDispose(() => (panel = undefined));
  panel.webview.onDidReceiveMessage((m) => {
    if (m && typeof m.step === 'string') deps.run(m.step);
  });
  update(deps);
}

function update(deps) {
  if (panel) panel.webview.html = html(panel.webview, deps.state());
}

const arrow = `<svg class="arrow" viewBox="0 0 40 24" aria-hidden="true"><path d="M2 12h32M26 4l9 8-9 8" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

function html(webview, { account, file }) {
  const nonce = crypto.randomBytes(16).toString('base64');
  const fileOk = file && file !== 'not written yet' && file !== 'no folder open';
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}';">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>How it works</title>
<style nonce="${nonce}">
  body { font-family: var(--vscode-font-family); color: var(--vscode-foreground); padding: 8px 24px 32px; max-width: 1100px; line-height: 1.5; }
  h1 { font-size: 1.5em; font-weight: 600; margin: 16px 0 4px; }
  h2 { font-size: 1.1em; font-weight: 600; margin: 32px 0 8px; }
  p.lead { color: var(--vscode-descriptionForeground); margin: 0 0 20px; }
  .now { display: inline-flex; gap: 8px; align-items: center; padding: 4px 10px; border-radius: 12px;
         background: var(--vscode-badge-background); color: var(--vscode-badge-foreground); font-size: .9em; }
  .flow { display: grid; grid-template-columns: 1fr 40px 1fr 40px 1fr 40px 1fr; align-items: stretch; gap: 0; margin-top: 20px; }
  .arrow { width: 40px; height: 24px; align-self: center; color: var(--vscode-descriptionForeground); }
  .card { border: 1px solid var(--vscode-panel-border, var(--vscode-widget-border, #8884)); border-radius: 8px; padding: 14px;
          background: var(--vscode-editorWidget-background); display: flex; flex-direction: column; gap: 6px; }
  .card.file { border-style: dashed; }
  .who { font-size: .8em; text-transform: uppercase; letter-spacing: .04em; color: var(--vscode-descriptionForeground); }
  .num { display: inline-flex; width: 22px; height: 22px; border-radius: 50%; align-items: center; justify-content: center;
         background: var(--vscode-button-background); color: var(--vscode-button-foreground); font-weight: 600; font-size: .85em; margin-right: 6px; }
  .title { font-weight: 600; display: flex; align-items: center; }
  .card p { margin: 0; color: var(--vscode-descriptionForeground); font-size: .92em; }
  code { white-space: nowrap; font-family: var(--vscode-editor-font-family); background: var(--vscode-textCodeBlock-background); padding: 1px 5px; border-radius: 4px; }
  .status { font-size: .85em; }
  .status.ok { color: var(--vscode-testing-iconPassed, var(--vscode-foreground)); }
  .status.missing { color: var(--vscode-editorWarning-foreground, var(--vscode-foreground)); }
  button { margin-top: auto; align-self: flex-start; border: none; border-radius: 4px; padding: 6px 12px; cursor: pointer; font: inherit;
           background: var(--vscode-button-background); color: var(--vscode-button-foreground); }
  button:hover { background: var(--vscode-button-hoverBackground); }
  button.secondary { background: var(--vscode-button-secondaryBackground); color: var(--vscode-button-secondaryForeground); }
  button.secondary:hover { background: var(--vscode-button-secondaryHoverBackground); }
  button:focus-visible { outline: 1px solid var(--vscode-focusBorder); outline-offset: 2px; }
  ul { margin: 0; padding-left: 20px; }
  li { margin: 4px 0; }
  @media (max-width: 760px) {
    .flow { grid-template-columns: 1fr; }
    .arrow { transform: rotate(90deg); justify-self: center; margin: 4px 0; }
  }
</style>
</head>
<body>
  <h1>Move your work to another Claude account</h1>
  <p class="lead">Accounts don't share chats or memory. Your work passes over in a file, <code>SESSION_HANDOFF.md</code>, in your project.</p>
  <span class="now">Account for new chats in this window: <strong>${esc(account || 'Custom folder')}</strong></span>

  <div class="flow" role="list" aria-label="Workflow">
    <div class="card" role="listitem">
      <span class="who">Account with your work</span>
      <span class="title"><span class="num">1</span>Write handoff</span>
      <p>In the chat that has your work, run <code>/handoff</code>. Do it before your usage limit runs out.</p>
      <button data-step="write">Write handoff</button>
    </div>
    ${arrow}
    <div class="card file" role="listitem">
      <span class="who">File in your project</span>
      <span class="title">SESSION_HANDOFF.md</span>
      <p>Goal, what's done, what's in progress, the next step, decisions, open questions, git status.</p>
      <span class="status ${fileOk ? 'ok' : 'missing'}">${esc(file || 'no folder open')}</span>
      <button class="secondary" data-step="open">Open file</button>
    </div>
    ${arrow}
    <div class="card" role="listitem">
      <span class="who">Status bar or panel</span>
      <span class="title"><span class="num">2</span>Switch account</span>
      <p>Pick the other account for this window. New chats use it; open chats keep theirs. First time only: sign in.</p>
      <button data-step="switch">Switch account</button>
    </div>
    ${arrow}
    <div class="card" role="listitem">
      <span class="who">Other account, new chat</span>
      <span class="title"><span class="num">3</span>Continue</span>
      <p>A new chat opens with <code>/handoff-continue</code> typed in. Press Enter: Claude reads the handoff, checks git and carries on.</p>
      <button data-step="continue">Continue in new chat</button>
    </div>
  </div>

  <h2>Good to know</h2>
  <ul>
    <li>Each VS Code window keeps its own account, so two windows can use two accounts at the same time. A new window starts with the account you picked last.</li>
    <li>Add as many accounts as you need with <strong>Add account...</strong> in the Claude Accounts panel or the Switch Account list.</li>
    <li>Change an account's display name with the pencil button next to it in the Claude Accounts panel.</li>
    <li>Write the handoff <strong>before</strong> the limit runs out. Once it has, that account can't write anything.</li>
    <li>You can also type <code>/handoff</code> and <code>/handoff-continue</code> yourself, in VS Code or in the <code>claude</code> terminal.</li>
    <li>If the Claude panel still shows the old account after switching, reload the window. Reloading stops any running Claude chat, including Remote Control.</li>
    <li>Use each account under Anthropic's terms. Plan usage limits assume ordinary individual use.</li>
  </ul>

<script nonce="${nonce}">
  const vscode = acquireVsCodeApi();
  document.querySelectorAll('button[data-step]').forEach((b) =>
    b.addEventListener('click', () => vscode.postMessage({ step: b.dataset.step })));
</script>
</body>
</html>`;
}

module.exports = { showHelp, refreshHelp: update, _html: html };
