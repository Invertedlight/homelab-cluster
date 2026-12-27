# Node-RED on vm-staging

This overlay builds `apps/base/node-red`, then keeps a staging palette pin so Renovate can update Node-RED packages on staging first. Settings, the HTTP and socket gate, and the Dashboard 2.0 weather flow come from the base directory.

| Path | What it is |
| --- | --- |
| `palette/package.json` | Staging palette pin: `@flowfuse/node-red-dashboard@~1.41.0` and `@digitaloak/node-red-contrib-digitaloak-postgresql@~0.3.2`. |
| `ingress.yaml` | `node-red-staging.jameshomelab.org` |
| `node-red-admin-secret.yaml` | SOPS-encrypted staging admin user, password hash, and credential secret |

Anonymous visitors of `https://node-red-staging.jameshomelab.org/ui` can load Weather Data and see the gauges, text, status LED, and charts. Widget writes need the admin user at `/node-red-http-login`. The visitor rules and the flow import steps are in [apps/base/node-red/README.md](../../base/node-red/README.md).

The gitops init container still copies a committed flow onto `/data/flows.json` only when that file is missing. A volume that already has a flow keeps that file until you import the export or reseed.

```sh
sh apps/base/node-red/test-sync-gitops.sh
node apps/base/node-red/test-dashboard-auth.js
node apps/base/node-red/test-weather-flow.js
```
