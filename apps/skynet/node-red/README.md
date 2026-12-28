# Node-RED on skynet

Flux Kustomization `apps` (`clusters/skynet/apps.yaml`) builds this directory. It sets namespace `node-red` and includes:

- `apps/base/node-red` — Deployment, Service, Longhorn PVC, settings, the weather flow export, and `palette/package.json`
- `ingress.yaml` — editor host `nodered.jameshomelab.org`
- `weather-middleware.yaml` — Traefik `redirectRegex` that sends `/` on the weather host to `/ui/weather`
- `weather-ingress.yaml` — Weather host `weather.jameshomelab.org`
- `node-red-admin-secret.yaml` — SOPS-encrypted admin user, password hash, and credential secret

The flow export and the palette list live only in the base directory. This overlay does not carry a second copy, so the two cannot drift. Temperature, Humidity, and Pressure charts use 5 °F, 5%, and 1 hPa major ticks, with unlabeled sub-ticks hidden. Editor credentials stay in that SOPS secret and in `flows_cred.json` on the Longhorn volume.

## Hosts

| Host | What it serves |
| --- | --- |
| `https://nodered.jameshomelab.org` | Node-RED editor and the existing `/ui` dashboard path |
| `https://weather.jameshomelab.org` | Weather Data dashboard |

`https://weather.jameshomelab.org/` redirects to
`https://weather.jameshomelab.org/ui/weather`. Traefik then proxies
`/ui` (including `/ui/weather`, static assets, and `/ui/socket.io`),
`/dashboard/manifest.webmanifest`, and `/node-red-http-login` to Service
`node-red` on port `1880`. The editor stays on `nodered.jameshomelab.org`.
Home Assistant still posts indoor weather in-cluster to
`http://node-red.node-red.svc.cluster.local:1880/indoor-weather`.

The redirect lives on a separate Ingress with `pathType: Exact` and `/`.
Traefik applies `traefik.ingress.kubernetes.io/router.middlewares` to every
path on one Ingress, so the weather proxy Ingress does not carry that
annotation. Both weather Ingresses include production `tls` for
`weather.jameshomelab.org`, matching `ingress.yaml` and the other
`apps/skynet/` Ingresses. TLS is served by the Traefik TLSStore default
`*.jameshomelab.org` certificate.

Anonymous visitors can open the Weather Data dashboard and see the graphs. They cannot send dashboard widget input or call an HTTP In route. Both checks reuse the admin user and hash in `node-red-admin`. The pod copies a committed flow onto `/data/flows.json` only when that file is missing, so a Dashboard 2.0 export in Git does not by itself replace the live Dashboard 1.0 flow. After Flux rolls the pod, import `apps/base/node-red/flows/weather-flow.json` in the editor, then uninstall leftover `node-red-dashboard` and `node-red-contrib-ui-led` from Manage palette. The base README has the visitor rules and the update steps.

Anonymous visitors of `https://weather.jameshomelab.org/ui/weather` and
`https://nodered.jameshomelab.org/ui` can load Weather Data. Widget writes
need the admin user at `/node-red-http-login`.

## Dashboard cards

`cluster-dashboard` 0.4.0 lists Ingresses annotated with
`dashboard.jameshomelab.org/enable: "true"` and sets each card URL to
`https://<host>`. It does not read a path annotation.

This overlay keeps both cards:

| Card | Host | Role |
| --- | --- | --- |
| Node-RED | `nodered.jameshomelab.org` | Flow editor |
| Weather | `weather.jameshomelab.org` | Weather Data dashboard |

The Weather card complements the Node-RED card. It does not replace it.

## Cloudflare

Production tunnel `skynet` already sends `*.jameshomelab.org` to Traefik
(`infrastructure/controllers/base/cloudflared/README.md`). A new per-app
tunnel hostname is not required for `weather.jameshomelab.org`.

If other production apps use a James-only Cloudflare Access application,
add the same Access application for `weather.jameshomelab.org` after merge.
Access is managed in Cloudflare, not in this repo.

Day-to-day steps for exporting a flow and recording a palette package are in [apps/base/node-red/README.md](../../base/node-red/README.md).

To change the admin secret, copy `node-red-admin-secret.example.yaml`, fill in the new values, and encrypt with sops before committing. The example file is not applied.

## Tests

```sh
sh apps/base/node-red/test-sync-gitops.sh
node apps/base/node-red/test-dashboard-auth.js
node apps/base/node-red/test-weather-flow.js
```

`test-weather-flow.js` also checks that the production overlay publishes
`weather.jameshomelab.org`, keeps `nodered.jameshomelab.org`, and redirects
only the weather root path.
