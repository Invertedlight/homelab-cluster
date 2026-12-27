# Node-RED weather flow

`weather-flow.json` started as the June 3, 2023 export from the Mac mini's
`~/.node-red/flows_Mac-mini.local.json`. It contains 66 nodes on the `Flow 1`
tab, including the Weather Data dashboard, MQTT input, UDP input, and PostgreSQL
queries. The dashboard nodes are FlowFuse Dashboard 2.0 (`ui-base`, `ui-page`,
`ui-group`, `ui-theme`, `ui-text`, `ui-gauge`, `ui-chart`, `ui-spacer`,
`ui-template`). The public inHg/hPa switch is now two editor injects (`Editor: hPa`
and `Editor: inHg`), so the dashboard page has no input widget. The export
contains no saved MQTT or PostgreSQL credentials.

To restore it, use **Import** in the Node-RED editor and select this file, or
replace `/data/flows.json` in the Node-RED data volume and restart the pod. Do
not replace `flows_cred.json` or change Node-RED's `credential-secret`.

The palette also needs these packages installed in `/data`:

```sh
npm install --prefix /data \
  @flowfuse/node-red-dashboard@~1.41.0 \
  @digitaloak/node-red-contrib-digitaloak-postgresql@~0.3.2
```

After importing, configure the MQTT broker and PostgreSQL connection manager
for their cluster service addresses and re-enter their credentials. The original
export points both connections at `localhost`, which is not those services when
running in the cluster.
