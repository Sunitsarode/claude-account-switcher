# Shreem Accounts & Handoff for Claude Code

Keep several Claude Code accounts signed in, for example personal and work, and switch between them with one click in the VS Code status bar. Hand your work from one account to another with the `/handoff` and `/handoff-continue` commands it adds.

> **Not affiliated with Anthropic.** This is an independent extension. "Claude" and "Claude Code" are trademarks of Anthropic. It works alongside the official [Claude Code extension](https://marketplace.visualstudio.com/items?itemName=anthropic.claude-code), which it needs.

## How it works

It uses Claude Code's documented [`CLAUDE_CONFIG_DIR`](https://code.claude.com/docs/en/authentication) setting. Each account gets its own config folder, and each folder keeps its own login, settings and session history. You sign in to each account once. After that, switching needs no new sign-in until that account's login expires.

## Use

1. Click **Claude: Account 1** in the status bar (bottom left), or run **Claude Accounts: Switch Account** from the Command Palette (Ctrl+Shift+P).
2. Pick an account.
3. Open a new Claude Code session. The first time you use an account, Claude Code asks you to sign in.

The switch applies to **new** sessions. Sessions that are already open keep their account. If the Claude panel still shows the old account, click **Reload Window** in the message. Reloading stops any running Claude session, including a Remote Control session.

## Move work to another account

Accounts don't share chats or memory, so work passes over through a file, `SESSION_HANDOFF.md`, in your project. The **Claude Accounts** panel (its icon is in the activity bar on the left) walks you through it, and **How it works** in that panel opens this page:

![Workflow: write handoff, SESSION_HANDOFF.md, switch account, continue in a new chat](images/workflow.png)

```
Account 1 (your work)          your project              Account 2 (new chat)
  /handoff  ───────────►  SESSION_HANDOFF.md  ───────────►  /handoff-continue
             1. write                         2. switch     3. continue
```

1. **Write handoff.** Copies `/handoff` and puts the cursor in your Claude chat. Paste it (Ctrl+V) into the chat that has your work and press Enter. Claude writes `SESSION_HANDOFF.md`: goal, what's done, what's in progress, the next step, decisions, open questions and git status.
2. **Switch account.** Choose the other account. If you haven't written a handoff in the last 30 minutes, it offers to do that first.
3. **Continue in a new chat.** Opens a new Claude Code chat with `/handoff-continue` typed in. Press Enter: Claude reads the handoff, checks git, tells you what it's about to do, and carries on.

The panel also shows when `SESSION_HANDOFF.md` was last updated. Write the handoff before your usage limit runs out: once it has, that account can't write anything.

You can type `/handoff` and `/handoff-continue` yourself too, in the VS Code panel or in the `claude` terminal CLI. The extension installs them into each account's folder (`<folder>/skills/`) and keeps them up to date. To use your own wording, edit the file and delete its first comment line; it will then never be replaced. To stop the installing, turn off `claudeAccountSwitcher.installCommands`.

## Accounts

| Account | Config folder |
|---|---|
| Account 1 | `~/.claude` (the default: your existing history, memory and settings) |
| Account 2 | `~/.claude-account2` |
| Account 3 | `~/.claude-account3` |

To rename accounts or add more, edit `claudeAccountSwitcher.accounts` in your user settings, for example:

```json
"claudeAccountSwitcher.accounts": [
  { "name": "Personal", "configDir": "" },
  { "name": "Work", "configDir": "~/.claude-work" }
]
```

Leave `configDir` empty for your main account. Don't set it to `~/.claude`: Claude Code treats an explicit `CLAUDE_CONFIG_DIR` differently from the default (it moves `.claude.json` into that folder), so the extension treats `~/.claude` as "default" and sets no variable.

## What it changes

- The `claudeCode.environmentVariables` user setting, and only its `CLAUDE_CONFIG_DIR` entry. Other variables in that setting and all other settings are left alone.
- It creates the account folder if it doesn't exist, and adds `skills/handoff/` and `skills/handoff-continue/` in it.
- When you click **Write handoff**, it puts `/handoff` on your clipboard.

It never reads, copies, sends or changes passwords, tokens or credential files. Signing in happens in the official Claude Code extension.

## Good to know

- **History is per account.** A conversation started under one account isn't listed under another. Use the handoff steps above to carry work across.
- `SESSION_HANDOFF.md` is a normal file in your project. Add it to `.gitignore` if you don't want to commit it.
- **The terminal CLI is separate.** `claude` in a terminal uses `~/.claude` unless you set `CLAUDE_CONFIG_DIR` there yourself.
- **Remote Control** (`/remote-control`) shows a session only in the Claude app signed in to that session's account.
- Use each account under Anthropic's terms. Plans' usage limits assume ordinary individual use: see the [Consumer Terms](https://www.anthropic.com/legal/consumer-terms) and [Usage Policy](https://www.anthropic.com/legal/aup).

## Uninstall

Switch back to Account 1 first, so no `CLAUDE_CONFIG_DIR` is left set, then uninstall from the Extensions view. The account folders and the `/handoff` commands in them stay; delete them yourself if you no longer need them.

## Develop

```
npm test           # run the tests
npm run icon       # redraw images/icon.png
npm run package    # build the .vsix
code --install-extension shreem-claude-accounts-handoff-1.1.0.vsix
```

## Release a new version

Publishing is automatic from GitHub, with no stored token (Marketplace Trusted Publishing):

1. Raise `"version"` in `package.json`, for example to `1.1.1`.
2. Add a `## 1.1.1` section to `CHANGELOG.md`.
3. Commit, then tag and push:
   ```
   git tag v1.1.1
   git push origin main --tags
   ```

The **Publish** workflow runs the tests, checks the tag matches `package.json` and the changelog, publishes to the Marketplace, and creates a GitHub Release with the `.vsix` attached. To check the build without publishing, run the workflow by hand from the Actions tab with **publish** off.

## License

MIT
