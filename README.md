# agent-runner

Takes tickets from Linear to pull requests that Codex has already reviewed, using Claude Code and Codex on your own subscriptions. You approve plans, test the result and merge.

```mermaid
flowchart LR
    BUG[Bug] --> T[Claude reproduces it]
    FEAT[Feature] --> PL[Claude plans it, Codex reviews the plan]
    T -->|small and clear| B[Claude builds it]
    T -->|anything else| I[Needs Input: you reply or approve]
    PL --> I
    I -->|approved| B
    B --> K[Claude tries it in the running app]
    K --> C[Tests, then Codex review]
    C -->|problems| K
    C --> P[PR and demo: you test it]
    P -->|comments, failed checks, conflicts| K
    P -->|you merge| D[Done]
```

A ticket that depends on another one's open PR is built on top of it, as a stack. PRs that people open by hand get one Codex review comment that is kept up to date.

## What you do

| To | Do this |
| --- | --- |
| Report a bug | `report-bug` skill, or add the Bug label and move it to Needs Plan |
| Plan something bigger | `plan-project` skill |
| Go through what needs you | `whats-next` skill |
| Approve a plan or fix | Move the ticket to Agent Ready |
| Answer or ask for changes | Comment on the ticket or the PR |
| Take a ticket back | Move it to any other status, such as Backlog |

The runner only comments when there is something to see or decide, and mentions the people in `ping` when it needs a decision. It never merges or deploys. What it writes, and how it records videos, is set by the `agent-updates`, `record-browser` and `unslop` skills in `plugin/skills`. `smallest-change` keeps its code small. The runner adds them to every step that needs them. `src/messages.ts` lays out the comments.

## Where it runs

| Machine | What's on it |
| --- | --- |
| Agent VM | Your own chats and Plannotator. For each project, a container with the runner, Claude, Codex and a browser, and one with Postgres. A webhook receiver and a status page |
| Demo VM | One demo per PR stack, under a separate user with its own limited Docker |

## Set up the agent VM

Use a fresh Debian 13 VM with 4 cores, 16 GB of memory and 80 GB of disk, and clone this repo on it.

1. Run `./setup/agent-vm.sh` and follow what it prints.
2. In the project's repo, add `agent-runner.json` (the settings are described in `src/config.ts`) and tell agents in `AGENTS.md` how to reach staging.
3. For each project:

   ```bash
   agents add my-app          # then fill in the file it names
   agents sign-in my-app
   agents setup-linear my-app # adds missing statuses to the team
   agents check my-app
   agents once my-app         # one step on one ticket, to see it work
   ```

4. Start everything with `agents up`. It comes back by itself after a restart, and updates every Sunday night.

Add the skills to your own chats, on any computer:

```bash
claude plugin marketplace add fshrr/agent-runner
claude plugin install agent-runner@agent-runner
```

Set `TOTAL_AGENTS` in `~/.profile` to change how many agents may run at once across all projects (2 by default).

### Status page and webhooks

```bash
sudo tailscale serve --bg --https=8443 http://127.0.0.1:8081   # status page, for your own devices
sudo tailscale funnel --bg --https=443 http://127.0.0.1:8080   # webhooks, open to the internet
```

Put a long random secret for each service in `~/agents/webhooks.env`, then run `agents up`. Add the webhooks with the same secrets:

- **Linear**, at `/linear`: issues, comments and issue labels
- **GitHub**, at `/github`, as `application/json`: pull requests, reviews, review comments, issue comments, check suites and pushes

They only make the runner look sooner. If one is missed, the next regular check finds the change.

## Set up demos

On the demo VM, clone this repo and run `sudo ./setup/demo-vm.sh`. The project needs a compose file, named under `demo` in `agent-runner.json`. It gets `DEMO_NAME`, `DEMO_URL`, `DEMO_SOURCE` (the PR's code) and `DEMO_FILES` (the default branch's code).

The top PR of each stack gets a demo. Add the `demo` label to a PR in the middle of a stack to get one there too.

## Before leaving it unattended

Read `docs/security.md`.

## Tests

`npm test` runs whole tickets through the runner with real git and stand-ins for Claude, Codex, GitHub, Linear and Docker.
