# Changelog

## 1.3.1

- Fix: adding or renaming an account while another window changed the account list could undo the other window's change.
- Fix: **Add account** no longer accepts unsuitable folders. A new account's folder must be new, empty, or already used by Claude Code, and separate from other accounts' folders.

## 1.3.0

- **New name: Multiple Claude Switch** (was "Shreem Accounts & Handoff for Claude Code"), with a new logo. The extension ID is the same, so it updates in place and keeps your accounts and settings.
- **Add account.** Add as many accounts as you need from the panel, the Switch Account list, or **Claude Accounts: Add Account**. It asks for a name, suggests an unused folder, and offers to switch to the new account.

## 1.2.0

- **A different account in each window.** Each VS Code window now keeps its own Claude account, so two windows can run two accounts at the same time. A window remembers its account; a new window starts with the account picked last. `claude` in that window's terminals uses it too. To share one account across all windows as before, turn off `claudeAccountSwitcher.eachWindowOwnAccount`.
  - On first start, an account set for all windows (`CLAUDE_CONFIG_DIR` in `claudeCode.environmentVariables`) is taken over as each window's starting account and removed from that setting, because it would override every window. Reload windows that were open during the update.
  - The extension now starts with each window, before Claude Code, and no longer lists Claude Code as a dependency (a dependency always starts first). Install Claude Code yourself if you haven't; the extension reminds you.
- **Four accounts** by default: Account 4 uses `~/.claude-account4`.
- **Display names.** Accounts have a `displayName`, which you can change with the pencil button in the panel or **Rename Account (Display Name)**. The older `name` still works.

## 1.1.1

- Fix: the status bar could show "Claude: Custom folder" while the main account was in use. This happened when VS Code lost the account list setting, for example after another copy of the extension was uninstalled without reloading the window. The extension now falls back to the three default accounts, and shows "Default (~/.claude)" rather than "Custom folder" when no account folder is set.

## 1.1.0

- New **Claude Accounts** panel in the activity bar: accounts, and the three steps to move work to another account.
- `/handoff` and `/handoff-continue` Claude Code commands, installed into each account and kept up to date.
- **How it works** page with a workflow diagram and a button for each step. Opens once after installing.
- Switching offers to write a handoff first, and afterwards opens a new chat with `/handoff-continue` typed in.

## 1.0.0

- First release: switch the official Claude Code extension between accounts from the status bar, each account with its own config folder.
