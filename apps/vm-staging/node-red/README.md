# Node-RED on vm-staging

This overlay builds `apps/base/node-red`, then keeps a staging palette pin so Renovate can update Node-RED packages on staging first. Settings and the HTTP and socket gate come from the base directory. The weather flow is a staging override: `flows/weather-flow.json` adds indoor Ecobee ingest on `POST /indoor-weather`, a free Open-Meteo outside-weather feed that persists to Postgres and fills the top gauges, and a compact top dashboard. Production (`apps/base/node-red` and `apps/skynet`) still uses the outdoor-only base flow.

| Path | What it is |
| --- | --- |
| `palette/package.json` | Staging palette pin: `@flowfuse/node-red-dashboard@~1.41.0` and `@digitaloak/node-red-contrib-digitaloak-postgresql@~0.3.2`. |
| `flows/weather-flow.json` | Staging weather flow. **Outside Weather** is the first dashboard group, then compact **Gauges**, then **Weather Data**. The Gauges row is Outside Temp, Outside Humidity, Indoor Humidity, then Pressure, followed by the indoor temperature gauges. Open-Meteo is polled for city-level Cibolo coordinates in `WEATHER_LAT` / `WEATHER_LON`. Station altitude is the static `STATION_ALTITUDE_FT` flow env value `789.3` (feet). Each Open-Meteo lookup inserts parameterized outdoor rows into `public.weatherdata`. `POST /indoor-weather` still inserts parameterized indoor rows into the same table. |
| `ingress.yaml` | `node-red-staging.jameshomelab.org` |
| `node-red-admin-secret.yaml` | SOPS-encrypted staging admin user, password hash, and credential secret |

Anonymous visitors of `https://node-red-staging.jameshomelab.org/ui` can load Weather Data and see the gauges, text, status LED, and charts. Widget writes need the admin user at `/node-red-http-login`. `POST /indoor-weather` is an HTTP In route, so it also needs that admin Basic Auth (`http-node-auth.js`). The visitor rules and the flow import steps are in [apps/base/node-red/README.md](../../base/node-red/README.md).

On flow start and every 30 minutes, Node-RED requests `https://api.open-meteo.com/v1/forecast` for `WEATHER_LAT=29.56` and `WEATHER_LON=-98.23` (city-level Cibolo, TX only). The parser keeps current temperature in °F, `relative_humidity_2m` in %, converts `pressure_msl` (or `surface_pressure`) from hPa to inHg with `hPa * 0.029529983`, formats today's sunrise and sunset in America/Chicago, and maps the WMO `weather_code` to a condition plus today's high, low, and precipitation chance. That JSON is published to MQTT topic `weather/outside` with retain on the same broker as the outdoor sensor ingest. The same lookup inserts `altitude` `789.3`, station `pressure` in hPa, `temperature` in °F, and `humidity` in % into `public.weatherdata`, leaving the indoor columns null. The flow subscribes to `weather/outside` and fills the Outside Weather widgets. The parsed lookup also fills the Outside Temp, Outside Humidity, and Pressure gauges and appends the combined Temperature and Humidity charts. After an import, restore the cluster MQTT broker to `mosquitto.mosquitto.svc.cluster.local` port `1883`.

The combined Temperature chart plots Outdoor, Hallway, Main Floor, and Bedroom. The combined Humidity chart plots Outdoor and Indoor. Live MQTT, Open-Meteo, and `POST /indoor-weather` points append to those charts. On start, Node-RED loads the last 4 days from `public.weatherdata` and replaces each combined chart with every series so one source cannot wipe the other. A separate startup query restores the latest non-null `temperature`, `pressure`, `humidity`, `indoor_humidity`, `indoor_temp_hallway`, `indoor_temp_main_floor`, and `indoor_temp_bedroom` with per-column `ORDER BY timelog DESC LIMIT 1` lookups, so an indoor-only row cannot wipe the outside gauges and an outside-only row cannot wipe the indoor gauges.

The dashboard Altitude text, sea-level pressure correction, sensor inserts, and Open-Meteo inserts all use the static station altitude `789.3` ft. That value lives on the staging flow as the `STATION_ALTITUDE_FT` env var, with the same default in the flow functions, so it comes back after a pod restart when the imported flow starts. Indoor inserts do not write altitude. Open-Meteo stores station pressure in hPa so the startup restore can apply the same sea-level correction the Pressure gauge already expects.

The gitops init container still copies a committed flow onto `/data/flows.json` only when that file is missing. A volume that already has a flow keeps that file until you import `apps/vm-staging/node-red/flows/weather-flow.json` or reseed. After an import, restore the cluster MQTT broker and re-enter PostgreSQL credentials. The staging export already points WeatherData at `homelab-postgres-rw.database.svc.cluster.local` database `weatherdata`. Credentials stay out of Git.

```sh
sh apps/base/node-red/test-sync-gitops.sh
node apps/base/node-red/test-dashboard-auth.js
node apps/base/node-red/test-weather-flow.js
node apps/vm-staging/node-red/test-weather-flow.js
```
