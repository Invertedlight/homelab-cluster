# Webhook and routine names

Names use the pattern `<caller>-to-<receiver>-<kind>` so the direction of
the call is in the name. Say "n8n" only when the n8n application itself is
involved. Alert, netwatch, and email-triage webhooks are Cursor automations
(routines) at `api2.cursor.sh`. They are not n8n.

| Name | Kind | In this repo? |
| --- | --- | --- |
| `bluebubbles-listener-to-n8n-command-router-webhook` | BlueBubbles server setting on the Mac mini that posts inbound texts (for example `cmd show extinct`) to the n8n command-router Webhook node | No. Documented only. Changing it is a mini setting, not a Git change. |
| `n8n-command-router-to-bluebubbles-api` | n8n command router calling the BlueBubbles REST API to send a reply | The production egress policy is `apps/skynet/n8n/james/networkpolicy-bluebubbles.yaml`. The NetworkPolicy object stays `n8n-egress-bluebubbles` so apply does not drop and recreate it. |
| `alertmanager-to-cursor-sms-routine-webhook` | Alertmanager posting to the Cursor SMS routine | Yes. Secret in `monitoring/configs/skynet`. |
| `netwatch-to-cursor-report-routine-webhook` | netwatch monthly report posting to the Cursor report routine | Yes. Secrets in `apps/skynet/netwatch` and `apps/vm-staging/netwatch` (staging URL is a placeholder, so the POST is skipped). |
| `kjobs-to-cursor-triage-routine-webhook` | kjobs morning/evening email triage posting to the Cursor triage routine | Yes. Secret in `infrastructure/controllers/base/kjobs`. Not deployed to vm-staging. |
| `n8n-command-router-to-bluebubbles-mock-api` | Staging n8n talking to a mock BlueBubbles API | No. The mock is not built. Name reserved for later. |
| `bluebubbles-mock-to-cursor-staging-sms-routine-webhook` | Staging mock forwarding a test text to a Cursor staging SMS routine | No. The mock is not built. Name reserved for later. |

Alertmanager receiver names (`sms`, `sms-critical`) are route labels inside
Alertmanager. They are not Secret names and are unchanged.

## SOPS `metadata.name` and kustomize patches

`.sops.yaml` encrypts only `data` and `stringData`. Changing `metadata.name`
in a SOPS file still invalidates the SOPS MAC, and re-encrypting needs the
age key. This repo does not decrypt those files to rename them.

Each Secret file keeps its previous `metadata.name`. The overlay
`kustomization.yaml` patches the applied object to the FROM-TO name and adds
the label `webhook.jameshomelab.org/name`. After a later re-encrypt, set
`metadata.name` to the FROM-TO name and drop the patch.

| SOPS `metadata.name` (unpatched) | Applied Secret name |
| --- | --- |
| `alertmanager-sms-webhook` | `alertmanager-to-cursor-sms-routine-webhook` |
| `netwatch-sms-webhook` | `netwatch-to-cursor-report-routine-webhook` |
| `secret-webhook-email-triage` | `kjobs-to-cursor-triage-routine-webhook` |

## Apply risk

`monitoring-configs` and `monitoring-controlers` are separate Flux
Kustomizations. Renaming the Alertmanager Secret means a new object appears
and the old one is pruned. If those reconciles do not line up, Alertmanager
can lose its webhook mount and alerts can be missed. Silence cluster alerts
(for example `~/bin/maint-silence.sh`) before merge, and keep them silenced
until the new Secret exists and Alertmanager is using it.
