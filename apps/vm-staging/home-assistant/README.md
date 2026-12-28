# Home Assistant on vm-staging

This directory is staging-only. Flux applies it from `apps/vm-staging`. Production `apps/skynet` and `apps/base` do not include it. It replaces the standalone `ecobee-homekit` collector from PR #359.

Home Assistant pairs the Ecobee over LAN with **HomeKit Device**, bridges the thermostat and room sensors back to Apple Home with **HomeKit Bridge**, and `POST`s indoor readings to staging Node-RED every 15 minutes:

```json
{
  "indoor_humidity": 39.0,
  "indoor_temp_hallway": 69.4,
  "indoor_temp_main_floor": 69.1,
  "indoor_temp_bedroom": 67.5
}
```

to `http://node-red.node-red.svc.cluster.local:1880/indoor-weather`. Temperatures are °F. Missing sensors are `null`. Node-RED accepts a subset as long as at least one field is a finite number.

## Why this layout

- vm-staging Node-RED Service is `node-red` in namespace `node-red`, ClusterIP port `1880`. `POST /indoor-weather` is an HTTP In route, so `http-node-auth.js` requires the Node-RED admin Basic Auth on cluster-internal requests as well as on the Ingress.
- HomeKit discovery and HomeKit Bridge advertisement are mDNS, which does not cross the pod network, so this Deployment sets `hostNetwork: true` and `dnsPolicy: ClusterFirstWithHostNet`.
- Config, HomeKit pairing, and the recorder database live on PVC `home-assistant-config` (`local-path-workers`, 10Gi) at `/config`. Pairing keys are not stored in Git.
- The image is pinned to `ghcr.io/home-assistant/home-assistant:2026.12.3`.
- Init container `seed-config` writes Git templates onto a new volume and leaves later UI or file edits in place. `packages/indoor_weather.yaml` is refreshed from Git on every start. `secrets.yaml` is rewritten from Secret `home-assistant-secrets`.
- Home Assistant 2026.8+ stores reverse-proxy HTTP settings in `/config/.storage/http`, not in `configuration.yaml`. The seed writes `use_x_forwarded_for: true` and trusted proxies `127.0.0.0/8`, `::1/128`, `10.42.0.0/16` (k3s pods), `10.43.0.0/16` (k3s Services), and `192.168.68.0/24` (the vm-staging node LAN) so the UI works behind Traefik and Cloudflare Tunnel. With `hostNetwork: true`, Traefik reaches Home Assistant from its node address (for example `192.168.68.163`) rather than a pod CIDR, and Home Assistant returns HTTP 400 when that proxy is not trusted.

## 1. Secret, Cloudflare, and first start

Create Secret `home-assistant-secrets` from the live staging Node-RED admin credentials. Do not commit it:

```zsh
export KUBECONFIG="${HOME}/.kube/staging-vm-cluster.yaml"

NODE_RED_USER="$(kubectl -n node-red get secret node-red-admin -o jsonpath='{.data.admin-user}' | base64 -d)"
NODE_RED_PASSWORD="$(kubectl -n node-red get secret node-red-admin -o jsonpath='{.data.admin-password}' | base64 -d)"

kubectl -n home-assistant create secret generic home-assistant-secrets \
  --from-literal=node-red-user="${NODE_RED_USER}" \
  --from-literal=node-red-password="${NODE_RED_PASSWORD}"

unset NODE_RED_USER NODE_RED_PASSWORD
```

The example file `home-assistant-secrets.example.yaml` is not applied. The Deployment treats the Secret as optional so Flux can start the pod before the Secret exists. Until the keys are present, the 15-minute automation cannot authenticate to Node-RED.

On Cloudflare tunnel `vm-staging`, add all of the following for `home-assistant-staging.jameshomelab.org` (this repo does not record those objects):

- a tunnel ingress rule to `http://traefik.kube-system.svc.cluster.local:80`
- an explicit proxied CNAME to `4d5bec49-fe28-4a85-bb5b-1727b4cd46f9.cfargotunnel.com`
- a James-only Access application

Then confirm the Ingress and wait for the pod:

```zsh
kubectl -n home-assistant get deploy,pod,pvc,ingress
```

If the previous `ecobee-homekit` collector was paired to the Ecobee, unpair that controller (or reset HomeKit on the thermostat) before pairing Home Assistant. Flux prune removes the collector after this overlay replaces it.

## 2. Complete Home Assistant onboarding

Open `https://home-assistant-staging.jameshomelab.org` after Cloudflare Access. Create the owner account, set the location, and finish onboarding.

Then open **Settings → System → Network** and confirm **Trust X-Forwarded-For** is on and **Trusted proxies** includes `10.42.0.0/16`, `10.43.0.0/16`, and `192.168.68.0/24`. Those values are seeded on a fresh volume. If a later UI change reverts them, put them back; requests from Traefik are blocked when the proxy is not trusted.

Use America/Chicago if onboarding asks for a time zone. The container already sets `TZ=America/Chicago`.

## 3. Pair Ecobee to Home Assistant (HomeKit Device)

Ecobee pairs to **one HomeKit controller at a time**. If the thermostat is already in Apple Home, remove it there first.

On the Ecobee, open the HomeKit pairing screen so the 8-digit code is available. In Home Assistant:

1. **Settings → Devices & Services → Add Integration → Apple → HomeKit Device**
2. Select the discovered Ecobee (and the Main Floor and Bedroom sensors if they appear separately)
3. Enter the 8-digit code from the Ecobee screen

Do not put the pairing code in Git, chat, or a Secret. After pairing, confirm sensors whose names include Hallway, Main Floor, and Bedroom. The Git package maps those names onto `sensor.indoor_humidity`, `sensor.indoor_temp_hallway`, `sensor.indoor_temp_main_floor`, and `sensor.indoor_temp_bedroom`.

## 4. Bridge Ecobee back to Apple Home (HomeKit Bridge)

1. **Settings → Devices & Services → Add Integration → HomeKit Bridge**
2. Include the Ecobee climate entity and the indoor temperature and humidity sensors
3. Open the Apple Home app, add an accessory, and scan the QR code Home Assistant shows (the PIN is also in Notifications)

The Ecobee then appears in Apple Home through Home Assistant. Keep Home Assistant running; Apple Home talks to the bridge, and the bridge talks to the thermostat.

## 5. Verify the 15-minute Node-RED POST

The automation **Post indoor weather to Node-RED** runs every 15 minutes, at minutes 0, 15, 30, and 45. After pairing, run it once from **Settings → Automations**, or wait for the next quarter hour.

Confirm staging Node-RED received the POST:

- `https://node-red-staging.jameshomelab.org/ui` shows Hallway, Main Floor, Bedroom, and indoor humidity
- Home Assistant **Settings → Automations** shows the last run succeeded
- `kubectl -n home-assistant logs deploy/home-assistant` has no `rest_command` authentication errors

If the POST returns 401, recreate Secret `home-assistant-secrets` from the live `node-red-admin` values and restart the Deployment so `secrets.yaml` is rewritten.

## Tests

```zsh
python3 apps/vm-staging/home-assistant/test_seed_config.py
kustomize build apps/vm-staging/home-assistant
```
