# Tower of Hanoi on skynet

Flux Kustomization `apps` (`clusters/skynet/apps.yaml`) builds this directory. It sets namespace `tower-of-hanoi` and includes:

- `apps/base/tower-of-hanoi` — Namespace, Deployment, and Service
- `ingress.yaml` — `tower-of-hanoi.jameshomelab.org`

The shared container, image pin, and pull-Secret notes are in [apps/base/tower-of-hanoi/README.md](../../base/tower-of-hanoi/README.md). This overlay does not carry a second copy of the Deployment.

## Dashboard and hostname

The cluster dashboard discovers Ingresses annotated with `dashboard.jameshomelab.org/enable: "true"`. This Ingress sets:

| Annotation | Value |
| --- | --- |
| `dashboard.jameshomelab.org/enable` | `"true"` |
| `dashboard.jameshomelab.org/name` | `Tower of Hanoi` |
| `dashboard.jameshomelab.org/description` | `Classic Tower of Hanoi, 3 to 10 rings` |

Host: `https://tower-of-hanoi.jameshomelab.org`

## Cloudflare

Production tunnel `skynet` already sends `*.jameshomelab.org` to Traefik (`infrastructure/controllers/base/cloudflared/README.md`). A new per-app tunnel hostname is not required for this single-level name.

If other production apps use a James-only Cloudflare Access application, add the same Access application for `tower-of-hanoi.jameshomelab.org` after merge. Access is managed in Cloudflare, not in this repo.

## Pull Secret

Create `ghcr-pull` in namespace `tower-of-hanoi` on skynet before Flux applies the Deployment. The example file `ghcr-pull.secret.yaml.example` is not applied.
