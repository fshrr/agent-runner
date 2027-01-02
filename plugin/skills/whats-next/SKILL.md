---
name: whats-next
description: Finds what the agents need from you and walks through it, most important first. Use for "what needs me", "what's next", or reviewing and approving agent work.
---

# What needs me next

Read `agent-runner.json` in the repo root for the Linear team, the status names and the GitHub repo. If a status isn't listed there, use Needs Input (input), Agent Ready (ready) and In Review (review).

Load the `unslop` and `agent-updates` skills before you write a comment, and follow them in it.

1. Collect tickets in the input status, and open PRs that aren't waiting on the agent, whose branch starts with `agent/`. Order them: urgent first, then PRs ready to test, then priority, then oldest.
2. Say how many are waiting, then take the first one.
3. Explain it in plain English: what it's about, what the agent found, and the one decision needed. Say what you would do. Show the recording or PR link if there is one. When a picture would explain the plan better than words, make one.
   If the ticket has a "## Plan" comment, that is a feature plan. Show the newest one with the `plan-page` skill. Put their comments on the ticket if they want changes.
4. Talk it through. Check the code if they ask something the ticket doesn't answer.
5. When they decide, write the decision and the reason on the ticket or PR, because the agent only sees what is written there:
   - **Approved:** write the comment, then move the ticket to the ready status.
   - **Changes or answers:** just write the comment. The agent carries on from it.
   - **PR feedback:** comment on the PR. Its demo link is in a comment there.
   - **Not worth doing:** cancel the ticket.
6. Offer the next one.

Approve only when they clearly say so. Never merge a PR for them.
