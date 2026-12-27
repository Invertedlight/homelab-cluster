# Node-RED on vm-staging

This overlay builds `apps/base/node-red`, then replaces the staging palette, weather flow, and dashboard auth with FlowFuse Dashboard 2.0. Production (`apps/skynet/node-red` and `apps/base/node-red`) stays on `node-red-dashboard` 3.6.

| Path | What it is |
| --- | --- |
| `palette/package.json` | Staging palette: `@flowfuse/node-red-dashboard@~1.41.0` and `@digitaloak/node-red-contrib-digitaloak-postgresql@~0.3.2`. |
| `flows/weather-flow.json` | Weather flow converted to Dashboard 2.0 nodes (`ui-base`, `ui-page`, `ui-group`, `ui-theme`, `ui-text`, `ui-gauge`, `ui-chart`, `ui-spacer`, `ui-template`). |
| `settings.js` | Staging settings. Dashboard 2.0 reads `dashboard.ioMiddleware`. |
| `http-node-auth.js` | Staging HTTP and Socket.IO gate. Anonymous visitors can load `/ui`. HTTP In routes, debug endpoints, and widget writes need the admin user. |
| `test-dashboard-auth.js` | Unit test for that gate. |
| `test-weather-flow.js` | Checks the converted flow and palette. |

Anonymous visitors of `https://node-red-staging.jameshomelab.org/ui` can load Weather Data and see the gauges, text, status LED, and charts. The browser socket stays up. The only client events that socket may send are `widget-load` (Dashboard 2.0) and `ui-replay-state` (leftover Dashboard 1.0). Widget writes (`widget-change`, `widget-action`, `widget-send`) are discarded unless the browser has signed in at `/node-red-http-login` with the admin user.

The gitops init container still copies a committed flow onto `/data/flows.json` only when that file is missing. After this overlay lands, a volume that already has the Dashboard 1.0 flow keeps that file until you import the new export or reseed. See the runtime notes in the pull request.

```sh
node apps/vm-staging/node-red/test-dashboard-auth.js
node apps/vm-staging/node-red/test-weather-flow.js
```
