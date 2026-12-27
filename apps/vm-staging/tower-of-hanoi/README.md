# Tower of Hanoi on vm-staging

This overlay builds `apps/base/tower-of-hanoi`, then keeps the staging hostname, worker scheduling, and image pin. Production (`apps/skynet/tower-of-hanoi`) uses the same base with host `tower-of-hanoi.jameshomelab.org`.

The container is the static PWA from private repo `Invertedlight/games` (`tower-of-hanoi/`). nginx-unprivileged serves HTTP on port 8080 as UID 101. `GET /healthz` returns 200. There is no database, PVC, or application Secret.

## Dashboard and hostname

The cluster dashboard discovers Ingresses annotated with `dashboard.jameshomelab.org/enable: "true"`. This Ingress sets:

| Annotation | Value |
| --- | --- |
| `dashboard.jameshomelab.org/enable` | `"true"` |
| `dashboard.jameshomelab.org/name` | `Tower of Hanoi` |
| `dashboard.jameshomelab.org/description` | `Classic Tower of Hanoi, 3 to 10 rings` |

Host: `https://tower-of-hanoi-staging.jameshomelab.org`

Cloudflare, on tunnel `vm-staging` (not in this repo):

- tunnel ingress rule to `http://traefik.kube-system.svc.cluster.local:80`
- proxied CNAME to `4d5bec49-fe28-4a85-bb5b-1727b4cd46f9.cfargotunnel.com`
- James-only Access application

## Image

Pinned tag: `ghcr.io/invertedlight/tower-of-hanoi:0.1.0`

The shared image notes are in [apps/base/tower-of-hanoi/README.md](../../base/tower-of-hanoi/README.md). Create pull Secret `ghcr-pull` in this namespace on vm-staging before the Deployment is applied. The example file `ghcr-pull.secret.yaml.example` is not applied.
