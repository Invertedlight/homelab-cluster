# Ecobee HomeKit collector on vm-staging

This directory is staging-only. Flux applies it from `apps/vm-staging`. Production `apps/skynet` and `apps/base` do not include it. Home Assistant is not installed on either cluster.

The collector talks HomeKit on the home LAN (`192.168.68.0/24`), reads the Hallway thermostat (temperature and humidity) plus the Main Floor and Bedroom room sensors (temperature), converts Celsius to Fahrenheit rounded to 1 decimal place, and `POST`s:

```json
{
  "indoor_humidity": 39.0,
  "indoor_temp_hallway": 69.4,
  "indoor_temp_main_floor": 69.1,
  "indoor_temp_bedroom": 67.5
}
```

to `http://node-red.node-red.svc.cluster.local:1880/indoor-weather`. Missing sensors are `null`. Node-RED accepts a subset as long as at least one field is a finite number.

When Secret `ecobee-homekit-auth` also has Mosquitto credentials, the same JSON is published to `sensors/indoor-weather` on `mosquitto.mosquitto.svc.cluster.local:1883`. Indoor Node-RED ingest is the HTTP route; MQTT is optional for other subscribers.

## Why this layout

- vm-staging Node-RED Service is `node-red` in namespace `node-red`, ClusterIP port `1880`. `POST /indoor-weather` is an HTTP In route, so `http-node-auth.js` requires the Node-RED admin Basic Auth on cluster-internal requests as well as on the Ingress.
- Staging Mosquitto is ClusterIP `mosquitto.mosquitto.svc.cluster.local:1883` and does not allow anonymous clients.
- Other staging pods already reach LAN unicast without `hostNetwork` (netwatch probes `192.168.68.1`). HomeKit discovery is mDNS (`_hap._tcp`), which does not cross the pod network, so this Deployment sets `hostNetwork: true` and `dnsPolicy: ClusterFirstWithHostNet`.
- Pairing keys live on PVC `ecobee-homekit-pairing` (`local-path-workers`, 1Gi) at `/data/pairing.json`. They are not stored in Git.
- The process polls every 30 minutes, 24/7.

## One-time credentials

`POST /indoor-weather` needs the same admin user and password as Node-RED Secret `node-red-admin` (`admin-user`, `admin-password`). MQTT needs the staging Mosquitto login. Create the collector Secret on the cluster; do not commit it:

```zsh
export KUBECONFIG="${HOME}/.kube/staging-vm-cluster.yaml"

NODE_RED_USER="$(kubectl -n node-red get secret node-red-admin -o jsonpath='{.data.admin-user}' | base64 -d)"
NODE_RED_PASSWORD="$(kubectl -n node-red get secret node-red-admin -o jsonpath='{.data.admin-password}' | base64 -d)"
MQTT_USERNAME="$(kubectl -n mosquitto get secret mosquitto-login -o jsonpath='{.data.username}' | base64 -d)"
MQTT_PASSWORD="$(kubectl -n mosquitto get secret mosquitto-login -o jsonpath='{.data.password}' | base64 -d)"

kubectl -n ecobee-homekit create secret generic ecobee-homekit-auth \
  --from-literal=node-red-user="${NODE_RED_USER}" \
  --from-literal=node-red-password="${NODE_RED_PASSWORD}" \
  --from-literal=mqtt-username="${MQTT_USERNAME}" \
  --from-literal=mqtt-password="${MQTT_PASSWORD}"

unset NODE_RED_USER NODE_RED_PASSWORD MQTT_USERNAME MQTT_PASSWORD
```

The Deployment treats that Secret as optional so Flux can start the pod before the Secret exists. Until the Node-RED keys are present, polls log an auth error and skip the POST.

## One-time HomeKit pairing

Ecobee pairs to **one HomeKit controller at a time**. If the thermostat is already in Apple Home, remove it there first. Pairing this collector takes that single slot. Apple Home cannot stay paired to the same Ecobee while this collector is the controller.

On the Ecobee, open the HomeKit pairing screen so the `XXX-XX-XXX` PIN is available. Then, from a clone that can reach the vm-staging API:

```zsh
export KUBECONFIG="${HOME}/.kube/staging-vm-cluster.yaml"

kubectl -n ecobee-homekit exec deploy/ecobee-homekit -- \
  python3 /app/collector.py discover

kubectl -n ecobee-homekit exec deploy/ecobee-homekit -- \
  python3 /app/collector.py pair --pin XXX-XX-XXX
```

If more than one unpaired HomeKit accessory is on the LAN, add `--host` with the Ecobee address or `--device-id` with the id printed by `discover`. The PIN is used only for that command. It is not written to the pairing file.

Confirm pairing and one live publish:

```zsh
kubectl -n ecobee-homekit exec deploy/ecobee-homekit -- \
  python3 /app/collector.py status

kubectl -n ecobee-homekit exec deploy/ecobee-homekit -- \
  python3 /app/collector.py once
```

`once` reads the sensors, POSTs Node-RED, and publishes MQTT when credentials are mounted. After that the loop keeps the 30-minute schedule. Restarting the pod keeps the pairing because `/data/pairing.json` is on the PVC.

To pair again, unpair the Ecobee from this controller (or factory-reset HomeKit on the thermostat), delete `/data/pairing.json` on the PVC, and run `pair` again.

## Tests

```zsh
python3 apps/vm-staging/ecobee-homekit/test_collector.py
kustomize build apps/vm-staging/ecobee-homekit
```
