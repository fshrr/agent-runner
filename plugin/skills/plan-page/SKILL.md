---
name: plan-page
description: Opens a written plan as a page the user can read, comment on and approve. Use when a plan is long enough that marking it up beats talking about it in chat, or when they ask to see or comment on a plan.
---

# Show a plan as a page

1. Save the plan as a Markdown file outside the repo. Use Mermaid for flows. Keep the plan's own words if it came from a ticket.
2. Run this in the background, because it waits until they finish:

   ```bash
   plannotator annotate <file> --gate --json --result-file <file>.result.json
   ```

3. Tell them it's open, with the link it prints. If the link says `localhost` and they are on another device, give them this machine's Tailscale name with the same port.
4. When it finishes, read the result file. It says whether they approved, and has their comments.

Treat it as approved only if the result clearly says so. If they closed the page or the result is unclear, ask in the chat.

If `plannotator` isn't installed, show the plan in the chat and take comments there.
