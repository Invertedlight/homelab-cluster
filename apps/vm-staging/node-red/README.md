# Node-RED on vm-staging

This overlay builds `apps/base/node-red`, then keeps a staging palette pin so Renovate can update Node-RED packages on staging first. Settings and the HTTP and socket gate come from the base directory. The weather flow is a staging override: `flows/weather-flow.json` adds indoor Ecobee ingest on `POST /indoor-weather` and an Indoor Weather group on `/ui`. Production (`apps/base/node-red` and `apps/skynet`) still uses the outdoor-only base flow.

| Path | What it is |
| --- | --- |
| `palette/package.json` | Staging palette pin: `@flowfuse/node-red-dashboard@~1.41.0` and `@digitaloak/node-red-contrib-digitaloak-postgresql@~0.3.2`. |
| `flows/weather-flow.json` | Staging weather flow. Same outdoor Dashboard 2.0 page as the base, plus `POST /indoor-weather`, parameterized inserts into `public.weatherdata`, and view-only indoor widgets. |
| `ingress.yaml` | `node-red-staging.jameshomelab.org` |
| `node-red-admin-secret.yaml` | SOPS-encrypted staging admin user, password hash, and credential secret |

Anonymous visitors of `https://node-red-staging.jameshomelab.org/ui` can load Weather Data and see the outdoor and indoor gauges, text, status LED, and charts. Widget writes need the admin user at `/node-red-http-login`. `POST /indoor-weather` is an HTTP In route, so it also needs that admin Basic Auth (`http-node-auth.js`). The visitor rules and the flow import steps are in [apps/base/node-red/README.md](../../base/node-red/README.md).

The gitops init container still copies a committed flow onto `/data/flows.json` only when that file is missing. A volume that already has a flow keeps that file until you import `apps/vm-staging/node-red/flows/weather-flow.json` or reseed. After an import, restore the cluster MQTT broker and re-enter PostgreSQL credentials. The staging export already points WeatherData at `homelab-postgres-rw.database.svc.cluster.local` database `weatherdata`. Credentials stay out of Git.

```sh
sh apps/base/node-red/test-sync-gitops.sh
node apps/base/node-red/test-dashboard-auth.js
node apps/base/node-red/test-weather-flow.js
node apps/vm-staging/node-red/test-weather-flow.js
```
