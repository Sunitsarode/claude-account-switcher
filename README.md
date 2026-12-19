# Account Switcher for Claude Code

Keep several Claude Code accounts signed in, for example personal and work, and switch between them with one click in the VS Code status bar.

> **Not affiliated with Anthropic.** This is an independent extension. "Claude" and "Claude Code" are trademarks of Anthropic. It works alongside the official [Claude Code extension](https://marketplace.visualstudio.com/items?itemName=anthropic.claude-code), which it needs.

## How it works

It uses Claude Code's documented [`CLAUDE_CONFIG_DIR`](https://code.claude.com/docs/en/authentication) setting. Each account gets its own config folder, and each folder keeps its own login, settings and session history. You sign in to each account once. After that, switching needs no new sign-in until that account's login expires.

## Use

1. Click **Claude: Account 1** in the status bar (bottom left), or run **Claude Accounts: Switch Account** from the Command Palette (Ctrl+Shift+P).
2. Pick an account.
3. Open a new Claude Code session. The first time you use an account, Claude Code asks you to sign in.

The switch applies to **new** sessions. Sessions that are already open keep their account. If the Claude panel still shows the old account, click **Reload Window** in the message. Reloading stops any running Claude session, including a Remote Control session.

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

Only the `claudeCode.environmentVariables` user setting, and only its `CLAUDE_CONFIG_DIR` entry. Other variables in that setting and all other settings are left alone. It creates the account folder if it doesn't exist.

It never reads, copies, sends or changes passwords, tokens or credential files. Signing in happens in the official Claude Code extension.

## Good to know

- **History is per account.** A conversation started under one account isn't listed under another. To carry work across, keep notes in a file in your project, such as `SESSION_HANDOFF.md`, and ask the new session to read it.
- **The terminal CLI is separate.** `claude` in a terminal uses `~/.claude` unless you set `CLAUDE_CONFIG_DIR` there yourself.
- **Remote Control** (`/remote-control`) shows a session only in the Claude app signed in to that session's account.
- Use each account under Anthropic's terms. Plans' usage limits assume ordinary individual use: see the [Consumer Terms](https://www.anthropic.com/legal/consumer-terms) and [Usage Policy](https://www.anthropic.com/legal/aup).

## Uninstall

Switch back to Account 1 first, so no `CLAUDE_CONFIG_DIR` is left set, then uninstall from the Extensions view. The account folders stay; delete them yourself if you no longer need them.

## Develop

```
npm test           # run the tests
npm run icon       # redraw images/icon.png
npm run package    # build the .vsix
code --install-extension claude-account-switcher-1.0.0.vsix
```

## License

MIT
