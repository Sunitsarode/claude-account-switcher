# Changelog

## 1.1.1

- Fix: the status bar could show "Claude: Custom folder" while the main account was in use. This happened when VS Code lost the account list setting, for example after another copy of the extension was uninstalled without reloading the window. The extension now falls back to the three default accounts, and shows "Default (~/.claude)" rather than "Custom folder" when no account folder is set.

## 1.1.0

- New **Claude Accounts** panel in the activity bar: accounts, and the three steps to move work to another account.
- `/handoff` and `/handoff-continue` Claude Code commands, installed into each account and kept up to date.
- **How it works** page with a workflow diagram and a button for each step. Opens once after installing.
- Switching offers to write a handoff first, and afterwards opens a new chat with `/handoff-continue` typed in.

## 1.0.0

- First release: switch the official Claude Code extension between accounts from the status bar, each account with its own config folder.
