# Node-RED weather flow

`weather-flow.json` is the shared FlowFuse Dashboard 2.0 weather flow used by
both production (`skynet`) and `vm-staging`. It includes:

- **Outside Weather:** 15-minute Open-Meteo polling for city-level Cibolo
  coordinates (`WEATHER_LAT`/`WEATHER_LON`), Air Quality & Allergy card,
  sunrise/sunset, Today's and Tomorrow's forecasts with icons, and MQTT
  `weather/outside` publishing/subscription.
- **Gauges & Charts:** Outside Temp, Outside Humidity, Pressure (with static
  `STATION_ALTITUDE_FT=789.3` sea-level correction), indoor Ecobee gauges,
  and combined 4-day Temperature (5 °F ticks), Humidity (5% ticks), and
  Pressure (1 hPa ticks, 10 hPa minimum span) charts persisted to
  `public.weatherdata` on
  `homelab-postgres-rw.database.svc.cluster.local`. All three charts hide
  unlabeled sub-ticks.
- **Indoor ingest:** `POST /indoor-weather` (admin Basic Auth) for Home
  Assistant Ecobee readings.
- **Public view-only `/ui`:** Dashboard controls accept input only after admin
  HTTP login; inHg/hPa switching uses editor injects (`Editor: hPa` and
  `Editor: inHg`). The export contains no saved MQTT or PostgreSQL credentials.

To restore or update an existing volume, use **Import** in the Node-RED editor
and select this file, or replace `/data/flows.json` on the data volume and
restart the pod. Do not replace `flows_cred.json` or change Node-RED's
`credential-secret`.

The palette needs these packages installed in `/data` (managed automatically by
the `gitops-sync` init container from `apps/base/node-red/palette/package.json`):

```sh
npm install --prefix /data \
  @flowfuse/node-red-dashboard@~1.41.0 \
  @digitaloak/node-red-contrib-digitaloak-postgresql@~0.3.2
```

After importing, configure the MQTT broker for the cluster Mosquitto service
and re-enter PostgreSQL credentials. `WeatherData` already points at
`homelab-postgres-rw.database.svc.cluster.local` database `weatherdata`.
That database is declared by CNPG Database CR `database/weatherdata` on both
clusters. The login role password stays in `flows_cred.json`. Shared
PostgreSQL operations, including the nightly dump `CONNECT` grant, are in
[docs/homelab-postgres.md](../../../../docs/homelab-postgres.md).
