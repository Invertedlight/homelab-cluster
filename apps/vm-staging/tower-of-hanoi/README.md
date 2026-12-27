# Tower of Hanoi on vm-staging

This directory is staging-only. Flux applies it from `apps/vm-staging`. Production `apps/skynet` and `apps/base` do not include it.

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

`Invertedlight/games` does not yet publish this image. Until that workflow exists and tag `0.1.0` is on GHCR, the pod stays in `ImagePullBackOff` and Flux Kustomization `apps` stays unready (`wait: true`).

The games repo is private, so the GHCR package is private by default. Create pull Secret `ghcr-pull` in this namespace before the Deployment is applied. The example file `ghcr-pull.secret.yaml.example` is not applied. A PAT with `read:packages` is enough. Do not commit the token.

If the package is later made public, the pull Secret is unused and can be left in place.

## GitHub Actions in Invertedlight/games

Add a workflow that builds `tower-of-hanoi/Dockerfile` with context `tower-of-hanoi/` and pushes:

- `ghcr.io/invertedlight/tower-of-hanoi:0.1.0` (or the tag this overlay pins)
- `ghcr.io/invertedlight/tower-of-hanoi:latest` on `main`
- the git SHA tag

`packages: write` on `GITHUB_TOKEN` is enough to publish. After the first push, either keep the package private and create `ghcr-pull`, or set the package visibility to public.
