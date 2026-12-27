// Validates the vm-staging Dashboard 2.0 weather flow, indoor ingest, and palette.
"use strict";

const fs = require("fs");
const path = require("path");

function fail(message) {
  console.error("FAIL: " + message);
  process.exit(1);
}

function ok(message) {
  console.log("ok: " + message);
}

const root = __dirname;
const repoRoot = path.resolve(root, "../../..");
const flow = JSON.parse(fs.readFileSync(path.join(root, "flows/weather-flow.json"), "utf8"));
const palette = JSON.parse(fs.readFileSync(path.join(root, "palette/package.json"), "utf8"));
const baseFlow = JSON.parse(
  fs.readFileSync(path.join(repoRoot, "apps/base/node-red/flows/weather-flow.json"), "utf8")
);
const kustomization = fs.readFileSync(path.join(root, "kustomization.yaml"), "utf8");

if (!Array.isArray(flow)) {
  fail("weather flow is not an array");
}

const types = new Set(flow.map((node) => node.type));
const required = [
  "mqtt-broker",
  "digitaloak-postgresql-connection-manager",
  "digitaloak-postgresql-query",
  "ui-base",
  "ui-page",
  "ui-group",
  "ui-theme",
  "ui-text",
  "ui-gauge",
  "ui-chart",
  "ui-template",
  "ui-spacer",
  "http in",
  "http response",
];
for (const type of required) {
  if (!types.has(type)) {
    fail("missing node type " + type);
  }
}

const forbidden = [
  "ui_base",
  "ui_tab",
  "ui_group",
  "ui_spacer",
  "ui_text",
  "ui_gauge",
  "ui_chart",
  "ui_led",
  "ui_template",
  "ui_switch",
  "ui_button",
];
for (const node of flow) {
  if (forbidden.includes(node.type)) {
    fail("Dashboard 1.0 node still present: " + node.type + " " + node.id);
  }
}

const inputWidgets = [
  "ui-button",
  "ui-dropdown",
  "ui-switch",
  "ui-slider",
  "ui-text-input",
  "ui-form",
];
for (const node of flow) {
  if (inputWidgets.includes(node.type)) {
    fail("public flow still has input widget " + node.type + " " + node.id);
  }
}

const ids = new Set();
for (const node of flow) {
  if (!node.id || ids.has(node.id)) {
    fail("missing or duplicate id " + node.id);
  }
  ids.add(node.id);
}

const base = flow.find((node) => node.type === "ui-base");
if (!base || base.path !== "/ui" || base.allowDebugView !== false) {
  fail("ui-base path or debug view is wrong");
}
const page = flow.find((node) => node.id === "628ef8144d99a970");
if (!page || page.type !== "ui-page" || page.ui !== base.id || page.theme !== "097479d2a7e4e001") {
  fail("Weather Data page is not wired to ui-base and the dark theme");
}

const templates = flow.filter((node) => node.type === "ui-template");
if (templates.length !== 2) {
  fail("expected a status template and a CSS template");
}
for (const template of templates) {
  if (/this\.send\s*\(|send\s*\(|widget-send|socket\.emit/.test(template.format || "")) {
    fail("ui-template can send from the browser: " + template.id);
  }
}
const status = templates.find((node) => node.templateScope === "local");
if (!status || !/weather-led/.test(status.format || "")) {
  fail("boolean status template is missing");
}

const humidity = flow.find((node) => node.id === "9217f241bcbdca5a");
if (!humidity || humidity.valueType !== "jsonata" || String(humidity.value).indexOf("payload.humidity") === -1) {
  fail("humidity ui-text is not bound to payload.humidity");
}
const altitude = flow.find((node) => node.id === "2f9188f163801664");
if (!altitude || altitude.valueType !== "jsonata" || String(altitude.value).indexOf("ft") === -1) {
  fail("altitude ui-text is not formatted in feet");
}

const pressureGauge = flow.find((node) => node.id === "cbb4ba7e0f920e45");
if (!pressureGauge || pressureGauge.value !== "payload.adj_pressure") {
  fail("pressure gauge is not bound to payload.adj_pressure");
}
const tempGauge = flow.find((node) => node.id === "4156c212eb25e8c4");
if (!tempGauge || tempGauge.value !== "payload.temperature") {
  fail("temperature gauge is not bound to payload.temperature");
}

const pressureFn = flow.find((node) => node.id === "433a5c43e967832e");
if (!pressureFn || String(pressureFn.func).indexOf("msg.ui_update") === -1) {
  fail("pressure function does not set Dashboard 2.0 ui_update");
}
const tempFn = flow.find((node) => node.id === "b463245f86a83ad4");
if (!tempFn || String(tempFn.func).indexOf("msg.ui_update") === -1) {
  fail("temperature function does not set Dashboard 2.0 ui_update");
}

for (const chart of flow.filter((node) => node.type === "ui-chart")) {
  if (chart.yAxisProperty !== "payload" || chart.category !== "topic") {
    fail("chart " + chart.id + " is not using payload/topic series");
  }
  if (chart.removeOlder !== 4 || String(chart.removeOlderUnit) !== "86400") {
    fail("chart " + chart.id + " is not using the 4-day window");
  }
}

const changeId = "9ff796d2663996e4";
function wiresTo(node, id) {
  return Array.isArray(node.wires) && node.wires.some((ports) => Array.isArray(ports) && ports.includes(id));
}
const hpa = flow.find((node) => node.type === "inject" && node.name === "Editor: hPa");
const inhg = flow.find((node) => node.type === "inject" && node.name === "Editor: inHg");
if (!hpa || !wiresTo(hpa, changeId) || !inhg || !wiresTo(inhg, changeId)) {
  fail("editor unit injects are missing");
}

const mqtt = flow.find((node) => node.id === "1d1706423033665c");
if (!mqtt || mqtt.type !== "mqtt in" || mqtt.topic !== "sensors/weather") {
  fail("outdoor MQTT ingest is missing");
}
const statusMqtt = flow.find((node) => node.id === "7c471a09c60fb7d9");
if (!statusMqtt || statusMqtt.topic !== "sensors/status/weather") {
  fail("outdoor status MQTT ingest is missing");
}

const secretKey = /^(password|passwd|secret|token|apikey|api_key|credential|credentialsecret|access_token|refresh_token|authorization)$/i;
function walk(value, where) {
  if (Array.isArray(value)) {
    value.forEach((item, index) => walk(item, where + "[" + index + "]"));
    return;
  }
  if (!value || typeof value !== "object") {
    return;
  }
  for (const [key, child] of Object.entries(value)) {
    if (key === "credentials" && child && typeof child === "object" && Object.keys(child).length > 0) {
      fail("non-empty credentials at " + where);
    }
    if (secretKey.test(key) && child !== "" && child != null) {
      fail("secret field " + key + " at " + where);
    }
    walk(child, where + "." + key);
  }
}
walk(flow, "$");

const weatherData = flow.find((node) => node.id === "b6d92e0a600e272b");
if (
  !weatherData ||
  weatherData.host !== "homelab-postgres-rw.database.svc.cluster.local" ||
  weatherData.database !== "weatherdata" ||
  weatherData.port !== "5432"
) {
  fail("WeatherData config is not pointed at staging Postgres weatherdata");
}
if (weatherData.credentials && Object.keys(weatherData.credentials).length > 0) {
  fail("WeatherData credentials must stay empty in Git");
}

const insert = flow.find((node) => node.id === "d573406aaa5189d4");
if (!insert || insert.type !== "digitaloak-postgresql-query" || insert.server !== "b6d92e0a600e272b") {
  fail("WeatherDataInsert is not wired to the WeatherData config node");
}

const indoorGroup = flow.find((node) => node.type === "ui-group" && node.name === "Indoor Weather");
if (!indoorGroup || indoorGroup.page !== "628ef8144d99a970" || indoorGroup.width !== 12 || indoorGroup.order !== 2) {
  fail("Indoor Weather group is missing or not on the Weather Data page");
}
const outdoorGroup = flow.find((node) => node.id === "6dd2fb88d99ba040");
if (!outdoorGroup || outdoorGroup.name !== "Weather Data") {
  fail("existing outdoor Weather Data group changed");
}

function widget(label, type) {
  const node = flow.find((item) => item.group === indoorGroup.id && item.type === type && (item.label === label || item.title === label));
  if (!node) {
    fail("missing indoor widget " + type + " " + label);
  }
  return node;
}
widget("Indoor Humidity", "ui-text");
widget("Hallway (Thermostat)", "ui-gauge");
widget("Main Floor", "ui-gauge");
widget("Bedroom", "ui-gauge");
widget("Indoor Updated Last", "ui-text");
const indoorTempChart = widget("Indoor Temperatures", "ui-chart");
if (indoorTempChart.showLegend !== true || indoorTempChart.chartType !== "line") {
  fail("Indoor Temperatures chart must be a line chart with a legend");
}
const indoorHumChart = widget("Indoor Humidity", "ui-chart");
if (indoorHumChart.chartType !== "line") {
  fail("Indoor Humidity chart must be a line chart");
}

const httpIn = flow.find((node) => node.type === "http in" && node.url === "/indoor-weather");
if (!httpIn || httpIn.method !== "post") {
  fail("POST /indoor-weather HTTP In node is missing");
}
const validate = flow.find((node) => node.id === httpIn.wires[0][0]);
if (!validate || validate.type !== "function" || validate.outputs !== 2) {
  fail("indoor HTTP In is not wired to a two-output validator");
}
const rejectId = validate.wires[0][0];
const acceptId = validate.wires[1][0];
const rejectNode = flow.find((node) => node.id === rejectId);
const store = flow.find((node) => node.id === acceptId);
if (!rejectNode || rejectNode.type !== "http response") {
  fail("invalid indoor payloads must reach an http response node");
}
if (!store || store.type !== "function") {
  fail("valid indoor payloads must reach the store function");
}
if (!wiresTo(store, "d573406aaa5189d4")) {
  fail("store function does not insert through WeatherDataInsert");
}
const httpResponses = flow.filter((node) => node.type === "http response");
if (httpResponses.length < 2) {
  fail("expected HTTP 400 and HTTP 200 response nodes");
}
if (String(store.func).indexOf("insert into public.weatherdata") === -1) {
  fail("store function does not insert into public.weatherdata");
}
if (String(store.func).indexOf("$1") === -1 || String(store.func).indexOf("values:") === -1) {
  fail("store function is not using a parameterized query");
}
if (/indoor_humidity.?\+|'\s*\+\s*/.test(store.func) && String(store.func).indexOf("$1") === -1) {
  fail("store function concatenates indoor values into SQL");
}
if (String(store.func).indexOf("global.set(key, value)") === -1) {
  fail("store function does not cache indoor readings in global context");
}
for (const key of ["indoor_humidity", "indoor_temp_hallway", "indoor_temp_main_floor", "indoor_temp_bedroom"]) {
  if (String(store.func).indexOf('"' + key + '"') === -1) {
    fail("store function does not name " + key);
  }
}

function cloneMessage(msg) {
  return JSON.parse(JSON.stringify(msg));
}
function runFunction(func, msg, globalStore) {
  const global = {
    get: function (key) {
      return globalStore[key];
    },
    set: function (key, value) {
      globalStore[key] = value;
    },
  };
  const node = {
    error: function () {},
    warn: function () {},
    send: function () {},
  };
  const runner = new Function("msg", "global", "node", "RED", func);
  return runner(msg, global, node, { util: { cloneMessage: cloneMessage } });
}

const sample = {
  indoor_humidity: 39,
  indoor_temp_hallway: 69.4,
  indoor_temp_main_floor: 69.1,
  indoor_temp_bedroom: 67.5,
};
const accepted = runFunction(validate.func, { payload: sample }, {});
if (!Array.isArray(accepted) || accepted[0] !== null || !accepted[1] || accepted[1].indoor_readings.indoor_humidity !== 39) {
  fail("validator rejected a complete indoor payload");
}
const subset = runFunction(
  validate.func,
  { payload: { indoor_humidity: null, indoor_temp_hallway: 69.4, indoor_temp_main_floor: null, indoor_temp_bedroom: null } },
  {}
);
if (!Array.isArray(subset) || subset[0] !== null || subset[1].indoor_readings.indoor_temp_hallway !== 69.4) {
  fail("validator rejected a subset with null sensors");
}
const rejectedCases = [
  {},
  { indoor_humidity: null, indoor_temp_hallway: null, indoor_temp_main_floor: null, indoor_temp_bedroom: null },
  { indoor_humidity: "39" },
  { indoor_temp_hallway: Number.NaN },
  { indoor_temp_bedroom: Infinity },
  "",
  "not-json",
  [39, 69.4],
];
for (const payload of rejectedCases) {
  const result = runFunction(validate.func, { payload: payload }, {});
  if (!Array.isArray(result) || !result[0] || result[0].statusCode !== 400 || result[1] !== null) {
    fail("validator accepted a bad payload: " + JSON.stringify(payload));
  }
}

const globals = {};
const stored = runFunction(store.func, { indoor_readings: accepted[1].indoor_readings, payload: accepted[1].indoor_readings }, globals);
if (!Array.isArray(stored) || stored.length !== 3) {
  fail("store function did not fan out insert, dashboard, and HTTP messages");
}
if (
  !stored[0].query ||
  stored[0].query.text.indexOf("insert into public.weatherdata") === -1 ||
  stored[0].query.values.join(",") !== "39,69.4,69.1,67.5"
) {
  fail("store function did not build the parameterized indoor insert");
}
if (globals.indoor_humidity !== 39 || globals.indoor_temp_bedroom !== 67.5) {
  fail("store function did not cache indoor readings in global context");
}

const dash = flow.find((node) => node.name === "Update Indoor Dashboard");
const http200prep = flow.find((node) => node.name === "Indoor 200 JSON");
if (!dash || !http200prep) {
  fail("dashboard update or HTTP 200 JSON function is missing");
}
if (!wiresTo(store, dash.id) || !wiresTo(store, http200prep.id)) {
  fail("store function is not wired to dashboard update and HTTP 200");
}
const http200 = flow.find((node) => node.id === http200prep.wires[0][0]);
if (!http200 || http200.type !== "http response") {
  fail("HTTP 200 JSON is not wired to an http response node");
}
const okResponse = runFunction(http200prep.func, stored[2], globals);
if (!okResponse || okResponse.statusCode !== 200 || !okResponse.payload || okResponse.payload.ok !== true) {
  fail("HTTP 200 payload is not { ok: true, ... }");
}

const dashOut = runFunction(dash.func, stored[1], globals);
if (!Array.isArray(dashOut) || dashOut.length !== 7) {
  fail("dashboard update did not emit the indoor widgets and charts");
}
if (String(dashOut[0].payload).indexOf("%") === -1) {
  fail("indoor humidity text is not formatted in %");
}

const tempsFn = flow.find((node) => node.name === "Chart Indoor Temperatures");
const humFn = flow.find((node) => node.name === "Chart Indoor Humidity");
const tempPoints = runFunction(tempsFn.func, {}, globals);
if (!Array.isArray(tempPoints) || !Array.isArray(tempPoints[0]) || tempPoints[0].length !== 3) {
  fail("indoor temperature chart function did not emit Hallway, Main Floor, and Bedroom");
}
const topics = tempPoints[0].map((point) => point.topic).sort().join(",");
if (topics !== "Bedroom,Hallway,Main Floor") {
  fail("indoor temperature chart topics drifted: " + topics);
}
const humPoint = runFunction(humFn.func, {}, globals);
if (!humPoint || humPoint.topic !== "Indoor Humidity" || humPoint.payload !== 39) {
  fail("indoor humidity chart function did not emit Indoor Humidity");
}

if (!Array.isArray(baseFlow) || baseFlow.length !== 66) {
  fail("base weather flow is no longer the 66-node outdoor export");
}
if (baseFlow.some((node) => node.type === "http in" || (node.name && String(node.name).indexOf("Indoor") !== -1))) {
  fail("base weather flow was changed with indoor ingest");
}
const baseWeatherData = baseFlow.find((node) => node.id === "b6d92e0a600e272b");
if (!baseWeatherData || baseWeatherData.host !== "localhost" || baseWeatherData.database !== "weather data") {
  fail("base WeatherData config was changed");
}

if (kustomization.indexOf("flows/weather-flow.json") === -1 || kustomization.indexOf("behavior: merge") === -1) {
  fail("staging kustomization does not merge the indoor weather flow");
}
if (kustomization.indexOf("node-red-gitops") === -1) {
  fail("staging kustomization does not merge node-red-gitops");
}

const deps = palette.dependencies || {};
if (deps["@flowfuse/node-red-dashboard"] !== "~1.41.0") {
  fail("palette is not pinned to @flowfuse/node-red-dashboard@~1.41.0");
}
if (deps["@digitaloak/node-red-contrib-digitaloak-postgresql"] !== "~0.3.2") {
  fail("postgresql palette range drifted");
}
if (deps["node-red-dashboard"] || deps["node-red-contrib-ui-led"]) {
  fail("deprecated dashboard packages are still listed");
}

ok("staging weather flow is Dashboard 2.0, view-only, and wired for indoor ingest");
console.log("staging weather flow checks passed");
