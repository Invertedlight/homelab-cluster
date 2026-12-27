#!/usr/bin/env python3
"""LAN HomeKit collector for the vm-staging Ecobee thermostat and room sensors.

Polls Hallway temperature and humidity plus Main Floor and Bedroom
temperature, converts Celsius to Fahrenheit, and POSTs the indoor payload
Node-RED already accepts. Pairing keys stay on the PVC at PAIRING_FILE.
"""

from __future__ import annotations

import argparse
import asyncio
import base64
import json
import logging
import os
import re
import sys
import time
import urllib.error
import urllib.request
from typing import Any

LOG = logging.getLogger("ecobee-homekit")

INDOOR_FIELDS = (
    "indoor_humidity",
    "indoor_temp_hallway",
    "indoor_temp_main_floor",
    "indoor_temp_bedroom",
)

CHAR_CURRENT_TEMPERATURE = "11"
CHAR_CURRENT_HUMIDITY = "10"
CHAR_NAME = "23"
CHAR_CONFIGURED_NAME = "E3"
SERVICE_ACCESSORY_INFO = "3E"
SERVICE_THERMOSTAT = "4A"
SERVICE_HUMIDITY = "82"
SERVICE_TEMPERATURE = "8A"

PIN_RE = re.compile(r"^\d{3}-\d{2}-\d{3}$")
PAIRING_ALIAS = "ecobee"
DEFAULT_NODE_RED_URL = (
    "http://node-red.node-red.svc.cluster.local:1880/indoor-weather"
)
DEFAULT_MQTT_HOST = "mosquitto.mosquitto.svc.cluster.local"
DEFAULT_MQTT_TOPIC = "sensors/indoor-weather"


def env(name: str, default: str = "") -> str:
    value = os.environ.get(name)
    if value is None:
        return default
    return value.strip()


def pairing_path() -> str:
    return env("PAIRING_FILE", "/data/pairing.json")


def heartbeat_path() -> str:
    return env("HEARTBEAT_FILE", "/tmp/heartbeat")


def poll_interval_seconds() -> int:
    raw = env("POLL_INTERVAL_SECONDS", "1800")
    try:
        value = int(raw)
    except ValueError:
        return 1800
    return value if value > 0 else 1800


def sensor_names() -> dict[str, str]:
    return {
        "hallway": env("SENSOR_HALLWAY", "Hallway"),
        "main_floor": env("SENSOR_MAIN_FLOOR", "Main Floor"),
        "bedroom": env("SENSOR_BEDROOM", "Bedroom"),
    }


def write_heartbeat() -> None:
    path = heartbeat_path()
    directory = os.path.dirname(path)
    if directory:
        os.makedirs(directory, exist_ok=True)
    with open(path, "w", encoding="utf-8") as handle:
        handle.write(str(time.time()))


def normalize_hap_type(value: Any) -> str:
    text = str(value or "").strip().upper()
    if text.startswith("0X"):
        text = text[2:]
    if "-" in text:
        text = text.split("-", 1)[0]
    text = text.lstrip("0") or "0"
    return text


def normalize_name(value: Any) -> str:
    return " ".join(str(value or "").strip().lower().split())


def finite_number(value: Any) -> float | None:
    if isinstance(value, bool) or value is None:
        return None
    if isinstance(value, (int, float)):
        number = float(value)
    elif isinstance(value, str):
        try:
            number = float(value.strip())
        except ValueError:
            return None
    else:
        return None
    if number != number or number in (float("inf"), float("-inf")):
        return None
    return number


def round_tenth(value: float) -> float:
    return round(float(value) + 0.0, 1)


def celsius_to_fahrenheit(celsius: Any) -> float | None:
    number = finite_number(celsius)
    if number is None:
        return None
    return round_tenth(number * 9.0 / 5.0 + 32.0)


def humidity_percent(value: Any) -> float | None:
    number = finite_number(value)
    if number is None:
        return None
    return round_tenth(number)


def characteristic_map(service: dict[str, Any]) -> dict[str, Any]:
    mapped: dict[str, Any] = {}
    for characteristic in service.get("characteristics") or []:
        if not isinstance(characteristic, dict):
            continue
        mapped[normalize_hap_type(characteristic.get("type"))] = characteristic.get(
            "value"
        )
    return mapped


def accessory_info_name(accessory: dict[str, Any]) -> str:
    for service in accessory.get("services") or []:
        if not isinstance(service, dict):
            continue
        if normalize_hap_type(service.get("type")) != SERVICE_ACCESSORY_INFO:
            continue
        chars = characteristic_map(service)
        for key in (CHAR_CONFIGURED_NAME, CHAR_NAME):
            name = chars.get(key)
            if isinstance(name, str) and name.strip():
                return name.strip()
    return ""


def service_display_name(service: dict[str, Any], accessory_name: str) -> str:
    chars = characteristic_map(service)
    for key in (CHAR_CONFIGURED_NAME, CHAR_NAME):
        name = chars.get(key)
        if isinstance(name, str) and name.strip():
            return name.strip()
    return accessory_name


def extract_sensors(accessories: list[dict[str, Any]] | None) -> list[dict[str, Any]]:
    """Collapse each HomeKit accessory into one named temperature/humidity row.

    Ecobee exposes the thermostat and each room sensor as separate accessories.
    The thermostat accessory carries both current temperature and humidity.
    Room sensors carry temperature only.
    """
    sensors: list[dict[str, Any]] = []
    for accessory in accessories or []:
        if not isinstance(accessory, dict):
            continue
        accessory_name = accessory_info_name(accessory)
        accessory_temp = None
        accessory_humidity = None
        accessory_is_thermostat = False
        service_name = ""
        for service in accessory.get("services") or []:
            if not isinstance(service, dict):
                continue
            service_type = normalize_hap_type(service.get("type"))
            chars = characteristic_map(service)
            temp = finite_number(chars.get(CHAR_CURRENT_TEMPERATURE))
            humidity = finite_number(chars.get(CHAR_CURRENT_HUMIDITY))
            if service_type == SERVICE_THERMOSTAT:
                accessory_is_thermostat = True
            if temp is not None and accessory_temp is None:
                accessory_temp = temp
            if humidity is not None and accessory_humidity is None:
                accessory_humidity = humidity
            display = service_display_name(service, accessory_name)
            if display and not service_name and (temp is not None or humidity is not None):
                service_name = display
        if accessory_temp is None and accessory_humidity is None:
            continue
        sensors.append(
            {
                "name": accessory_name or service_name,
                "temperature_c": accessory_temp,
                "humidity": accessory_humidity,
                "thermostat": accessory_is_thermostat,
            }
        )
    return sensors


def names_match(candidate: str, expected: str) -> bool:
    left = normalize_name(candidate)
    right = normalize_name(expected)
    if not left or not right:
        return False
    return left == right or right in left or left in right


def find_named_sensor(
    sensors: list[dict[str, Any]], expected: str
) -> dict[str, Any] | None:
    matches = [sensor for sensor in sensors if names_match(sensor.get("name", ""), expected)]
    if not matches:
        return None
    with_temp = [sensor for sensor in matches if sensor.get("temperature_c") is not None]
    return (with_temp or matches)[0]


def thermostat_sensor(sensors: list[dict[str, Any]]) -> dict[str, Any] | None:
    thermostats = [sensor for sensor in sensors if sensor.get("thermostat")]
    if thermostats:
        return thermostats[0]
    humid = [
        sensor
        for sensor in sensors
        if sensor.get("humidity") is not None and sensor.get("temperature_c") is not None
    ]
    if len(humid) == 1:
        return humid[0]
    return None


def map_indoor_payload(
    accessories: list[dict[str, Any]] | None,
    names: dict[str, str] | None = None,
) -> dict[str, float | None]:
    labels = names or sensor_names()
    sensors = extract_sensors(accessories)
    hallway = find_named_sensor(sensors, labels["hallway"])
    thermostat = thermostat_sensor(sensors)
    if hallway is None:
        hallway = thermostat
    humidity_source = None
    if hallway is not None and hallway.get("humidity") is not None:
        humidity_source = hallway
    elif thermostat is not None and thermostat.get("humidity") is not None:
        humidity_source = thermostat
    else:
        humid = [sensor for sensor in sensors if sensor.get("humidity") is not None]
        if len(humid) == 1:
            humidity_source = humid[0]
    main_floor = find_named_sensor(sensors, labels["main_floor"])
    bedroom = find_named_sensor(sensors, labels["bedroom"])
    hallway_temp_c = None if hallway is None else hallway.get("temperature_c")
    if hallway_temp_c is None and thermostat is not None:
        hallway_temp_c = thermostat.get("temperature_c")
    return {
        "indoor_humidity": humidity_percent(
            None if humidity_source is None else humidity_source.get("humidity")
        ),
        "indoor_temp_hallway": celsius_to_fahrenheit(hallway_temp_c),
        "indoor_temp_main_floor": celsius_to_fahrenheit(
            None if main_floor is None else main_floor.get("temperature_c")
        ),
        "indoor_temp_bedroom": celsius_to_fahrenheit(
            None if bedroom is None else bedroom.get("temperature_c")
        ),
    }


def has_any_reading(payload: dict[str, Any]) -> bool:
    return any(finite_number(payload.get(field)) is not None for field in INDOOR_FIELDS)


def format_indoor_payload(payload: dict[str, Any]) -> dict[str, float | None]:
    formatted: dict[str, float | None] = {}
    for field in INDOOR_FIELDS:
        formatted[field] = finite_number(payload.get(field))
        if formatted[field] is not None:
            formatted[field] = round_tenth(formatted[field])
    return formatted


def encode_payload(payload: dict[str, Any]) -> bytes:
    return json.dumps(format_indoor_payload(payload), separators=(",", ":")).encode(
        "utf-8"
    )


def basic_auth_header(username: str, password: str) -> str:
    token = base64.b64encode(f"{username}:{password}".encode("utf-8")).decode("ascii")
    return f"Basic {token}"


def post_indoor_weather(
    payload: dict[str, Any],
    url: str | None = None,
    username: str | None = None,
    password: str | None = None,
    timeout: float = 15.0,
) -> int:
    target = url or env("NODE_RED_URL", DEFAULT_NODE_RED_URL)
    user = env("NODE_RED_USER") if username is None else username
    secret = env("NODE_RED_PASSWORD") if password is None else password
    if not user or not secret:
        raise RuntimeError(
            "Node-RED Basic Auth is missing. Create Secret ecobee-homekit-auth "
            "with keys node-red-user and node-red-password."
        )
    body = encode_payload(payload)
    request = urllib.request.Request(
        target,
        data=body,
        method="POST",
        headers={
            "Content-Type": "application/json",
            "Authorization": basic_auth_header(user, secret),
        },
    )
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            status = int(getattr(response, "status", 200))
            response.read()
            return status
    except urllib.error.HTTPError as exc:
        detail = exc.read().decode("utf-8", "replace")
        raise RuntimeError(
            f"Node-RED POST {target} failed with HTTP {exc.code}: {detail}"
        ) from exc


def mqtt_enabled() -> bool:
    return bool(env("MQTT_USERNAME") and env("MQTT_PASSWORD") and env("MQTT_HOST", DEFAULT_MQTT_HOST))


def publish_mqtt(payload: dict[str, Any], client_factory=None) -> None:
    if not mqtt_enabled():
        LOG.info("MQTT publish skipped: broker credentials are not mounted")
        return
    if client_factory is None:
        try:
            import paho.mqtt.client as mqtt
        except ImportError as exc:
            raise RuntimeError("paho-mqtt is not installed") from exc

        def client_factory():
            client_kwargs: dict[str, Any] = {}
            if hasattr(mqtt, "CallbackAPIVersion"):
                client_kwargs["callback_api_version"] = mqtt.CallbackAPIVersion.VERSION2
            return mqtt.Client(**client_kwargs)

    host = env("MQTT_HOST", DEFAULT_MQTT_HOST)
    port = int(env("MQTT_PORT", "1883") or "1883")
    topic = env("MQTT_TOPIC", DEFAULT_MQTT_TOPIC)
    body = encode_payload(payload).decode("utf-8")
    client = client_factory()
    client.username_pw_set(env("MQTT_USERNAME"), env("MQTT_PASSWORD"))
    client.connect(host, port, keepalive=30)
    result = client.publish(topic, body, qos=1, retain=True)
    result.wait_for_publish(timeout=10)
    client.disconnect()
    if result.rc != 0:
        raise RuntimeError(f"MQTT publish to {topic} failed with rc={result.rc}")
    LOG.info("published indoor readings to MQTT topic %s", topic)


def pairing_file_present(path: str | None = None) -> bool:
    target = path or pairing_path()
    if not os.path.isfile(target):
        return False
    try:
        with open(target, encoding="utf-8") as handle:
            data = json.load(handle)
    except (OSError, json.JSONDecodeError):
        return False
    return isinstance(data, dict) and bool(data)


def validate_pin(pin: str) -> str:
    text = str(pin or "").strip()
    if not PIN_RE.match(text):
        raise ValueError("HomeKit PIN must look like XXX-XX-XXX")
    return text


async def start_homekit():
    from aiohomekit import Controller
    from aiohomekit.zeroconf import ZeroconfServiceListener
    from zeroconf.asyncio import AsyncServiceBrowser, AsyncZeroconf

    zeroconf = AsyncZeroconf()
    listener = ZeroconfServiceListener()
    browser = AsyncServiceBrowser(
        zeroconf.zeroconf,
        ["_hap._tcp.local.", "_hap._udp.local."],
        listener=listener,
    )
    controller = Controller(async_zeroconf_instance=zeroconf)
    await controller.async_start()
    return zeroconf, controller, browser


async def stop_homekit(zeroconf, controller, browser) -> None:
    try:
        await controller.async_stop()
    finally:
        try:
            await browser.async_cancel()
        finally:
            await zeroconf.async_close()


async def discover_devices(timeout: float = 8.0) -> list[dict[str, Any]]:
    zeroconf, controller, browser = await start_homekit()
    try:
        await asyncio.sleep(timeout)
        found = []
        async for discovery in controller.async_discover():
            description = discovery.description
            found.append(
                {
                    "name": description.name,
                    "id": description.id,
                    "model": description.model,
                    "address": description.address,
                    "port": description.port,
                    "paired": bool(getattr(discovery, "paired", False)),
                }
            )
        found.sort(key=lambda item: (item["name"], item["id"]))
        return found
    finally:
        await stop_homekit(zeroconf, controller, browser)


def looks_like_ecobee(device: dict[str, Any]) -> bool:
    blob = " ".join(
        str(device.get(key) or "") for key in ("name", "model")
    ).lower()
    return "ecobee" in blob


def select_discovery(
    devices: list[Any],
    device_id: str = "",
    host: str = "",
    name: str = "",
) -> Any:
    selected = list(devices)
    if device_id:
        wanted = device_id.strip().lower()
        selected = [
            device
            for device in selected
            if str(getattr(device, "description", device).id).lower() == wanted
        ]
    if host:
        wanted_host = host.strip()
        selected = [
            device
            for device in selected
            if wanted_host
            in {
                str(getattr(device, "description", device).address),
                *list(getattr(getattr(device, "description", device), "addresses", []) or []),
            }
        ]
    if name:
        wanted_name = normalize_name(name)
        selected = [
            device
            for device in selected
            if wanted_name in normalize_name(getattr(device, "description", device).name)
        ]
    unpaired = [
        device for device in selected if not bool(getattr(device, "paired", False))
    ]
    pool = unpaired or selected
    if len(pool) == 1:
        return pool[0]
    ecobee = [
        device
        for device in pool
        if looks_like_ecobee(
            {
                "name": getattr(device, "description", device).name,
                "model": getattr(device, "description", device).model,
            }
        )
    ]
    if len(ecobee) == 1:
        return ecobee[0]
    if not pool:
        raise RuntimeError(
            "No HomeKit accessory matched. Run discover, confirm the Ecobee "
            "is unpaired from Apple Home, and retry with --host or --device-id."
        )
    listing = ", ".join(
        f"{getattr(device, 'description', device).name} "
        f"{getattr(device, 'description', device).id} "
        f"{getattr(device, 'description', device).address}"
        for device in pool
    )
    raise RuntimeError(
        "Multiple HomeKit accessories matched. Re-run pair with --device-id "
        f"or --host. Seen: {listing}"
    )


async def pair_ecobee(pin: str, device_id: str = "", host: str = "", name: str = "") -> None:
    pin = validate_pin(pin)
    path = pairing_path()
    if pairing_file_present(path):
        raise RuntimeError(
            f"Pairing file {path} already exists. The collector is already paired."
        )
    zeroconf, controller, browser = await start_homekit()
    try:
        await asyncio.sleep(8)
        discoveries = [discovery async for discovery in controller.async_discover()]
        discovery = select_discovery(discoveries, device_id=device_id, host=host, name=name)
        if getattr(discovery, "paired", False):
            raise RuntimeError(
                "The Ecobee reports that it is already paired. Ecobee pairs to "
                "one HomeKit controller at a time. Remove it from Apple Home, "
                "then retry."
            )
        LOG.info(
            "pairing %s id=%s address=%s",
            discovery.description.name,
            discovery.description.id,
            discovery.description.address,
        )
        finish = await discovery.async_start_pairing(PAIRING_ALIAS)
        pairing = await finish(pin)
        controller.aliases[PAIRING_ALIAS] = pairing
        controller.pairings[pairing.id] = pairing
        os.makedirs(os.path.dirname(path) or ".", exist_ok=True)
        controller.save_data(path)
        os.chmod(path, 0o600)
        accessories = await pairing.list_accessories_and_characteristics()
        payload = map_indoor_payload(accessories)
        LOG.info("paired; current mapped payload %s", json.dumps(payload))
    finally:
        await stop_homekit(zeroconf, controller, browser)


async def read_paired_accessories() -> list[dict[str, Any]]:
    path = pairing_path()
    if not pairing_file_present(path):
        raise RuntimeError(
            f"No pairing file at {path}. Pair once with: "
            "python3 /app/collector.py pair --pin XXX-XX-XXX"
        )
    zeroconf, controller, browser = await start_homekit()
    try:
        controller.load_data(path)
        pairing = controller.aliases.get(PAIRING_ALIAS)
        if pairing is None and controller.aliases:
            pairing = next(iter(controller.aliases.values()))
        if pairing is None:
            raise RuntimeError(f"Pairing file {path} has no usable alias")
        return await pairing.list_accessories_and_characteristics()
    finally:
        await stop_homekit(zeroconf, controller, browser)


async def collect_once(post: bool = True) -> dict[str, float | None]:
    accessories = await read_paired_accessories()
    payload = map_indoor_payload(accessories)
    LOG.info("mapped indoor payload %s", json.dumps(payload))
    if not has_any_reading(payload):
        raise RuntimeError("No indoor sensor readings were available")
    if post:
        status = post_indoor_weather(payload)
        LOG.info("posted indoor readings to Node-RED HTTP %s", status)
        try:
            publish_mqtt(payload)
        except Exception:
            LOG.exception("MQTT publish failed; Node-RED POST already succeeded")
    return payload


async def run_loop() -> None:
    interval = poll_interval_seconds()
    LOG.info("collector loop starting; poll interval %s seconds", interval)
    while True:
        write_heartbeat()
        try:
            if not pairing_file_present():
                LOG.warning(
                    "waiting for one-time pairing; kubectl exec pair --pin XXX-XX-XXX"
                )
            else:
                await collect_once(post=True)
        except Exception:
            LOG.exception("poll failed")
        write_heartbeat()
        await asyncio.sleep(interval)


def print_discoveries(devices: list[dict[str, Any]]) -> None:
    if not devices:
        print("no HomeKit accessories discovered")
        return
    for device in devices:
        paired = "paired" if device["paired"] else "unpaired"
        print(
            f"{device['name']} id={device['id']} model={device['model']} "
            f"address={device['address']}:{device['port']} {paired}"
        )


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="command")
    sub.add_parser("run", help="poll every POLL_INTERVAL_SECONDS")
    sub.add_parser("once", help="read sensors once and publish")
    sub.add_parser("discover", help="list HomeKit accessories on the LAN")
    sub.add_parser("status", help="show whether a pairing file is present")
    pair = sub.add_parser("pair", help="one-time HomeKit pairing")
    pair.add_argument("--pin", required=True, help="Ecobee HomeKit PIN XXX-XX-XXX")
    pair.add_argument("--device-id", default="", help="HomeKit accessory id")
    pair.add_argument("--host", default="", help="Ecobee LAN address")
    pair.add_argument("--name", default="", help="substring of the accessory name")
    return parser


def main(argv: list[str] | None = None) -> int:
    logging.basicConfig(
        level=logging.INFO,
        format="%(asctime)s %(levelname)s %(message)s",
    )
    parser = build_parser()
    args = parser.parse_args(argv)
    command = args.command or "run"
    try:
        if command == "run":
            asyncio.run(run_loop())
            return 0
        if command == "once":
            payload = asyncio.run(collect_once(post=True))
            print(json.dumps(payload))
            return 0
        if command == "discover":
            print_discoveries(asyncio.run(discover_devices()))
            return 0
        if command == "status":
            path = pairing_path()
            if pairing_file_present(path):
                print(f"paired file present at {path}")
                return 0
            print(f"not paired; missing {path}")
            return 1
        if command == "pair":
            asyncio.run(
                pair_ecobee(
                    args.pin,
                    device_id=args.device_id,
                    host=args.host,
                    name=args.name,
                )
            )
            print("pairing saved")
            return 0
    except Exception as exc:
        LOG.error("%s", exc)
        return 1
    parser.print_help()
    return 2


if __name__ == "__main__":
    sys.exit(main())
