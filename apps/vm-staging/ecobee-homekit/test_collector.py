#!/usr/bin/env python3
"""Unit tests for Ecobee HomeKit sensor mapping and payload formatting."""

from __future__ import annotations

import json
import sys
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent))

import collector


def hap_char(char_type: str, value):
    return {"type": char_type, "value": value}


def hap_service(service_type: str, characteristics, name: str | None = None):
    chars = list(characteristics)
    if name is not None:
        chars.append(hap_char(collector.CHAR_NAME, name))
    return {"type": service_type, "characteristics": chars}


def hap_accessory(name: str, services):
    info = hap_service(
        collector.SERVICE_ACCESSORY_INFO,
        [hap_char(collector.CHAR_NAME, name)],
    )
    return {"aid": 1, "services": [info, *services]}


def ecobee_accessories(
    hallway_c=20.8,
    humidity=39.0,
    main_c=20.6,
    bedroom_c=19.7,
    include_main=True,
    include_bedroom=True,
    include_hallway=True,
):
    accessories = []
    if include_hallway:
        accessories.append(
            hap_accessory(
                "Hallway",
                [
                    hap_service(
                        collector.SERVICE_THERMOSTAT,
                        [hap_char("11", hallway_c)],
                        name="Hallway",
                    ),
                    hap_service(
                        collector.SERVICE_HUMIDITY,
                        [hap_char("10", humidity)],
                    ),
                ],
            )
        )
    if include_main:
        accessories.append(
            hap_accessory(
                "Main Floor",
                [
                    hap_service(
                        collector.SERVICE_TEMPERATURE,
                        [hap_char("11", main_c)],
                    )
                ],
            )
        )
    if include_bedroom:
        accessories.append(
            hap_accessory(
                "Bedroom",
                [
                    hap_service(
                        collector.SERVICE_TEMPERATURE,
                        [hap_char("11", bedroom_c)],
                    )
                ],
            )
        )
    return accessories


class ConversionTests(unittest.TestCase):
    def test_celsius_to_fahrenheit_rounds_to_one_decimal(self):
        self.assertEqual(collector.celsius_to_fahrenheit(0), 32.0)
        self.assertEqual(collector.celsius_to_fahrenheit(20), 68.0)
        self.assertEqual(collector.celsius_to_fahrenheit(21.5), 70.7)
        self.assertEqual(collector.celsius_to_fahrenheit(20.8), 69.4)
        self.assertEqual(collector.celsius_to_fahrenheit(19.722), 67.5)

    def test_invalid_temperature_is_none(self):
        self.assertIsNone(collector.celsius_to_fahrenheit(None))
        self.assertIsNone(collector.celsius_to_fahrenheit("warm"))
        self.assertIsNone(collector.celsius_to_fahrenheit(True))


class MappingTests(unittest.TestCase):
    def test_maps_hallway_main_floor_and_bedroom(self):
        payload = collector.map_indoor_payload(ecobee_accessories())
        self.assertEqual(
            payload,
            {
                "indoor_humidity": 39.0,
                "indoor_temp_hallway": 69.4,
                "indoor_temp_main_floor": 69.1,
                "indoor_temp_bedroom": 67.5,
            },
        )

    def test_thermostat_fallback_when_hallway_name_is_missing(self):
        accessories = [
            hap_accessory(
                "ecobee",
                [
                    hap_service(
                        collector.SERVICE_THERMOSTAT,
                        [hap_char("11", 20.8)],
                    ),
                    hap_service(
                        collector.SERVICE_HUMIDITY,
                        [hap_char("10", 41.2)],
                    ),
                ],
            )
        ]
        payload = collector.map_indoor_payload(accessories)
        self.assertEqual(payload["indoor_temp_hallway"], 69.4)
        self.assertEqual(payload["indoor_humidity"], 41.2)
        self.assertIsNone(payload["indoor_temp_main_floor"])
        self.assertIsNone(payload["indoor_temp_bedroom"])

    def test_partial_sensor_fallback_uses_null(self):
        payload = collector.map_indoor_payload(
            ecobee_accessories(include_main=False, include_bedroom=False)
        )
        self.assertEqual(payload["indoor_humidity"], 39.0)
        self.assertEqual(payload["indoor_temp_hallway"], 69.4)
        self.assertIsNone(payload["indoor_temp_main_floor"])
        self.assertIsNone(payload["indoor_temp_bedroom"])

    def test_missing_humidity_is_null(self):
        accessories = ecobee_accessories()
        accessories[0]["services"] = [
            service
            for service in accessories[0]["services"]
            if collector.normalize_hap_type(service["type"]) != collector.SERVICE_HUMIDITY
        ]
        payload = collector.map_indoor_payload(accessories)
        self.assertIsNone(payload["indoor_humidity"])
        self.assertEqual(payload["indoor_temp_hallway"], 69.4)

    def test_full_uuid_types_still_map(self):
        accessories = [
            {
                "services": [
                    {
                        "type": "0000003E-0000-1000-8000-0026BB765291",
                        "characteristics": [
                            {
                                "type": "00000023-0000-1000-8000-0026BB765291",
                                "value": "Bedroom",
                            }
                        ],
                    },
                    {
                        "type": "0000008A-0000-1000-8000-0026BB765291",
                        "characteristics": [
                            {
                                "type": "00000011-0000-1000-8000-0026BB765291",
                                "value": 19.7,
                            }
                        ],
                    },
                ]
            }
        ]
        payload = collector.map_indoor_payload(accessories)
        self.assertEqual(payload["indoor_temp_bedroom"], 67.5)
        self.assertIsNone(payload["indoor_temp_hallway"])


class PayloadTests(unittest.TestCase):
    def test_http_and_mqtt_payload_keys_and_nulls(self):
        payload = collector.map_indoor_payload(
            ecobee_accessories(include_bedroom=False)
        )
        encoded = collector.encode_payload(payload)
        decoded = json.loads(encoded.decode("utf-8"))
        self.assertEqual(
            list(decoded),
            [
                "indoor_humidity",
                "indoor_temp_hallway",
                "indoor_temp_main_floor",
                "indoor_temp_bedroom",
            ],
        )
        self.assertEqual(decoded["indoor_humidity"], 39.0)
        self.assertEqual(decoded["indoor_temp_hallway"], 69.4)
        self.assertEqual(decoded["indoor_temp_main_floor"], 69.1)
        self.assertIsNone(decoded["indoor_temp_bedroom"])
        self.assertTrue(collector.has_any_reading(decoded))

    def test_all_null_payload_is_not_publishable(self):
        payload = collector.format_indoor_payload({})
        self.assertFalse(collector.has_any_reading(payload))

    def test_basic_auth_header(self):
        header = collector.basic_auth_header("admin", "secret")
        self.assertTrue(header.startswith("Basic "))
        self.assertNotIn("secret", header)

    def test_post_requires_node_red_credentials(self):
        with mock.patch.dict("os.environ", {"NODE_RED_USER": "", "NODE_RED_PASSWORD": ""}):
            with self.assertRaises(RuntimeError):
                collector.post_indoor_weather(
                    {"indoor_temp_hallway": 69.4},
                    username="",
                    password="",
                )

    def test_post_sends_json_and_basic_auth(self):
        captured = {}

        class FakeResponse:
            status = 200

            def read(self):
                return b'{"ok":true}'

            def __enter__(self):
                return self

            def __exit__(self, *args):
                return False

        def fake_urlopen(request, timeout=0):
            captured["url"] = request.full_url
            captured["method"] = request.get_method()
            captured["headers"] = dict(request.header_items())
            captured["body"] = request.data
            captured["timeout"] = timeout
            return FakeResponse()

        payload = collector.map_indoor_payload(ecobee_accessories())
        with mock.patch("urllib.request.urlopen", fake_urlopen):
            status = collector.post_indoor_weather(
                payload,
                url="http://node-red.node-red.svc.cluster.local:1880/indoor-weather",
                username="admin",
                password="secret",
            )
        self.assertEqual(status, 200)
        self.assertEqual(captured["method"], "POST")
        self.assertEqual(
            captured["url"],
            "http://node-red.node-red.svc.cluster.local:1880/indoor-weather",
        )
        headers = {key.lower(): value for key, value in captured["headers"].items()}
        self.assertEqual(headers["content-type"], "application/json")
        self.assertEqual(headers["authorization"], collector.basic_auth_header("admin", "secret"))
        self.assertEqual(json.loads(captured["body"].decode("utf-8")), payload)

    def test_mqtt_publish_uses_same_json(self):
        published = {}

        class FakeResult:
            rc = 0

            def wait_for_publish(self, timeout=0):
                return None

        class FakeClient:
            def __init__(self, *args, **kwargs):
                pass

            def username_pw_set(self, username, password):
                published["username"] = username
                published["password"] = password

            def connect(self, host, port, keepalive=30):
                published["host"] = host
                published["port"] = port

            def publish(self, topic, body, qos=0, retain=False):
                published["topic"] = topic
                published["body"] = body
                published["qos"] = qos
                published["retain"] = retain
                return FakeResult()

            def disconnect(self):
                published["disconnected"] = True

        payload = collector.map_indoor_payload(ecobee_accessories())
        env = {
            "MQTT_USERNAME": "mqtt-user",
            "MQTT_PASSWORD": "mqtt-pass",
            "MQTT_HOST": "mosquitto.mosquitto.svc.cluster.local",
            "MQTT_PORT": "1883",
            "MQTT_TOPIC": "sensors/indoor-weather",
        }
        with mock.patch.dict("os.environ", env, clear=False):
            collector.publish_mqtt(payload, client_factory=FakeClient)
        self.assertEqual(published["topic"], "sensors/indoor-weather")
        self.assertEqual(json.loads(published["body"]), payload)
        self.assertEqual(published["host"], "mosquitto.mosquitto.svc.cluster.local")
        self.assertEqual(published["port"], 1883)
        self.assertEqual(published["username"], "mqtt-user")
        self.assertTrue(published["retain"])


class PairingHelperTests(unittest.TestCase):
    def test_pin_format(self):
        self.assertEqual(collector.validate_pin("123-45-678"), "123-45-678")
        with self.assertRaises(ValueError):
            collector.validate_pin("12345678")

    def test_select_single_ecobee(self):
        class Desc:
            def __init__(self, name, device_id, address, model="ecobee"):
                self.name = name
                self.id = device_id
                self.address = address
                self.addresses = [address]
                self.model = model

        class Device:
            def __init__(self, desc, paired=False):
                self.description = desc
                self.paired = paired

        chosen = collector.select_discovery(
            [
                Device(Desc("Lamp", "aa:bb", "192.168.68.10", model="Hue")),
                Device(Desc("ecobee", "cc:dd", "192.168.68.20")),
            ]
        )
        self.assertEqual(chosen.description.address, "192.168.68.20")


if __name__ == "__main__":
    unittest.main()
