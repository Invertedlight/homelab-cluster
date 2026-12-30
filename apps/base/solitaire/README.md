# Solitaire

Flux applies this app from `apps/skynet/solitaire` on production and from `apps/vm-staging/solitaire` on staging. Both overlays include this directory.

The container is the static PWA from private repo `Invertedlight/games` (`solitaire/`). nginx-unprivileged serves HTTP on port 8080 as UID 101. `GET /healthz` returns 200. There is no database, PVC, or application Secret.

The namespace enforces restricted Pod Security. The Deployment runs as UID 101 with a read-only root filesystem, dropped capabilities, and emptyDir mounts for nginx writable paths.

## Image

Pinned tag: `ghcr.io/invertedlight/solitaire:0.2.0`

The tag is set on the Deployment and again in this directory's `images:` list, and in the staging overlay, so Renovate can track it.

`Invertedlight/games` publishes the image. Until tag `0.2.0` is on GHCR, the pod stays in `ImagePullBackOff` and Flux Kustomization `apps` stays unready (`wait: true`).

`ghcr.io/invertedlight/solitaire` is public on GHCR. Clusters pull the image without a registry Secret in namespace `solitaire`.

## GitHub Actions in Invertedlight/games

The workflow builds `solitaire/Dockerfile` with context `solitaire/` and pushes:

- `ghcr.io/invertedlight/solitaire:0.2.0` (or the tag this base pins)
- `ghcr.io/invertedlight/solitaire:latest` on `main`
- the git SHA tag

`packages: write` on `GITHUB_TOKEN` is enough to publish. Keep the GHCR package public so clusters can pull the image without a registry Secret.
