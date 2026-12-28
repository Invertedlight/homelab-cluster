# Node-RED (vm-staging)

Staging overlay for `apps/base/node-red`.

| File | Purpose |
| --- | --- |
| `ingress.yaml` | `node-red-staging.jameshomelab.org` |
| `node-red-admin-secret.yaml` | SOPS-encrypted staging admin credentials |
| `kustomization.yaml` | Staging `local-path-workers` PVC, scheduling, resources, image pin, and weather-flow override |
| `flows/weather-flow.json` | Staging copy of the weather flow. Same Dashboard 2.0 page as the base export, except the Temperature chart draws Y ticks and gridlines every 5 °F, the Humidity chart uses 5% divisions, and the Pressure chart keeps 1 hPa divisions with a tighter Y span. All three omit unlabeled sub-ticks. |

The palette (`apps/base/node-red/palette/package.json`) and Dashboard 2.0 auth settings are inherited from `apps/base/node-red`. The staging `configMapGenerator` merge replaces only `weather-flow.json` in the gitops ConfigMap. Production (`apps/skynet/node-red`) still consumes `apps/base/node-red/flows/weather-flow.json`, which keeps a Y tick and gridline every 1 °F with labels every 5 °F, and leaves Humidity and Pressure on the dashboard auto ticks.

Anonymous visitors of `https://node-red-staging.jameshomelab.org/ui` can load
Weather Data and see the gauges, text, status LED, and charts. Widget writes
need the admin user at `/node-red-http-login`. `POST /indoor-weather` is an
HTTP In route, so it also needs that admin Basic Auth (`http-node-auth.js`).
The visitor rules and the flow import steps are in
[apps/base/node-red/README.md](../../base/node-red/README.md).

The gitops init container still copies a committed flow onto `/data/flows.json` only when that file is missing. A volume that already has a flow keeps that file until you import `apps/vm-staging/node-red/flows/weather-flow.json` or reseed. After an import, restore the cluster MQTT broker to `mosquitto.mosquitto.svc.cluster.local` port `1883` and re-enter PostgreSQL credentials.

## Tests

```sh
sh apps/base/node-red/test-sync-gitops.sh
node apps/base/node-red/test-dashboard-auth.js
node apps/base/node-red/test-weather-flow.js
node apps/vm-staging/node-red/test-weather-flow.js
```
