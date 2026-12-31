#!/bin/bash
# Sets up a fresh Debian 13 VM for your own chats and the agent containers. Run as your own user, not root:
#   ./setup/agent-vm.sh
# Safe to run again. It asks for sudo, and changes the firewall as described in docs/security.md.
set -euo pipefail
[ "$(id -u)" != 0 ] || { echo "Run this as your own user, not root" >&2; exit 1; }
[ "$(id -u)" = 1000 ] || { echo "Your user id must be 1000, to match the user inside the containers" >&2; exit 1; }
app=$(cd "$(dirname "$0")/.." && pwd)

sudo apt-get update
sudo apt-get install -y ca-certificates curl git jq nftables tmux unattended-upgrades
command -v docker >/dev/null || curl -fsSL https://get.docker.com | sudo sh
command -v tailscale >/dev/null || curl -fsSL https://tailscale.com/install.sh | sudo sh
command -v claude >/dev/null || curl -fsSL https://claude.ai/install.sh | bash
command -v plannotator >/dev/null || curl -fsSL https://plannotator.ai/install.sh | bash
sudo usermod -aG docker "$USER"

# Containers may use the internet, but not your home network, your tailnet or this machine's own services.
# Plannotator has no login, so only this machine and your tailnet can open it.
sudo tee /etc/nftables-agents.conf >/dev/null <<'EOF'
table inet agents
delete table inet agents
table inet agents {
	chain forward {
		type filter hook forward priority -10; policy accept;
		ct state established,related accept
		iifname { "docker0", "br-*" } ip daddr { 10.0.0.0/8, 100.64.0.0/10, 169.254.0.0/16, 172.16.0.0/12, 192.168.0.0/16 } drop
		iifname { "docker0", "br-*" } ip6 daddr { fc00::/7, fe80::/10 } drop
	}
	chain input {
		type filter hook input priority -10; policy accept;
		ct state established,related accept
		iifname { "docker0", "br-*" } drop
		tcp dport 19432 iifname != { "lo", "tailscale0" } drop
	}
}
EOF
sudo tee /etc/systemd/system/agents-firewall.service >/dev/null <<'EOF'
[Unit]
Description=Keep agent containers off the home network
Before=docker.service
[Service]
Type=oneshot
RemainAfterExit=yes
ExecStart=/usr/sbin/nft -f /etc/nftables-agents.conf
[Install]
WantedBy=multi-user.target
EOF

# Every Sunday night: newest Claude Code, Codex and security fixes. Containers pick up where they left off.
sudo tee /etc/systemd/system/agents-update.service >/dev/null <<EOF
[Unit]
Description=Update the agent containers
[Service]
Type=oneshot
User=$USER
ExecStart=$app/setup/agents build
ExecStart=$app/setup/agents up
EOF
sudo tee /etc/systemd/system/agents-update.timer >/dev/null <<'EOF'
[Unit]
Description=Update the agent containers every week
[Timer]
OnCalendar=Sun 04:00
Persistent=true
[Install]
WantedBy=timers.target
EOF
sudo systemctl daemon-reload
sudo systemctl enable --now agents-firewall.service agents-update.timer
sudo ln -sf "$app/setup/agents" /usr/local/bin/agents

# Plannotator opens over Tailscale instead of in a browser on this machine, and never shares plans outside it.
grep -q PLANNOTATOR_REMOTE ~/.profile || printf '\nexport PLANNOTATOR_REMOTE=1 PLANNOTATOR_PORT=19432 PLANNOTATOR_SHARE=disabled\n' >>~/.profile

cat <<'EOF'

Done. Now:
1. sudo tailscale up
2. Log out and in again, so you can use Docker
3. claude        (your own sign-in, for your chats)
4. agents build
5. agents add <project>, then follow what it says
EOF
