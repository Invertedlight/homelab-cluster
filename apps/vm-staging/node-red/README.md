# Node-RED (vm-staging)

Staging overlay for `apps/base/node-red`.

| File | Purpose |
| --- | --- |
| `ingress.yaml` | `node-red-staging.jameshomelab.org` |
| `node-red-admin-secret.yaml` | SOPS-encrypted staging admin credentials |
| `kustomization.yaml` | Staging `local-path-workers` PVC, scheduling, resources, and image pin |

The weather flow (`apps/base/node-red/flows/weather-flow.json`), palette
(`apps/base/node-red/palette/package.json`), and Dashboard 2.0 auth settings
are inherited directly from `apps/base/node-red`. Temperature, Humidity, and
Pressure charts use the shared 5 °F, 5%, and 1 hPa grids, with unlabeled
sub-ticks hidden.

Anonymous visitors of `https://node-red-staging.jameshomelab.org/ui` can load
Weather Data and see the gauges, text, status LED, and charts. Widget writes
need the admin user at `/node-red-http-login`. `POST /indoor-weather` is an
HTTP In route, so it also needs that admin Basic Auth (`http-node-auth.js`).
The visitor rules and the flow import steps are in
[apps/base/node-red/README.md](../../base/node-red/README.md).

The gitops init container still copies a committed flow onto `/data/flows.json` only when that file is missing. A volume that already has a flow keeps that file until you import `apps/base/node-red/flows/weather-flow.json` or reseed. After an import, restore the cluster MQTT broker to `mosquitto.mosquitto.svc.cluster.local` port `1883` and re-enter PostgreSQL credentials.

## Tests

```sh
sh apps/base/node-red/test-sync-gitops.sh
node apps/base/node-red/test-dashboard-auth.js
node apps/base/node-red/test-weather-flow.js
```
