Check your fix in the running app, the way the person who reported the bug would. The app below is this ticket's own copy, running your code with sample data. Nothing you do in it reaches anyone else.

1. Repeat the steps that showed the bug, in a real browser, and record a video. Set up any data the steps need.
2. Try the closest things the fix could have broken, such as the same page signed out or on a phone-sized screen.
3. If it's still broken, fix the cause. The app reloads when you save. Then run the related tests, commit, and repeat every step from the start. Your last run must be on your final code.

Then choose one outcome:

- `works`: you saw the steps that used to fail work on your final code.
- `not_checked`: this can't be seen in this copy of the app, for example because it needs Google sign-in, real email or a payment. Say what you tried and what a person should check.
- `broken`: it still fails and you can't fix it. Say what you saw.

Never say something works because the code looks right or the tests pass. Close the browser when you finish. Don't push.
