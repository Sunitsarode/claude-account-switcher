// The /handoff and /handoff-continue Claude Code commands, installed as skills into
// each account's config folder (<folder>/skills/<name>/SKILL.md).
// No vscode dependency, so it can be tested and run from Node.

const fs = require('fs');
const path = require('path');

const HANDOFF_FILE = 'SESSION_HANDOFF.md';
const MARKER =
  '<!-- Installed by Account Switcher for Claude Code. Updates replace this file; delete this line to keep your own changes. -->';

const HANDOFF_PROMPT = `I'm about to switch to another Claude account. Write a handoff so a new session can continue this work without me explaining it again.

Create or replace ${HANDOFF_FILE} in the project root. The new session will see CLAUDE.md, but not this conversation and not your memory notes, so put everything it needs in the file:

1. Goal: what I asked for in this conversation, in my own words where it matters.
2. Done: what is finished and checked, with file paths.
3. In progress: the exact task underway, what is half-done, and the next concrete step (file, function or command).
4. Decisions: choices made and why, including what I decided or rejected, so they are not reopened.
5. Must not change: rules from me or from your memory notes that CLAUDE.md does not already say.
6. Tests: what you ran and the results; anything still failing, with the error message.
7. Open questions that are waiting on me.
8. Git: branch, \`git status --short\`, and one line on each uncommitted change.

Be specific: paths, function names, commands, error messages. Skip anything CLAUDE.md or the spec files already say. No passwords, tokens or secrets. Don't change any other file and don't commit.

When it's written, tell me in one line that the handoff is ready and what the next step is, and remind me to switch account and run /handoff-continue in a new chat.`;

const CONTINUE_PROMPT = `I'm continuing work started in another Claude session. Read CLAUDE.md (if the project has one), then ${HANDOFF_FILE} in the project root. Open other files only when the handoff or the task needs them. If ${HANDOFF_FILE} doesn't exist, tell me and stop.

Before changing anything:
1. Run \`git status\` and \`git log --oneline -5\` and check they match the handoff.
2. Tell me in 3–4 lines what the current task and next step are.

If everything matches, continue from the next step in the handoff without waiting for me. Don't redo finished work or reopen decisions recorded there. If the handoff is unclear or doesn't match the code, ask me instead of guessing. After each significant step, update ${HANDOFF_FILE}.`;

const skill = (name, description, prompt) =>
  `---
name: ${name}
description: ${description}
disable-model-invocation: true
---

${MARKER}

${prompt}

Extra notes from me, if any: $ARGUMENTS
`;

const SKILLS = {
  handoff: skill(
    'handoff',
    `Write ${HANDOFF_FILE} so another Claude account or a new session can continue this work. Run before switching accounts.`,
    HANDOFF_PROMPT,
  ),
  'handoff-continue': skill(
    'handoff-continue',
    `Continue work from ${HANDOFF_FILE}, written by another session or Claude account.`,
    CONTINUE_PROMPT,
  ),
};

// Installs or updates the skills in one config folder.
// Never touches a skill file without our marker (the user's own, or edited by them).
// Returns { created: [...], updated: [...], kept: [...] } by skill name.
function ensureSkills(configDir) {
  const result = { created: [], updated: [], kept: [] };
  for (const [name, content] of Object.entries(SKILLS)) {
    const file = path.join(configDir, 'skills', name, 'SKILL.md');
    let existing = null;
    try {
      existing = fs.readFileSync(file, 'utf8');
    } catch {
      existing = null;
    }
    if (existing === null) {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, content);
      result.created.push(name);
    } else if (existing.includes(MARKER) && existing !== content) {
      fs.writeFileSync(file, content);
      result.updated.push(name);
    } else {
      result.kept.push(name);
    }
  }
  return result;
}

module.exports = { HANDOFF_FILE, HANDOFF_PROMPT, CONTINUE_PROMPT, MARKER, SKILLS, ensureSkills };
