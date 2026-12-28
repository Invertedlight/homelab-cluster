# Node-RED (vm-staging)

Staging overlay for `apps/base/node-red`. Production (`apps/skynet/node-red`) is unchanged in this overlay.

| File | Purpose |
| --- | --- |
| `ingress.yaml` | Editor host `node-red-staging.jameshomelab.org` |
| `weather-middleware.yaml` | Traefik `redirectRegex` that sends `/` on the weather host to `/ui/weather` |
| `weather-ingress.yaml` | Weather host `weather-staging.jameshomelab.org` |
| `node-red-admin-secret.yaml` | SOPS-encrypted staging admin credentials |
| `kustomization.yaml` | Staging `local-path-workers` PVC, scheduling, resources, and image pin |

The weather flow (`apps/base/node-red/flows/weather-flow.json`), palette
(`apps/base/node-red/palette/package.json`), and Dashboard 2.0 auth settings
are inherited directly from `apps/base/node-red`. Temperature, Humidity, and
Pressure charts use the shared 5 °F, 5%, and 1 hPa grids, with unlabeled
sub-ticks hidden.

## Hosts

| Host | What it serves |
| --- | --- |
| `https://node-red-staging.jameshomelab.org` | Node-RED editor and the existing `/ui` dashboard path |
| `https://weather-staging.jameshomelab.org` | Weather Data dashboard |

`https://weather-staging.jameshomelab.org/` redirects to
`https://weather-staging.jameshomelab.org/ui/weather`. Traefik then proxies
`/ui` (including `/ui/weather`, static assets, and `/ui/socket.io`),
`/dashboard/manifest.webmanifest`, and `/node-red-http-login` to Service
`node-red` on port `1880`. The editor stays on `node-red-staging`. Home
Assistant still posts indoor weather to
`https://node-red-staging.jameshomelab.org/indoor-weather`.

The redirect lives on a separate Ingress with `pathType: Exact` and `/`.
Traefik applies `traefik.ingress.kubernetes.io/router.middlewares` to every
path on one Ingress, so the weather proxy Ingress does not carry that
annotation. Staging Ingresses omit `tls`: Cloudflare terminates HTTPS on
tunnel `vm-staging`.

Anonymous visitors of `https://weather-staging.jameshomelab.org/ui/weather`
and `https://node-red-staging.jameshomelab.org/ui` can load Weather Data and
see the gauges, text, status LED, and charts. Widget writes need the admin
user at `/node-red-http-login`. `POST /indoor-weather` is an HTTP In route,
so it also needs that admin Basic Auth (`http-node-auth.js`). The visitor
rules and the flow import steps are in
[apps/base/node-red/README.md](../../base/node-red/README.md).

## Dashboard cards

`cluster-dashboard` 0.4.0 lists Ingresses annotated with
`dashboard.jameshomelab.org/enable: "true"` and sets each card URL to
`https://<host>`. It does not read a path annotation.

This overlay keeps both cards:

| Card | Host | Role |
| --- | --- | --- |
| Node-RED | `node-red-staging.jameshomelab.org` | Flow editor |
| Weather | `weather-staging.jameshomelab.org` | Weather Data dashboard |

The Weather card complements the Node-RED card. It does not replace it.

## Cloudflare

Tunnel `vm-staging` does not use the production `*.jameshomelab.org`
wildcard. `weather-staging.jameshomelab.org` needs the same out-of-band
Cloudflare steps as the other staging hosts
(`infrastructure/controllers/base/cloudflared/README.md`):

- a tunnel ingress rule to `http://traefik.kube-system.svc.cluster.local:80`
- an explicit proxied CNAME to `4d5bec49-fe28-4a85-bb5b-1727b4cd46f9.cfargotunnel.com`
- a James-only Access application

This repo does not record those Cloudflare objects. Create them before
merging the Ingress.

The gitops init container still copies a committed flow onto `/data/flows.json` only when that file is missing. A volume that already has a flow keeps that file until you import `apps/base/node-red/flows/weather-flow.json` or reseed. After an import, restore the cluster MQTT broker to `mosquitto.mosquitto.svc.cluster.local` port `1883` and re-enter PostgreSQL credentials.

## Tests

```sh
sh apps/base/node-red/test-sync-gitops.sh
node apps/base/node-red/test-dashboard-auth.js
node apps/base/node-red/test-weather-flow.js
```

`test-weather-flow.js` also checks that the staging overlay publishes
`weather-staging.jameshomelab.org`, keeps `node-red-staging.jameshomelab.org`,
and redirects only the weather root path.
