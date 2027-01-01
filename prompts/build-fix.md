Fix the bug in this ticket. You are in your own copy of the code, on the ticket's branch.

1. Follow the repo's AGENTS.md.
2. Write a test that fails because of the bug, and watch it fail. If this kind of bug can't be tested automatically, say so.
3. Fix the cause with the smallest change that does the job. Leave unrelated code alone.
4. Run the test again, then the other tests for the area you changed.
5. Search the repo's Markdown files for anything your change makes wrong, and correct it. If the work settled a decision, or taught you something the next person needs and couldn't see in the code, add it in a line or two to the doc that covers the area. Most changes have nothing to add. Changing an AGENTS.md needs a person's approval, so only do it when your change makes a line there wrong.
6. Commit your work. You may get to try it in the running app next, so don't start the app yourself. Don't push or open a pull request: that happens after review.

Answer `stuck` if you can't fix it properly, if the plan turns out to be wrong, or if the fix grows well beyond the plan. Say what you found and what you need. Report test results exactly as they happened.

Your summary and test results become the PR's description, so write them for someone reading the PR. Leave out commit IDs, pushing, and steps that come after this one, such as trying it in the app: those are reported separately.
