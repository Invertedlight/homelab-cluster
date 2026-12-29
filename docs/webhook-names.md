# Webhook and routine names

Names use the pattern `<caller>-to-<receiver>-<kind>` so the direction of
the call is in the name. Say "n8n" only when the n8n application itself is
involved. Alert, netwatch, and email-triage webhooks are Cursor automations
(routines) at `api2.cursor.sh`. They are not n8n.

| Name | Kind | In this repo? |
| --- | --- | --- |
| `bluebubbles-listener-to-n8n-command-router-webhook` | BlueBubbles server setting on the Mac mini that posts inbound texts (for example `cmd show extinct`) to the n8n command-router Webhook node | No. Documented only. Changing it is a mini setting, not a Git change. |
| `n8n-command-router-to-bluebubbles-api` | n8n command router calling the BlueBubbles REST API to send a reply | The production egress policy is `apps/skynet/n8n/james/networkpolicy-bluebubbles.yaml`. The NetworkPolicy object stays `n8n-egress-bluebubbles` so apply does not drop and recreate it. |
| `alertmanager-to-cursor-sms-routine-webhook` | Alertmanager posting to the Cursor SMS routine | Yes. Secrets in `monitoring/configs/skynet` and `monitoring/configs/vm-staging`. |
| `netwatch-to-cursor-report-routine-webhook` | netwatch monthly report posting to the Cursor report routine | Yes. Secret in `apps/skynet/netwatch`. Production only. |
| `netwatch-to-cursor-staging-report-routine-webhook` | staging netwatch monthly report posting to the staging Cursor report routine | Yes. SOPS-encrypted to the vm-staging age key in `apps/vm-staging/netwatch`. Read by the vm-staging CronJob (`url`, `token`). The posted `message` already starts with `[Staging]`. |
| `kjobs-to-cursor-triage-routine-webhook` | kjobs morning/evening email triage posting to the Cursor triage routine | Yes. Secret in `infrastructure/controllers/base/kjobs`. Production only. Keys `URL` and `KEY`. |
| `kjobs-to-cursor-staging-triage-routine-webhook` | staging kjobs morning/evening email triage posting to the staging Cursor triage routine | Yes. SOPS-encrypted to the vm-staging age key in `infrastructure/controllers/vm-staging/kjobs`. Receiver is the Cursor routine "Staging email triage webhook receiver" (checks delivery only, never triages mail). Keys `URL` and `KEY`. The JSON `source` is `[Staging] morning email triage` or `[Staging] evening email triage`. |
| `n8n-command-router-to-bluebubbles-mock-api` | Staging n8n command router calling the mock BlueBubbles API | Yes. Service `bluebubbles-mock.bluebubbles-mock.svc.cluster.local:1234`. The staging workflow sets `parameters.url` on both send nodes to `http://bluebubbles-mock.bluebubbles-mock.svc.cluster.local:1234/api/v1/message/text`. NetworkPolicy `n8n-egress-bluebubbles-mock`. The mock logs the request and returns success. |
| `n8n-command-router-to-cursor-staging-routine-webhook` | Staging n8n command router (workflow `Command router (Cursor webhook)`, id `VyBSUOPBSiqoLuEJ`) posting the reply text to the staging Cursor routine "Staging command router webhook receiver" (id `staging-command-router-webhook-receiver`) | Yes. SOPS-encrypted to the vm-staging age key in `apps/vm-staging/n8n/james`. Keys `url` and `token`. Nothing mounts it. A one-off Job copies it into the n8n credential `Cursor staging command router routine` (`httpBearerAuth`, id `cursorStagingCmdRtr01`) and sets `parameters.url` on both Cursor send nodes in the n8n database only. The workflow stays inactive and the URL never goes in Git. Re-running `n8n-import-workflows` re-imports the redacted copy, so rerun the Job afterwards. The receiver checks delivery only and never sends a text. |
| `bluebubbles-mock-to-cursor-staging-sms-routine-webhook` | Staging mock forwarding a test text to a Cursor staging SMS routine | No. The mock does not call out. This name is unused. The staging Cursor routine is called by the n8n command router, so it uses `n8n-command-router-to-cursor-staging-routine-webhook` instead. |

Alertmanager receiver names (`sms`, `sms-critical`) are route labels inside
Alertmanager. They are not Secret names and are unchanged.

## SOPS Secret names

`.sops.yaml` encrypts only `data` and `stringData`. The webhook Secret
files use the FROM-TO name in `metadata.name` and carry the label
`webhook.jameshomelab.org/name`. Changing unencrypted fields still invalidates
the SOPS MAC, so later edits to those fields need a re-encrypt with the age
key.

## Apply note

These Secret object names already match what is applied on the cluster.
A later change that only updates SOPS ciphertext or unencrypted comments
should not rename the live objects. On skynet, Alertmanager still loses
in-memory silences if its pod restarts, because it has no persistent
storage. For any apply that might restart it outside a labeled node
maintenance window, run `~/bin/maint-silence.sh` first, including the
cluster-wide
`KubePodNotReady|KubeContainerWaiting|KubeDeploymentReplicasMismatch`
matcher, and expire the silences after the pod is healthy. During planned
node maintenance, `maintenance=true` already inhibits those names, and
`global.resolve_timeout` plus `keep_firing_for` cover the Alertmanager restart.
Staging Alertmanager uses a 2Gi local-path-workers PVC so silences survive a
restart. `maint-silence.sh` is production-only.
