# Weekly Ubuntu OS updates (unattended-upgrades + kured)

Last updated: 2026-11-08

Ubuntu LTS nodes install security and updates packages automatically.
**Reboots are owned by Flux-managed [kured](../infrastructure/controllers/base/kured/)**,
not by `unattended-upgrades`. Do **not** enable system-upgrade-controller for weekly apt;
keep SUC (if present) for k3s version bumps only.

## Architecture

| Layer | What | Where |
| --- | --- | --- |
| Host packages | `unattended-upgrades` (security + updates), `Automatic-Reboot false` | All seven Ubuntu nodes (see [Nodes](#nodes)) |
| Reboot sentinel | `/var/run/reboot-required` | Written by apt when a reboot is needed |
| Cluster reboot | kured DaemonSet, concurrency 1 | `infrastructure/controllers/base/kured` via Flux |

kured window: **Sunday 02:00–06:00 America/Chicago**, drain timeout 20m, lock TTL 3h,
`forceReboot: false` (PDBs honored), PreferNoSchedule taint
`weave.works/kured-node-reboot` while a reboot is pending. Control-plane taints are
tolerated so servers reboot too; concurrency 1 never takes more than one etcd/server
down at once. kured does not role-order workers before servers; the Ansible bootstrap
applies workers first, and the cluster-wide lock still serializes every reboot.

kured cordons a node for that reboot. The cordon is not the `maintenance=true` label.
Leave the label unset for the Sunday window. A kured reboot that returns Ready
within 10 minutes does not send the critical `NodeDown` page. One that is still
NotReady after 10 minutes does, including node, elapsed time, and kured context.
Anything that is not that reboot still pages on the existing timers. See
[kured reboot grace](node-reboot-alerts.md). Set the label only for other planned
node work ([node maintenance](node-maintenance.md)).

## Nodes

| Node | IP | Role | Notes |
| --- | --- | --- | --- |
| `skynet-cp-01` … `skynet-cp-03` | — | control-plane, etcd | |
| `skynet-wrk-01` | `192.168.68.111` | worker | |
| `skynet-wrk-02` | `192.168.68.112` | worker | Replacement hardware added 2026-10-04 |
| `skynet-wrk-03` | `192.168.68.113` | worker | |
| `skynet-wrk-04` | `192.168.68.114` | worker | Former `skynet-wrk-02` laptop, renamed 2026-10-04 |

`skynet-wrk-04` is a laptop. Its charger is on a Tasmota smart plug, and its battery
is monitored with a weekly battery analysis, so expect its plug to cycle. When adding
or renaming a node, rerun the bootstrap below. See `docs/k3s-ha-runbook.md` for the
worker replacement procedure.

### wrk-04 nightly update job (plug control)

Ubuntu's `apt-daily-upgrade.service` has `ConditionACPower=true`, and `unattended-upgrade`
itself stops with "System is on battery power". Because wrk-04's plug is often OFF during the
battery cycle, its automatic updates were skipped on 2026-12-13 and 2026-12-14. A separate job on the
Mac mini now runs the updates with the plug held on:

| Item | Value |
| --- | --- |
| Script | `~/bin/wrk04-nightly-update.sh` (Mac mini, `cyberstar`; not in Git, like the other wrk-04 battery scripts) |
| Schedule | LaunchAgent `local.wrk04-nightly-update`, daily 05:15 America/Chicago (before the 06:00 `apt-daily-upgrade.timer`) |
| Log | `~/.wrk04-nightly/nightly.log` on the mini; copy of the script and plist in `~/wrk04bk/nightly-update/` |

Each run records the plug state, switches the plug ON, waits for `ADP1/online=1` (up to 180 s),
runs `apt-get update` and `unattended-upgrade -v` over `ssh skynet-wrk-04` (existing holds and
`50unattended-upgrades` apply; it never reboots), then returns the plug to its prior state. Restore
is skipped, and the plug is left ON, when the voltage is below 11.8 V or wrk-04 cannot be read, so the
battery automation (`battery-test-guard`, `battery-plug.sh` volt2080 cycle) stays in charge of the
charge cycle. The run is skipped when the node is labelled `maintenance=true`, `battery-recal-plug`
is running, or `battery-plug.sh` has an unverified switch pending. Failures alert through the
same iMessage path as `battery-plug.sh`. Manual runs of `apt` on wrk-04 follow the same rule: put the plug on AC first, then restore it.

## One-time host bootstrap (required)

Flux cannot configure apt on the nodes. Run once per cluster (or after adding a node).

### Option A — Ansible (preferred)

From the admin Mac, with the software Ansible SSH key configured (see
`ansible/README.md` (see its **Appendix: Ansible learning resources** for upstream Ansible guides); inventory points at `~/.ssh/id_ed25519_ansible`):

```bash
cd /Users/cyberstar/homelab-cluster
ansible-playbook -i ansible/inventory/hosts.yaml ansible/playbooks/os-unattended-upgrades.yaml
```

SSH uses `~/.ssh/id_ed25519_ansible`; sudo is NOPASSWD for `cyberstar` (see
`ansible/README.md`).

Inventory hosts match the seven skynet nodes. Adjust `ansible_user` /
`ansible_ssh_private_key_file` in `ansible/inventory/hosts.yaml` if needed. The
playbook installs packages, drops `/etc/apt/apt.conf.d/20auto-upgrades` and
`50unattended-upgrades`, and leaves `Unattended-Upgrade::Automatic-Reboot` set to
`false`.

### Option B — Manual on each node

Run on every node (`skynet-cp-01` … `skynet-wrk-04`), workers first if doing them by hand:

```bash
sudo apt-get update
sudo apt-get install -y unattended-upgrades apt-listchanges

sudo tee /etc/apt/apt.conf.d/20auto-upgrades >/dev/null <<'EOF'
APT::Periodic::Update-Package-Lists "1";
APT::Periodic::Download-Upgradeable-Packages "1";
APT::Periodic::AutocleanInterval "7";
APT::Periodic::Unattended-Upgrade "1";
EOF

sudo tee /etc/apt/apt.conf.d/50unattended-upgrades >/dev/null <<'EOF'
Unattended-Upgrade::Allowed-Origins {
        "${distro_id}:${distro_codename}-security";
        "${distro_id}ESMApps:${distro_codename}-apps-security";
        "${distro_id}ESM:${distro_codename}-infra-security";
        "${distro_id}:${distro_codename}-updates";
};
Unattended-Upgrade::Automatic-Reboot "false";
Unattended-Upgrade::Automatic-Reboot-WithUsers "false";
Unattended-Upgrade::Remove-Unused-Kernel-Packages "true";
Unattended-Upgrade::Remove-New-Unused-Dependencies "true";
EOF

sudo systemctl enable --now unattended-upgrades.service
sudo unattended-upgrade --dry-run --debug | tail -n 40
```

Canonical copies of these files live under `ansible/files/`.

## After Flux merges this change

1. Confirm the HelmRelease and DaemonSet:

   ```bash
   kubectl -n kured get helmrelease,ds,pods
   flux -n flux-system get helmrelease -A | grep kured
   ```

2. Optional: confirm a node that needs reboot is annotated after the next apt cycle:

   ```bash
   ls /var/run/reboot-required   # on a node
   kubectl get nodes -o yaml | grep -A1 kured
   ```

3. Do not schedule a manual reboot storm during the Sunday window while validating; 
   watch kured logs instead:

   ```bash
   kubectl -n kured logs -l app.kubernetes.io/name=kured --tail=100
   ```

## Out of scope

- system-upgrade-controller plans for apt (not used)
- Plaintext secrets (none required for kured)
- Changing k3s versions (separate process)
