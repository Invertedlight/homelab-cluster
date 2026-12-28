# Home Assistant (vm-staging)

Staging overlay for `apps/base/home-assistant`, exposed at
`https://home-assistant-staging.jameshomelab.org`.

Because an Ecobee thermostat can only pair with one HomeKit Controller at a
time, **production Home Assistant** (`apps/skynet/home-assistant`,
`https://home-assistant.jameshomelab.org`) is the single Ecobee owner and
feeds indoor weather every 15 minutes to **both** production and `vm-staging`
Node-RED.

This staging overlay overrides `packages/indoor_weather.yaml` with an empty
package so staging Home Assistant does not attempt duplicate Ecobee POSTs,
while keeping `home-assistant-staging.jameshomelab.org` available for testing
Home Assistant upgrades and config changes.

## Tests

```sh
python3 apps/base/home-assistant/test_seed_config.py
kustomize build apps/vm-staging/home-assistant
```
