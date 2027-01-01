# Everything one project's agents need: the runner, Claude Code, Codex, GitHub's gh and a browser.
FROM node:24-bookworm-slim AS tools

ARG CLAUDE_VERSION=latest
ARG CODEX_VERSION=latest
ARG CTX7_VERSION=latest
# Anything else a project needs to build, such as "build-essential python3".
ARG EXTRA_PACKAGES=

RUN apt-get update \
	&& apt-get install -y --no-install-recommends bubblewrap ca-certificates curl git gnupg jq lsb-release procps ripgrep $EXTRA_PACKAGES \
	&& install -d /etc/apt/keyrings \
	&& curl -fsSL https://cli.github.com/packages/githubcli-archive-keyring.gpg -o /etc/apt/keyrings/github.gpg \
	&& curl -fsSL https://www.postgresql.org/media/keys/ACCC4CF8.asc -o /etc/apt/keyrings/postgres.asc \
	&& echo "deb [signed-by=/etc/apt/keyrings/github.gpg] https://cli.github.com/packages stable main" > /etc/apt/sources.list.d/github.list \
	&& echo "deb [signed-by=/etc/apt/keyrings/postgres.asc] https://apt.postgresql.org/pub/repos/apt $(lsb_release -cs)-pgdg main" > /etc/apt/sources.list.d/postgres.list \
	&& apt-get update \
	&& apt-get install -y --no-install-recommends gh postgresql-client-17 \
	&& rm -rf /var/lib/apt/lists/*

# The home folder is a volume, so tools live outside it and are updated by rebuilding.
# Changing this date fetches the newest versions instead of reusing an earlier build.
ARG TOOLS_FROM=
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0 DISABLE_AUTOUPDATER=1
RUN npm install -g @anthropic-ai/claude-code@$CLAUDE_VERSION @openai/codex@$CODEX_VERSION ctx7@$CTX7_VERSION \
	&& corepack enable \
	&& rm -rf /root/.npm \
	&& git config --system credential."https://github.com".helper '!gh auth git-credential' \
	&& git config --system user.name agent-runner \
	&& git config --system user.email agent-runner@users.noreply.github.com

COPY . /app
RUN chmod +x /app/src/main.ts && ln -s /app/src/main.ts /usr/local/bin/agent-runner
USER node
WORKDIR /home/node
CMD ["agent-runner", "run"]

FROM tools
ARG PLAYWRIGHT_CLI_VERSION=latest
ENV PLAYWRIGHT_BROWSERS_PATH=/opt/browsers PLAYWRIGHT_MCP_BROWSER=chromium PLAYWRIGHT_MCP_SANDBOX=false
USER root
RUN npm install -g @playwright/cli@$PLAYWRIGHT_CLI_VERSION \
	&& apt-get update \
	&& playwright-cli install-browser chromium --with-deps \
	&& playwright-cli install-browser ffmpeg \
	&& chmod -R a+rX /opt/browsers \
	&& rm -rf /var/lib/apt/lists/* /root/.npm
USER node
