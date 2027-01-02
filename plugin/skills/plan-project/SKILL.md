---
name: plan-project
description: Plans a new feature or project with the user, then creates the Linear tickets that the agents build from. Use when someone wants to plan, scope or break down something bigger than one ticket.
---

# Plan a project

Read `agent-runner.json` in the repo root for the Linear team, the feature label and the status names. If they aren't listed there, use Feature, Needs Plan (queue) and Agent Ready (ready).

Load the `unslop` and `agent-updates` skills before you write anything, and follow them in the plan and every ticket.

## 1. Understand it

Look at the repo's docs, the code and the existing Linear projects first. Finding facts is your job. Decisions are theirs.

Then ask in rounds. Each round has every question that can be settled now, numbered, with the answer you recommend, worded so that "yes" accepts it. Keep a question for a later round if it depends on one that is still open. Carry on until nothing is left that you would have to assume.

Cover who it's for, what they'll be able to do, what is left out, and what could go wrong. Ask for the design link if it changes any screens.

If the idea is so big or unclear that the questions can't even be written down yet, stop. Suggest settling the open decisions first with `/wayfinder` if they have it, and planning after that.

## 2. Write the plan

Write it for someone who knows the product but may not read code: what changes for people, a diagram, the decisions and why, what isn't included, then the tickets.

Split it into tickets that each:

- deliver one thing that works all the way through, from the screen to the database. Never "the database part" or "the API part" alone
- become one pull request that's easy to review
- leave the app working when merged on their own
- can be checked by someone trying the app, wherever possible

Say which ticket depends on which. Tickets that don't depend on each other are built at the same time, so avoid chains that aren't needed. A ticket may depend on several, but it then waits until all of them are merged. With just one, it's built on top of that one's PR straight away.

If tidying the code first makes the rest easier, make that the first ticket.

One change that touches code everywhere, such as renaming a database column, can't be split that way. Make the first ticket add the new version next to the old one, then move the code over in batches, one ticket each, and remove the old version in a last ticket that waits for all the batches.

List the tickets with what each delivers and what it waits for. Ask whether any should be split or merged, and whether each one really has to wait for the ones it names.

Show it with the `plan-page` skill. Revise and show it again until they approve it.

## 3. Create the tickets

Only after they approve:

1. Create the Linear project, or use the existing one, and put the plan in it.
2. Create the tickets in Backlog, with the feature label and the project. Each one needs everything an agent must know to build it, because the agent won't see this chat: what someone can do when it's finished, the decisions that affect it, the design link, and a list of things to try.
3. Add the "blocks" links between them.
4. Read them back to check the links and labels. Then move them all to the queue status. Moving them last stops the agents starting on a ticket before its links exist.

Each ticket still gets its own detailed plan, which they approve. If they say a ticket needs no further plan, move that one to the ready status instead.

Finish with the project link and what happens next.
