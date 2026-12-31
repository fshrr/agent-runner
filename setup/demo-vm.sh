#!/bin/bash
# Lets a VM run PR demos under their own user, with a Docker that has no power over the rest of the machine.
#   sudo ./setup/demo-vm.sh
# Safe to run again. Needs Docker's own packages and Node 24 already installed.
set -euo pipefail
[ "$(id -u)" = 0 ] || { echo "Run this with sudo" >&2; exit 1; }
app=$(cd "$(dirname "$0")/.." && pwd)
command -v dockerd-rootless-setuptool.sh >/dev/null || { echo "Install docker-ce-rootless-extras first" >&2; exit 1; }
[ "$(node -p 'process.versions.node.split(".")[0]' 2>/dev/null || echo 0)" -ge 24 ] || { echo "Install Node 24 or later first" >&2; exit 1; }
apt-get install -y uidmap dbus-user-session slirp4netns nftables git gh systemd-container

id demos >/dev/null 2>&1 || useradd --create-home --shell /bin/bash demos
uid=$(id -u demos)
loginctl enable-linger demos

# Lets the demos' Docker enforce memory and CPU limits, and caps everything it runs together.
mkdir -p /etc/systemd/system/user@.service.d "/etc/systemd/system/user-$uid.slice.d"
printf '[Service]\nDelegate=cpu cpuset io memory pids\n' >/etc/systemd/system/user@.service.d/delegate.conf
printf '[Slice]\nMemoryMax=%s\nCPUWeight=20\n' "${DEMO_MEMORY:-12G}" >"/etc/systemd/system/user-$uid.slice.d/limits.conf"

# Demos may use the internet, but not your home network, your tailnet or anything else on this machine.
cat >/etc/nftables-demos.conf <<EOF
table inet demos
delete table inet demos
table inet demos {
	chain output {
		type filter hook output priority -10; policy accept;
		meta skuid != $uid accept
		ct state established,related accept
		udp dport 53 accept
		tcp dport 53 accept
		ip daddr { 10.0.0.0/8, 100.64.0.0/10, 127.0.0.0/8, 169.254.0.0/16, 172.16.0.0/12, 192.168.0.0/16 } drop
		ip6 daddr { ::1, fc00::/7, fe80::/10 } drop
	}
}
EOF
cat >/etc/systemd/system/demos-firewall.service <<'EOF'
[Unit]
Description=Keep PR demos off the home network
[Service]
Type=oneshot
RemainAfterExit=yes
ExecStart=/usr/sbin/nft -f /etc/nftables-demos.conf
[Install]
WantedBy=multi-user.target
EOF
systemctl daemon-reload
systemctl enable --now demos-firewall.service

rm -rf /opt/agent-runner
mkdir -p /opt/agent-runner
cp -r "$app"/{src,prompts,docker,package.json} /opt/agent-runner/

as_demos() { systemd-run --quiet --user --machine=demos@ --wait --pipe --collect "$@"; }
as_demos /usr/bin/dockerd-rootless-setuptool.sh install --force
install -d -o demos -g demos /home/demos/.config/systemd/user /home/demos/tsdproxy
[ -f /home/demos/demos.env ] || install -m 600 -o demos -g demos "$app/docs/demos.env.example" /home/demos/demos.env
[ -f /home/demos/tsdproxy/tsdproxy.yaml ] || install -m 600 -o demos -g demos "$app/docs/tsdproxy.yaml" /home/demos/tsdproxy/tsdproxy.yaml
install -o demos -g demos -m 644 "$app/docs/demos.service" "$app/docs/demos-cleanup.service" "$app/docs/demos-cleanup.timer" /home/demos/.config/systemd/user/
as_demos systemctl --user daemon-reload
as_demos sh -c 'export DOCKER_HOST=unix://$XDG_RUNTIME_DIR/docker.sock; docker network inspect demos >/dev/null 2>&1 || docker network create demos'
as_demos systemctl --user enable --now demos-cleanup.timer

cat <<'EOF'

Done. Now:
1. Fill in /home/demos/demos.env and /home/demos/tsdproxy/tsdproxy.yaml
2. sudo systemctl --user --machine=demos@ enable --now demos
3. Watch it with: sudo journalctl _UID=$(id -u demos) -f
EOF
