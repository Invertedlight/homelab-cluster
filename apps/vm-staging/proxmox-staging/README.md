# Proxmox staging on vm-staging

Publishes the staging Proxmox UI, which lives outside the cluster at
`192.168.68.79:8006`, through tunnel `vm-staging`. Traefik talks HTTPS to
the self-signed backend and stays on HTTP/1.1 so noVNC websockets upgrade.

## Dashboard and hostname

The cluster dashboard discovers Ingresses annotated with
`dashboard.jameshomelab.org/enable: "true"`. This Ingress sets:

| Annotation | Value |
| --- | --- |
| `dashboard.jameshomelab.org/enable` | `"true"` |
| `dashboard.jameshomelab.org/name` | `Proxmox (staging)` |
| `dashboard.jameshomelab.org/description` | `Staging VM host` |

Host: `https://proxmox-staging.jameshomelab.org`

Staging Ingresses omit `tls`: Cloudflare terminates HTTPS on tunnel
`vm-staging`.

## Cloudflare

Tunnel `vm-staging` does not use the production `*.jameshomelab.org`
wildcard. `proxmox-staging.jameshomelab.org` needs the same out-of-band
Cloudflare steps as the other staging hosts
(`infrastructure/controllers/base/cloudflared/README.md`):

- a tunnel ingress rule to `http://traefik.kube-system.svc.cluster.local:80`
- an explicit proxied CNAME to `4d5bec49-fe28-4a85-bb5b-1727b4cd46f9.cfargotunnel.com`
- a James-only Access application

This repo does not record those Cloudflare objects. Create them before
merging the Ingress.
