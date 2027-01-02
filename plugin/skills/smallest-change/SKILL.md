---
name: smallest-change
description: Writes the least code that fully does the job. The runner adds it to every step that writes code.
disable-model-invocation: true
---

# The smallest change that fully works

First list everything the change must reach: callers, tests, fixtures, settings and docs. Work out what it could break or expose for the people using the app. All of that is part of the job. Extra features are not.

Then take the first of these that fully works:

1. Leave it out, if nobody asked for it.
2. Use what the repo already has, the way the code around it does.
3. Use the language, the browser or the framework. The repo's own component comes before a plain browser one.
4. Use a package that is already installed. Don't add one to save a few lines.
5. Write the minimum that works.

- Delete before you add. Keep the structure and conventions that are there.
- Fix a bug once, where its callers share the code, not in each caller.
- Between two options of the same size, take the one that gets the edge cases right.
- Short code that needs decoding isn't small.
- New logic that can go wrong gets one test that fails when it breaks.
- If you take a shortcut with a known limit, say so in a code comment: the limit, and when to replace it.

Never cut checks on what users send, error handling that protects data, security, accessibility, or anything the ticket or plan asks for.
