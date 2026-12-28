# Node-RED flows and palette

Flux applies this app from `apps/skynet/node-red`, which includes this directory. The running editor keeps its data on the Longhorn volume `node-red-data-longhorn` mounted at `/data`. Git holds the flow export and the palette list so a new volume can be rebuilt and so changes James makes in the editor have a reviewable history. Staging (`apps/vm-staging/node-red`) uses the same settings, auth helper, and weather flow, and keeps its own palette pin so Renovate can update staging first.

| Path | What it is |
| --- | --- |
| `flows/weather-flow.json` | Weather flow, 66 nodes, one tab (`Flow 1`). Started from the June 3, 2023 Mac mini export and converted to FlowFuse Dashboard 2.0. The public inHg/hPa switch is two editor injects, so the Weather Data page has no input widget. MQTT and PostgreSQL credentials are not in the file. |
| `http-node-auth.js` | HTTP and dashboard-socket gate. Mounted next to `settings.js`. Reuses `NODE_RED_ADMIN_USER` and `NODE_RED_ADMIN_HASH`. |
| `palette/package.json` | Palette ranges Git applies on each pod start: `@flowfuse/node-red-dashboard@~1.41.0` and `@digitaloak/node-red-contrib-digitaloak-postgresql@~0.3.2`. |
| `/data/flows.json` | Live flow. The editor writes it on every deploy. |
| `/data/flows_cred.json` | Live credentials, encrypted with `credential-secret` from the SOPS secret `node-red-admin`. This file stays on the volume. |
| `/data/package.json` and `/data/node_modules` | Palette packages actually installed, including any James has added in the editor and not yet recorded here. |

`flows/weather-flow.json` started as the open backup in PR #134. The public unit switch has since been removed from that export, and the dashboard nodes were rewritten for Dashboard 2.0. This directory wires the export and the palette list into the Deployment.

## Who can use the dashboard

The palette package is `@flowfuse/node-red-dashboard@~1.41.0`. Those are the Dashboard 2.0 nodes (`ui-base`, `ui-page`, `ui-gauge`, `ui-chart`, `ui-text`, `ui-template`). The status LED is a `ui-template`, so `node-red-contrib-ui-led` is no longer required. Deprecated `node-red-dashboard` is not in the Git palette.

Anonymous visitors of `https://weather.jameshomelab.org/ui/weather` and `https://nodered.jameshomelab.org/ui` can load Weather Data and see the gauges, text, status LED, and charts. `https://weather.jameshomelab.org/` redirects to `/ui/weather`. The browser socket stays up. The only client events that socket may send are `widget-load` (Dashboard 2.0) and `ui-replay-state` (leftover Dashboard 1.0, kept until the old packages are removed from the volume).

Anonymous visitors cannot change a widget. A `widget-change`, `widget-action`, `widget-send`, leftover Dashboard 1.0 `update-value`, or a button added later arrives as a socket event and is discarded before a node runs. They also cannot call an HTTP In route or a Dashboard 2.0 debug endpoint (`/ui/_debug`). The weather flow has no HTTP In route. A route added later asks for the existing admin username and password hash (`NODE_RED_ADMIN_USER` and `NODE_RED_ADMIN_HASH` from the secret `node-red-admin`). There is no second password.

The editor and the admin API (`/flows`, `/settings`, `/nodes`) stay on `adminAuth`. That login form does not send the HTTP basic header the dashboard socket checks. To operate a dashboard control, open `https://nodered.jameshomelab.org/node-red-http-login` or `https://weather.jameshomelab.org/node-red-http-login`, sign in with the same admin user, then reload `/ui` or `/ui/weather`.

`httpNodeAuth` is a middleware function. On Node-RED 5.0.12 the `{user, pass}` form is mounted on the shared HTTP app, and this dashboard serves `/ui` from that app, so the object form would challenge the graphs. socket.io is attached to the HTTP server in front of Express: engine.io takes `/ui/socket.io` before Express runs, so HTTP auth never sees a widget message. The socket filter does. `settings.js` sets `dashboard.ioMiddleware` for Dashboard 2.0 and keeps `ui.ioMiddleware` until the old Dashboard 1.0 packages are gone from the volume.

Opening `/ui` still creates a socket. Tab changes, group collapse, audio status, query params, and refresh events from an anonymous socket are discarded.

Grafana is a different app and is unchanged.

## The live flow file

`gitops-sync` copies the export to `/data/flows.json` only when `/data/flows.json` is missing. Committing a new export rolls the pod, because the gitops ConfigMap hash changes, and leaves the file on the volume in place. `settings.js` is its own ConfigMap, so the HTTP and socket rules apply on that roll even while the volume still contains the Dashboard 1.0 flow.

The committed export is Dashboard 2.0. A new or emptied volume gets that page. The running volume keeps its current flow, including cluster MQTT and PostgreSQL hosts that are not in the export, until the Dashboard 2.0 export is imported in the editor.

To make the live page match the export, import `apps/base/node-red/flows/weather-flow.json` in the editor and deploy. That writes `/data/flows.json` immediately. After the import, restore the cluster MQTT broker (`mosquitto.mosquitto.svc.cluster.local` port `1883`) and the PostgreSQL host, then re-enter those credentials. Export all flows back over `weather-flow.json` when the editor copy should become the Git seed. Deleting `/data/flows.json` so the init container reseeds also puts the export's `localhost` MQTT broker and PostgreSQL host back. Prefer the editor import unless a reseed is intentional. Leave `flows_cred.json` and the `node-red-admin` secret where they are.

Removing a line from `palette/package.json` does not uninstall leftover packages. After the Dashboard 2.0 flow is imported on skynet, uninstall `node-red-dashboard` and `node-red-contrib-ui-led` from Manage palette so the production volume matches Git.

## How the pod applies Git

Before Node-RED starts, init container `gitops-sync` (the same `nodered/node-red:5.0.12-24` image) runs `sync-gitops.sh` with the Git files mounted read-only at `/gitops`:

- When `/data/flows.json` is already there, it stays. Editor deploys, later tabs, and host changes on the volume survive the pod rolling.
- When `/data/flows.json` is absent (a new or emptied volume), it is seeded from Git. A single export is copied byte for byte. `flows/flows.json`, once that file exists, is the only seed; every other `flows/*.json` is still checked for secrets and then left unused. Several exports with no `flows.json` are combined. Two files that contain the same node id with different bodies stop the pod so a fresh volume is not built from an ambiguous merge.
- `flows_cred.json` is never read or written. The admin user, password hash, and credential secret stay in `apps/skynet/node-red/node-red-admin-secret.yaml`.
- Each dependency in `palette/package.json` is reconciled to that Git range. The matching entry in `/data/package.json` is updated when it differs. `npm install` runs in `/data` when a listed package is missing from `/data/node_modules`, or the installed version does not satisfy the range. A version that already satisfies the range stays as it is. Packages installed from Manage palette that are not listed in Git stay in the volume's `package.json` and `node_modules`.

The ConfigMap name is hashed, so committing a flow export, `palette/package.json`, or the sync script rolls the pod. The roll uses the existing PersistentVolumeClaim. README-only edits do not roll it.

A flow export that contains a password, token, or a non-empty `credentials` object makes the init container fail. Empty `credentials: {}` objects are normal in some exports and are allowed. Version ranges in `palette/package.json` are semver ranges; a git URL or registry URL is rejected.

## When you add or change flows

1. Build the flow in the editor and deploy it. That writes `/data/flows.json` on the volume immediately. Credentials go to `/data/flows_cred.json` and are not part of the export.
2. Export from the editor menu: **Export → all flows**. A single new tab is enough when you are adding a file that does not overlap node ids with the export already in Git.
3. Save the export over `apps/base/node-red/flows/weather-flow.json` while that file is still the full flow set. When the set should stop being named for the weather flow, add the full export as `apps/base/node-red/flows/flows.json` and delete `weather-flow.json` in the same commit. `flows.json` then becomes the only seed.
4. Read the export before committing. It should be a JSON array of nodes. It should not contain broker passwords, database passwords, or a non-empty `credentials` object.
5. Commit and push. Flux refreshes the ConfigMap and recreates the pod. The volume's current `flows.json` and `flows_cred.json` stay as they are.

Check the mounted export from the running pod:

```sh
kubectl -n node-red exec deploy/node-red -c node-red -- wc -c /gitops/weather-flow.json /data/flows.json
```

### Put the Git export back onto the volume

Do this only when the volume's flow should be replaced by the committed export. Leave `flows_cred.json` where it is, and leave the `node-red-admin` secret alone. Nodes whose ids are unchanged keep their saved credentials.

```sh
kubectl -n node-red scale deploy/node-red --replicas=0
# Mount the PVC or start a one-off pod with it, then:
#   mv /data/flows.json /data/flows.json.bak
kubectl -n node-red scale deploy/node-red --replicas=1
```

The init container seeds `/data/flows.json` because the file is gone. The committed export still points the MQTT broker and the DigitalOak PostgreSQL connection at `localhost`, and the database name in that export is `weather data`. It also has the editor unit injects instead of the public switch. After a seed onto a new volume, set the broker to `mosquitto.mosquitto.svc.cluster.local` port `1883` and point PostgreSQL at database `weatherdata` on `homelab-postgres-rw.database.svc.cluster.local`, then enter those passwords again in the editor. The live volume is expected to already have those hosts configured; a normal Git commit does not copy over that work. Database and dump details are in [docs/homelab-postgres.md](../../../docs/homelab-postgres.md).

## When you install a palette node

1. Install it with **Manage palette**. Node-RED updates `/data/package.json` and `/data/node_modules`. Until the package is listed in Git, restarts keep that install.
2. Record it so the next empty volume gets the same package. Read the spec the editor wrote:

   ```sh
   kubectl -n node-red exec deploy/node-red -c node-red -- cat /data/package.json
   ```

3. Add that dependency, with the same version range, to `apps/base/node-red/palette/package.json`.
4. Commit and push. On the following roll, an installed version that already satisfies the committed range is left in place.

To change a version, edit the range in `palette/package.json` and push. The next pod roll writes that range into `/data/package.json` and runs `npm install` when the copy on the volume is outside the range. Git is the desired state for every package listed there, in the same way a Deployment image tag is the desired image. An editor install of a listed package stays on the volume when that version satisfies the committed range. `npm install` replaces a version outside the range on the next roll. Removing a line from `palette/package.json` leaves the live `node_modules` copy in place. Uninstall it from Manage palette as well so a rebuilt volume and the running volume match.

The two packages recorded today are the ones the weather flow imports:

- `@flowfuse/node-red-dashboard` supplies the Dashboard 2.0 nodes. `~1.41.0` means `>=1.41.0 <1.42.0`.
- `@digitaloak/node-red-contrib-digitaloak-postgresql` supplies the connection manager and query nodes. `~0.3.2` means `>=0.3.2 <0.4.0`.

## What stays out of Git

- `flows_cred.json`, `.config.users.json`, `.config.runtime.json`, `node_modules`, and the volume's `package-lock.json`
- The admin username, bcrypt hash, and credential secret. Update those from `apps/skynet/node-red/node-red-admin-secret.example.yaml`, then encrypt with sops. The repo-root `.sops.yaml` supplies the age rule.

## Tests

```sh
sh apps/base/node-red/test-sync-gitops.sh
node apps/base/node-red/test-dashboard-auth.js
node apps/base/node-red/test-weather-flow.js
```

The gitops test uses a stub `npm` and a temporary data directory, and it also runs the dashboard auth and weather flow checks. It does not talk to the cluster. A bcrypt library is optional in that shell. The Node-RED image supplies `@node-rs/bcrypt` or `bcryptjs` when the pod compares the admin hash.
