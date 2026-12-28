# Home Assistant (skynet production)

Production Home Assistant on `skynet`. It owns the single Ecobee HomeKit
Device pairing, bridges the thermostat back to Apple Home via HomeKit Bridge,
and posts indoor readings every 15 minutes to **both**:

1. **Production Node-RED:** `http://node-red.node-red.svc.cluster.local:1880/indoor-weather` (in-cluster Basic Auth)
2. **Staging Node-RED:** `https://node-red-staging.jameshomelab.org/indoor-weather` (Cloudflare Access service token + staging Basic Auth)

Both `rest_command` calls run with `continue_on_error: true`, so a staging
outage never interrupts production updates.

## Prerequisites

1. **Cloudflare:** `*.jameshomelab.org` already points to the `skynet`
   Cloudflare tunnel. Add a James-only Cloudflare Access application for
   `home-assistant.jameshomelab.org` if you want external access gated behind
   Cloudflare Access.
2. **Kubernetes Secret `home-assistant/home-assistant-secrets`:** Create from
   [home-assistant-secrets.example.yaml](home-assistant-secrets.example.yaml)
   with production Node-RED Basic Auth, staging Node-RED Basic Auth, and the
   Cloudflare Access service token (`CF-Access-Client-Id` /
   `CF-Access-Client-Secret`) authorized for `node-red-staging.jameshomelab.org`.
   Restart `deploy/home-assistant` after creating or rotating the Secret so
   `seed_config.py` rewrites `/config/secrets.yaml`.

## Onboarding & Ecobee Pairing

1. Open `https://home-assistant.jameshomelab.org` and create the owner account.
2. **Settings → Devices & Services → Add Integration → Apple → HomeKit Device**
   and pair the Ecobee (and Main Floor / Bedroom sensors) with the 8-digit code
   from the thermostat screen. Do not store the pairing code in Git or chat.
3. **Settings → Devices & Services → Add Integration → HomeKit Bridge** to
   expose the Ecobee climate entity and indoor sensors back to Apple Home.

## Verify Dual-Feed POSTs

The automation **Post indoor weather to Node-RED (prod and staging)** runs at
minutes 0, 15, 30, and 45:

- `https://nodered.jameshomelab.org/ui/` and `https://weather.jameshomelab.org/ui/weather` show Hallway, Main Floor, Bedroom, and indoor humidity
- `https://node-red-staging.jameshomelab.org/ui/` and `https://weather-staging.jameshomelab.org/ui/weather` show the same indoor readings
- `kubectl -n home-assistant logs deploy/home-assistant` has no `rest_command` 401/403 errors

## Tests

```sh
python3 apps/base/home-assistant/test_seed_config.py
kustomize build apps/skynet/home-assistant
```
