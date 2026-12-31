---
name: plan-project
description: Plans a new feature or project with the user, then creates the Linear tickets that the agents build from. Use when someone wants to plan, scope or break down something bigger than one ticket.
---

# Plan a project

Read `agent-runner.json` in the repo root for the Linear team, the feature label and the status names. If they aren't listed there, use Feature, Needs Plan (queue) and Agent Ready (ready).

## 1. Understand it

Look at the repo's docs, the code and the existing Linear projects first, so you only ask what they can't tell you. Then talk it through, a few questions at a time, with your recommendation for each. Cover who it's for, what they'll be able to do, what is left out, and what could go wrong. Ask for the design link if it changes any screens.

## 2. Write the plan

Write it for someone who knows the product but may not read code: what changes for people, a diagram, the decisions and why, what isn't included, then the tickets.

Split it into tickets that each:

- become one pull request that's easy to review
- leave the app working when merged on their own
- can be checked by someone trying the app, wherever possible

Say which ticket depends on which. Tickets that don't depend on each other are built at the same time, so avoid chains that aren't needed. A ticket may depend on several, but it then waits until all of them are merged. With just one, it's built on top of that one's PR straight away.

Show it with the `plan-page` skill. Revise and show it again until they approve it.

## 3. Create the tickets

Only after they approve:

1. Create the Linear project, or use the existing one, and put the plan in it.
2. Create the tickets in Backlog, with the feature label and the project. Each one needs everything an agent must know to build it, because the agent won't see this chat: what someone can do when it's finished, the decisions that affect it, the design link, and a list of things to try.
3. Add the "blocks" links between them.
4. Read them back to check the links and labels. Then move them all to the queue status. Moving them last stops the agents starting on a ticket before its links exist.

Each ticket still gets its own detailed plan, which they approve. If they say a ticket needs no further plan, move that one to the ready status instead.

Finish with the project link and what happens next.
