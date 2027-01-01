---
name: record-browser
description: Records a short browser video that shows a bug or a change, with a visible cursor and a mark on every click. Use when recording the screen for a ticket or pull request.
---

# Recording the browser

Make one video. It shows the steps you list and nothing else. Do your other checks without recording.

1. Go through the steps once without recording, until you know every click works. Get signed in and onto the right page.
2. Record all the steps in one command, joined with `&&`, so the video has no long pauses. Start from the page where the steps begin:

   ```bash
   playwright-cli resize 1280 720 && \
   playwright-cli video-start <file>.webm --size=1280x720 && \
   playwright-cli video-show-actions --duration=900 --title-style="display: none" --point-style="width: 44px; height: 44px; border-radius: 50%; border: 4px solid #e11d48; background: rgba(225,29,72,.25)" && \
   playwright-cli click <target> && \
   playwright-cli click <target> && \
   playwright-cli video-stop
   ```

   For something that only happens on a phone, use 390 and 844.
3. Use `click` and `fill` for the steps, because only those show the cursor and the click. Don't use `run-code` or `eval`.
4. Don't add chapters, titles, captions or highlights. The steps in the comment do the explaining.

For a fix, record the same steps from the same starting page as the video that showed the bug, so the two can be compared.

## When a video can't show it

Videos only show what the page itself draws. These never appear in one, so the video would look like nothing happened:

- the calendar of a date field (`<input type="date">`) and the other built-in pickers
- the open list of a `<select>`
- file choosers, `alert` and `confirm` boxes

If the bug or the fix is about one of these, don't record. Save one `playwright-cli screenshot --filename=<file>.png` that shows it and give that path as the video. A screenshot does include the calendar of a date field. Look at the screenshot before you use it. If it doesn't show it either, give no file and say in the steps what you checked instead.
