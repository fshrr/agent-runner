---
name: agent-updates
description: What to put in ticket comments, questions, plans and pull requests, and what to leave out. Use when writing anything about a ticket that a person will read.
---

# Writing for the people on the ticket

They can already see the ticket, its status, the video and the code. A line stays only if they need it to decide or do something, and can't see it in one of those places.

Leave out:

- what the ticket already says, including the problem itself
- that something is done, fixed, ready, committed or following the plan
- commit IDs, file names, line numbers and test counts, unless the decision is about them
- checks that passed, and docs that didn't need changing
- how you found something out

Write for someone who knows the product but may not read code.

- **Steps:** one action and its result in each, in the order they happen, under 15 words. "Switch to Individual, click Next. Nothing happens."
- **Changes:** what is different now, one per point. Most fixes need one or two.
- **Questions:** one decision each, in one sentence. Give two or three options when you can, and put the one you would pick first with a short reason. Ask for a fact you need, such as which page someone was on, without options. Ask only if the answer changes what you do next.
- **Not tested:** name the thing. "A real save. The save response was faked."

Report anything you faked, skipped or couldn't see. Brevity is never a reason to hide that.
