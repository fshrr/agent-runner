# What keeps the agents contained, and what doesn't

**In place**

- Claude and Codex are started without the Linear sign-in or GitHub token. The runner does all pushing, PRs and ticket changes itself.
- Claude can only run the commands in the project's `allowedTools`, search the web, and look up documentation with Context7. Codex reviews in a read-only sandbox.
- The project's settings are read from the default branch, so a ticket's own changes can't loosen them.
- Files matching `risky` need a person's approval, checked again on the finished code. Approval only covers the files that were named when it was given.
- Only GitHub logins listed in `people` can start work by commenting on a PR. In Linear, anyone who can edit tickets can start work, so treat Linear access as access to the agents.
- Each project has its own container, database, sign-ins and GitHub token. The containers can't use Docker, or reach your home network, your tailnet, Plannotator or your chats.
- The webhook receiver is the only part open to the internet. It holds nothing but the two webhook secrets, and all it can do is make the runners look sooner.
- Demos run under a user with no power over the rest of the machine. They can use the internet, but not your network. Their compose file always comes from the default branch. PRs from forks never get one.

**Not in place**

- Tests and builds run code that Claude wrote, as the same user as the runner. Inside its container, that code could read that project's sign-ins and keys, and send them somewhere. So use a GitHub token limited to that one repo, and staging test accounts only. Never production keys.
- Claude and Codex themselves can read anything in the project's container.
- Claude's web and documentation searches go to outside services. It's told to keep private details out of them, but nothing enforces that.
- The projects share a small folder that divides up the agents. One project could use it to slow another down.

**Changes to Docker's protections**

Codex builds its own sandbox, which Docker blocks by default. `docker/seccomp.json` is Docker's default profile plus the seven system calls Codex needs. In return, code in the container can reach more of the Linux kernel, so keep the VM updated and don't run other important things on it.

Ubuntu 24.04 and later also block this in another way. Use Debian 13, or `agents check` will fail on Codex's sandbox.
