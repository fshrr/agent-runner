---
name: report-bug
description: Files a bug in Linear for the agents to fix. Use when someone describes something broken in the app, wants to note a bug quickly, or wants to work on a bug right now.
---

# Report a bug

Read `agent-runner.json` in the repo root for the Linear team, the bug label and the status names. If a status isn't listed there, use Needs Plan (queue), Needs Input (input) and Agent Ready (ready).

Load the `unslop` and `agent-updates` skills before you write anything, and follow them in the ticket.

Search Linear for the same bug first. If it's already there, say so and add any new details to that ticket instead.

## Quick note (the default)

Create the ticket and finish. Don't investigate, and don't ask questions unless you can't tell what is broken.

- Title: what goes wrong, in the reporter's terms.
- Description: what they did, what happened, what they expected. Use only what they told you, and include any link or recording.
- Label: the bug label. Status: the queue status.
- Priority: Urgent only if they say so, or if people can't sign in, pay or use the app at all. Otherwise use what they say, or leave it empty.

Reply with the ticket link and one line saying the agents will pick it up.

## Work on it now

Use this when they ask to look at it together or right away.

1. Create the ticket the same way, but leave it in Backlog so the runner doesn't start on it too.
2. Reproduce the bug on staging in a browser, as the repo's AGENTS.md describes. Show them what you see, and ask when you're unsure.
3. Once you agree on the cause and the fix, write both on the ticket. The agents start from the ticket, not from this chat.
4. If they approve the fix, move the ticket to the ready status. If not, ask whether to queue it or leave it.
