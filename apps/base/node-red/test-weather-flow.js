// Validates the shared Dashboard 2.0 weather flow, indoor ingest, palette, and
// Temperature / Humidity / Pressure chart grids used by skynet and vm-staging.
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
  "http request",
  "mqtt in",
  "mqtt out",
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
const displayTemplates = templates.filter((node) => node.group === "c8f1a4d70e2b3956");
if (templates.length !== 6 || displayTemplates.length !== 4) {
  fail("expected a status template, a CSS template, and the Air Quality, Sunrise, Sunset, and forecast templates");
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

const tab = flow.find((node) => node.id === "e957afae9c5319c9");
const stationAltEnv = ((tab && tab.env) || []).find((item) => item.name === "STATION_ALTITUDE_FT");
if (!stationAltEnv || String(stationAltEnv.value) !== "789.3" || stationAltEnv.type !== "num") {
  fail("flow env is missing the static 789.3 ft station altitude");
}
const weatherLatEnv = ((tab && tab.env) || []).find((item) => item.name === "WEATHER_LAT");
const weatherLonEnv = ((tab && tab.env) || []).find((item) => item.name === "WEATHER_LON");
if (!weatherLatEnv || String(weatherLatEnv.value) !== "29.56") {
  fail("flow env is missing city-level WEATHER_LAT 29.56");
}
if (!weatherLonEnv || String(weatherLonEnv.value) !== "-98.23") {
  fail("flow env is missing city-level WEATHER_LON -98.23");
}
if (/29\.5729|-98\.2417/.test(JSON.stringify(flow))) {
  fail("weather flow contains a precise home coordinate");
}
if (JSON.stringify(flow).indexOf("2943.1") !== -1 || JSON.stringify(flow).indexOf("2942") !== -1) {
  fail("placeholder station altitude is still in the weather flow");
}

const pressureGauge = flow.find((node) => node.id === "cbb4ba7e0f920e45");
if (!pressureGauge || pressureGauge.value !== "payload.adj_pressure") {
  fail("pressure gauge is not bound to payload.adj_pressure");
}
const tempGauge = flow.find((node) => node.id === "4156c212eb25e8c4");
if (!tempGauge || tempGauge.value !== "payload.temperature") {
  fail("temperature gauge is not bound to payload.temperature");
}
const outsideHumGauge = flow.find((node) => node.id === "f60a3c92e4d51781");
if (!outsideHumGauge || outsideHumGauge.title !== "Outside Humidity" || outsideHumGauge.value !== "payload") {
  fail("outside humidity gauge is missing or not bound to payload");
}
const indoorHumGauge = flow.find((node) => node.id === "a71b4d03f5e62892");
if (!indoorHumGauge || indoorHumGauge.title !== "Indoor Humidity" || indoorHumGauge.value !== "payload") {
  fail("indoor humidity gauge is missing or not bound to payload");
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
  fail("WeatherData config is not pointed at Postgres weatherdata");
}
if (weatherData.credentials && Object.keys(weatherData.credentials).length > 0) {
  fail("WeatherData credentials must stay empty in Git");
}

const insert = flow.find((node) => node.id === "d573406aaa5189d4");
if (!insert || insert.type !== "digitaloak-postgresql-query" || insert.server !== "b6d92e0a600e272b") {
  fail("WeatherDataInsert is not wired to the WeatherData config node");
}

const outsideGroup = flow.find((node) => node.type === "ui-group" && node.name === "Outside Weather");
if (!outsideGroup || outsideGroup.page !== "628ef8144d99a970" || outsideGroup.width !== 12 || outsideGroup.order !== 1) {
  fail("Outside Weather group is missing or is not first on the Weather Data page");
}
const gaugesGroup = flow.find((node) => node.type === "ui-group" && node.name === "Gauges");
if (!gaugesGroup || gaugesGroup.page !== "628ef8144d99a970" || gaugesGroup.width !== 12 || gaugesGroup.order !== 2) {
  fail("Gauges group is missing or is not below Outside Weather");
}
const outdoorGroup = flow.find((node) => node.id === "6dd2fb88d99ba040");
if (!outdoorGroup || outdoorGroup.name !== "Weather Data" || outdoorGroup.order !== 3) {
  fail("Weather Data group is missing or is not below the gauges");
}
if (flow.some((node) => node.type === "ui-group" && node.order < outsideGroup.order)) {
  fail("another dashboard group is ordered above Outside Weather");
}
if (!(outsideGroup.order < gaugesGroup.order && gaugesGroup.order < outdoorGroup.order)) {
  fail("dashboard groups are not ordered Outside Weather, then Gauges, then Weather Data");
}

const gauges = flow.filter((node) => node.type === "ui-gauge");
if (gauges.length !== 7) {
  fail("expected outside temp, outside humidity, indoor humidity, pressure, and three indoor temperature gauges");
}
for (const gauge of gauges) {
  if (gauge.group !== gaugesGroup.id) {
    fail("gauge " + (gauge.title || gauge.id) + " is not in the Gauges group");
  }
  if (gauge.height > 4) {
    fail("gauge " + (gauge.title || gauge.id) + " is not compact enough to share the first screen");
  }
}
const charts = flow.filter((node) => node.type === "ui-chart");
if (charts.some((chart) => chart.group === gaugesGroup.id)) {
  fail("a chart is still inside the Gauges group");
}
const weatherCharts = charts.filter((chart) => chart.group === outdoorGroup.id);
if (weatherCharts.length !== 3) {
  fail("Weather Data group must keep the combined temperature, combined humidity, and pressure charts");
}
const firstChartOrder = Math.min.apply(
  null,
  weatherCharts.map((chart) => chart.order)
);
const leftoverGauges = flow.filter((node) => node.type === "ui-gauge" && node.group === outdoorGroup.id);
if (leftoverGauges.length) {
  fail("a gauge is still below the charts in the Weather Data group");
}

function widgetByTitle(title, type) {
  const node = flow.find((item) => item.type === type && (item.title === title || item.label === title || item.name === title));
  if (!node) {
    fail("missing widget " + type + " " + title);
  }
  return node;
}
widgetByTitle("Outside Temp", "ui-gauge");
widgetByTitle("Outside Humidity", "ui-gauge");
widgetByTitle("Indoor Humidity", "ui-gauge");
widgetByTitle("Pressure", "ui-gauge");
widgetByTitle("Hallway (Thermostat)", "ui-gauge");
widgetByTitle("Main Floor", "ui-gauge");
widgetByTitle("Bedroom", "ui-gauge");
widgetByTitle("Indoor Humidity", "ui-text");
widgetByTitle("Indoor Updated Last", "ui-text");
widgetByTitle("Outside Temperature", "ui-text");
widgetByTitle("Outside Pressure", "ui-text");
widgetByTitle("Sunrise", "ui-template");
widgetByTitle("Sunset", "ui-template");
widgetByTitle("Today and Tomorrow Forecast", "ui-template");
widgetByTitle("Air Quality & Allergy", "ui-template");
const gaugeOrder = flow
  .filter((node) => node.type === "ui-gauge")
  .sort((a, b) => a.order - b.order)
  .map((node) => node.title)
  .join(",");
if (gaugeOrder !== "Outside Temp,Outside Humidity,Indoor Humidity,Pressure,Hallway (Thermostat),Main Floor,Bedroom") {
  fail("Gauges group order is not Outside Temp, humidity gauges, Pressure, then indoor temperatures: " + gaugeOrder);
}
for (const [title, type] of [
  ["Outside Temperature", "ui-text"],
  ["Outside Pressure", "ui-text"],
  ["Sunrise", "ui-template"],
  ["Sunset", "ui-template"],
  ["Today and Tomorrow Forecast", "ui-template"],
  ["Air Quality & Allergy", "ui-template"],
]) {
  const widget = widgetByTitle(title, type);
  if (widget.group !== outsideGroup.id) {
    fail(title + " is not in the Outside Weather group");
  }
}
if (flow.some((node) => node.label === "Today's Forecast" || node.label === "Tomorrow's Forecast")) {
  fail("separate Today's Forecast and Tomorrow's Forecast text widgets are still present");
}
const aqWidget = widgetByTitle("Air Quality & Allergy", "ui-template");
const outsideTempWidget = widgetByTitle("Outside Temperature", "ui-text");
if (aqWidget.order !== 1 || !(aqWidget.order < outsideTempWidget.order)) {
  fail("Air Quality & Allergy is not the first widget on the left of the top Outside Weather pane");
}
if (!/Air Quality/.test(aqWidget.format || "") || !/Allergy/.test(aqWidget.format || "")) {
  fail("Air Quality & Allergy template does not render air quality and allergy");
}
const forecastWidget = widgetByTitle("Today and Tomorrow Forecast", "ui-template");
if (
  forecastWidget.width !== 12 ||
  !/Today's Forecast/.test(forecastWidget.format || "") ||
  !/Tomorrow's Forecast/.test(forecastWidget.format || "") ||
  !/forecast-icon/.test(forecastWidget.format || "") ||
  !/white-space:\s*normal/.test(forecastWidget.format || "") ||
  !/gap:\s*4px/.test(forecastWidget.format || "")
) {
  fail("combined forecast template is missing both days, weather icons, wrapping, or tight spacing");
}
for (const [title, marker] of [["Sunrise", "sun-event-icon"], ["Sunset", "sun-event-icon"]]) {
  const widget = widgetByTitle(title, "ui-template");
  const format = widget.format || "";
  if (!format.includes(marker) || format.indexOf(marker) > format.indexOf("sun-event-time") || !format.includes("<svg")) {
    fail(title + " template does not place an icon above its time");
  }
}
const outsideOrders = flow
  .filter((node) => node.group === outsideGroup.id)
  .map((node) => node.order);
if (new Set(outsideOrders).size !== outsideOrders.length) {
  fail("Outside Weather widgets share an order value");
}
if (flow.some((node) => node.type === "ui-chart" && (node.label === "Indoor Temperatures" || node.label === "Indoor Humidity"))) {
  fail("separate indoor temperature or humidity charts are still present");
}

const tempChart = widgetByTitle("Temperature", "ui-chart");
const humChart = widgetByTitle("Humidity", "ui-chart");
const pressureChart = widgetByTitle("Pressure", "ui-chart");
if (tempChart.order >= firstChartOrder + 3 || humChart.order <= tempChart.order || pressureChart.order <= humChart.order) {
  fail("combined temperature and humidity charts are not above the remaining charts");
}
for (const chart of [tempChart, humChart]) {
  if (chart.group !== outdoorGroup.id || chart.chartType !== "line" || chart.showLegend !== true) {
    fail(chart.label + " chart must be a labeled line chart on the Weather Data group");
  }
  if (chart.action !== "append") {
    fail(chart.label + " chart must append live points so one series cannot wipe the others");
  }
  if (chart.categoryType !== "property" || chart.yAxisPropertyType !== "property" || chart.xAxisProperty !== "timestamp") {
    fail(chart.label + " chart is not reading multi-series history points from each payload object");
  }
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
function runFunction(func, msg, globalStore, envStore) {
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
  const env = {
    get: function (key) {
      return envStore ? envStore[key] : undefined;
    },
  };
  const runner = new Function("msg", "global", "node", "RED", "env", func);
  return runner(msg, global, node, { util: { cloneMessage: cloneMessage } }, env);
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

const outdoorTempFn = flow.find((node) => node.name === "Chart Temperature");
const outdoorHumFn = flow.find((node) => node.name === "Chart Humidity" && wiresTo(node, humChart.id));
const tempsFn = flow.find((node) => node.name === "Chart Indoor Temperatures");
const humFn = flow.find((node) => node.name === "Chart Indoor Humidity");
if (!outdoorTempFn || !outdoorHumFn || !tempsFn || !humFn) {
  fail("live outdoor or indoor chart functions are missing");
}
if (!wiresTo(outdoorTempFn, tempChart.id) || !wiresTo(tempsFn, tempChart.id)) {
  fail("outdoor and indoor temperatures are not wired to the combined Temperature chart");
}
if (!wiresTo(outdoorHumFn, humChart.id) || !wiresTo(humFn, humChart.id)) {
  fail("outdoor and indoor humidity are not wired to the combined Humidity chart");
}

function assertLivePoint(msg, topic, value, label) {
  if (!msg || msg.action !== "append") {
    fail(label + " live chart point is not an append");
  }
  if (!msg.payload || msg.payload.topic !== topic || msg.payload.payload !== value || typeof msg.payload.timestamp !== "number") {
    fail(label + " live chart point is not a labeled series object");
  }
}

globals.temperature = 71.2;
globals.humidity = 22.5;
assertLivePoint(runFunction(outdoorTempFn.func, {}, globals), "Outdoor", 71.2, "outdoor temperature");
assertLivePoint(runFunction(outdoorHumFn.func, {}, globals), "Outdoor", 22.5, "outdoor humidity");

const tempPoints = runFunction(tempsFn.func, {}, globals);
if (!Array.isArray(tempPoints) || !Array.isArray(tempPoints[0]) || tempPoints[0].length !== 3) {
  fail("indoor temperature chart function did not emit Hallway, Main Floor, and Bedroom");
}
const topics = tempPoints[0].map((point) => point.payload && point.payload.topic).sort().join(",");
if (topics !== "Bedroom,Hallway,Main Floor") {
  fail("indoor temperature chart topics drifted: " + topics);
}
for (const point of tempPoints[0]) {
  if (point.action !== "append") {
    fail("indoor temperature live point is not an append");
  }
}
const humPoint = runFunction(humFn.func, {}, globals);
assertLivePoint(humPoint, "Indoor", 39, "indoor humidity");

const historyInject = flow.find((node) => node.id === "48185b58d54f8dcb");
const historyQuery = flow.find((node) => node.id === "c026f975443ca95e");
const historyFn = flow.find((node) => node.name === "Load Chart History");
if (!historyInject || historyInject.once !== true) {
  fail("4-day history inject is missing or does not run on start");
}
const historySql = (((historyInject.props || []).find((prop) => prop.p === "query") || {}).v) || "";
if (
  historySql.indexOf("public.weatherdata") === -1 ||
  historySql.indexOf("4 days") === -1 ||
  historySql.indexOf("indoor_temp_hallway") === -1 ||
  historySql.indexOf("indoor_humidity") === -1 ||
  historySql.indexOf("temperature") === -1 ||
  historySql.indexOf("humidity") === -1 ||
  historySql.indexOf("pressure") === -1
) {
  fail("history query does not load 4 days of indoor and outdoor weatherdata");
}
if (!historyQuery || historyQuery.server !== "b6d92e0a600e272b" || !wiresTo(historyInject, historyQuery.id)) {
  fail("history query is not wired through the WeatherData connection");
}
if (!historyFn || historyFn.outputs !== 3 || !wiresTo(historyQuery, historyFn.id)) {
  fail("history query is not wired to the combined chart history loader");
}
if (!wiresTo(historyFn, tempChart.id) || !wiresTo(historyFn, humChart.id)) {
  fail("history loader is not wired to both combined charts");
}
if (String(historyFn.func).indexOf('action: "replace"') === -1) {
  fail("history loader does not replace each combined chart with the full series set");
}

const historyOut = runFunction(
  historyFn.func,
  {
    payload: {
      rows: [
        {
          timestamp: 1700000000000,
          temperature: 70.1,
          humidity: 21,
          indoor_humidity: null,
          indoor_temp_hallway: null,
          indoor_temp_main_floor: null,
          indoor_temp_bedroom: null,
        },
        {
          timestamp: 1700000060000,
          temperature: null,
          humidity: null,
          indoor_humidity: 39,
          indoor_temp_hallway: 69.4,
          indoor_temp_main_floor: 69.1,
          indoor_temp_bedroom: 67.5,
        },
      ],
    },
  },
  {}
);
if (!Array.isArray(historyOut) || historyOut.length !== 3) {
  fail("history loader did not emit temperature and humidity replacements");
}
if (historyOut[0].action !== "replace" || historyOut[1].action !== "replace") {
  fail("history loader must replace chart data rather than append a partial series");
}
const historyTempTopics = historyOut[0].payload.map((point) => point.topic).sort().join(",");
if (historyTempTopics !== "Bedroom,Hallway,Main Floor,Outdoor") {
  fail("temperature history is missing a combined series: " + historyTempTopics);
}
const historyHumTopics = historyOut[1].payload.map((point) => point.topic).sort().join(",");
if (historyHumTopics !== "Indoor,Outdoor") {
  fail("humidity history is missing a combined series: " + historyHumTopics);
}
if (
  !historyOut[2] ||
  historyOut[2].action !== "replace" ||
  !Array.isArray(historyOut[2].payload) ||
  !historyFn.wires[2] ||
  historyFn.wires[2].indexOf("32b70472627c1f89") === -1
) {
  fail("history loader does not replace the Pressure chart with stored pressure readings");
}
const pressureChartNode = flow.find((node) => node.id === "32b70472627c1f89");
if (
  !pressureChartNode ||
  pressureChartNode.categoryType !== "property" ||
  pressureChartNode.xAxisProperty !== "timestamp" ||
  pressureChartNode.xAxisPropertyType !== "property" ||
  pressureChartNode.yAxisPropertyType !== "property"
) {
  fail("Pressure chart does not read series, time, and value from each history point");
}
if (historyOut[0].payload.some((point) => point.timestamp !== 1700000000000 && point.timestamp !== 1700000060000)) {
  fail("temperature history points lost their timestamps");
}

const altitudeInject = flow.find((node) => node.id === "a27ba91b01ed0d7c");
const addAltitude = flow.find((node) => node.id === "7489bb08f7eb8483");
const showAltitude = flow.find((node) => node.id === "7ebea0f35d88142f");
const outdoorInsert = flow.find((node) => node.id === "4a3ad02db8bb7754");
const setGlobals = flow.find((node) => node.id === "3b65a4ae70602491");
if (!altitudeInject || altitudeInject.once !== true || !wiresTo(altitudeInject, addAltitude.id)) {
  fail("station altitude is not restored on flow start");
}
if (!addAltitude || !wiresTo(addAltitude, showAltitude.id) || !wiresTo(showAltitude, altitude.id)) {
  fail("station altitude is not wired to the dashboard Altitude widget");
}
if (
  String(addAltitude.func).indexOf('env.get("STATION_ALTITUDE_FT")') === -1 ||
  String(addAltitude.func).indexOf("789.3") === -1 ||
  String(outdoorInsert.func).indexOf("stationAltitudeFt()") === -1 ||
  String(setGlobals.func).indexOf("stationAltitudeFt()") === -1
) {
  fail("station altitude is not read from the flow env with a 789.3 ft default");
}

const altitudeGlobals = {};
const started = runFunction(addAltitude.func, { payload: Date.now() }, altitudeGlobals, { STATION_ALTITUDE_FT: 789.3 });
if (!started || started.payload !== 789.3 || altitudeGlobals.alt !== 789.3) {
  fail("startup altitude function did not store 789.3 ft");
}
const displayed = runFunction(showAltitude.func, {}, altitudeGlobals, { STATION_ALTITUDE_FT: 789.3 });
if (!displayed || displayed.payload !== 789.3) {
  fail("altitude display function did not emit 789.3 ft");
}
const defaulted = runFunction(addAltitude.func, {}, {}, {});
if (!defaulted || defaulted.payload !== 789.3) {
  fail("missing flow env did not fall back to the 789.3 ft default");
}

const insertGlobals = {
  pressure: 29.9,
  temperature: 71.2,
  humidity: 22.5,
  lat: 34.76543,
  lng: -113.876543,
  Toggle_units: false,
};
const outdoorRow = runFunction(outdoorInsert.func, { payload: {} }, insertGlobals, { STATION_ALTITUDE_FT: 789.3 });
if (!outdoorRow || String(outdoorRow.query).indexOf("values (789.3,") === -1) {
  fail("outdoor weatherdata insert did not use the static 789.3 ft altitude");
}
if (insertGlobals.alt !== 789.3) {
  fail("outdoor insert did not cache the static station altitude");
}
if (String(store.func).indexOf("altitude") !== -1) {
  fail("indoor weatherdata insert should stay independent of station altitude");
}

if (kustomization.indexOf("flows/weather-flow.json") === -1) {
  fail("base kustomization does not include flows/weather-flow.json");
}
if (kustomization.indexOf("node-red-gitops") === -1) {
  fail("base kustomization does not define node-red-gitops");
}
const stagingKustomization = fs.readFileSync(path.join(repoRoot, "apps/vm-staging/node-red/kustomization.yaml"), "utf8");
if (stagingKustomization.indexOf("weather-flow.json") !== -1 || stagingKustomization.indexOf("configMapGenerator") !== -1) {
  fail("staging overlay should consume the shared base weather flow");
}
if (fs.existsSync(path.join(repoRoot, "apps/vm-staging/node-red/flows/weather-flow.json"))) {
  fail("staging weather-flow overlay copy is still present");
}
if (stagingKustomization.indexOf("weather-ingress.yaml") === -1 || stagingKustomization.indexOf("weather-middleware.yaml") === -1) {
  fail("staging overlay does not include the weather hostname Ingress and redirect middleware");
}
const stagingEditorIngress = fs.readFileSync(path.join(repoRoot, "apps/vm-staging/node-red/ingress.yaml"), "utf8");
if (stagingEditorIngress.indexOf("node-red-staging.jameshomelab.org") === -1) {
  fail("staging editor Ingress lost node-red-staging.jameshomelab.org");
}
const weatherIngress = fs.readFileSync(path.join(repoRoot, "apps/vm-staging/node-red/weather-ingress.yaml"), "utf8");
const weatherMiddleware = fs.readFileSync(path.join(repoRoot, "apps/vm-staging/node-red/weather-middleware.yaml"), "utf8");
if (weatherIngress.indexOf("weather-staging.jameshomelab.org") === -1) {
  fail("weather Ingress does not use weather-staging.jameshomelab.org");
}
if (weatherIngress.indexOf("dashboard.jameshomelab.org/name: \"Weather\"") === -1) {
  fail("weather Ingress does not publish the Weather dashboard card");
}
if (weatherIngress.indexOf("path: /ui") === -1 || weatherIngress.indexOf("path: /dashboard/manifest.webmanifest") === -1 || weatherIngress.indexOf("path: /node-red-http-login") === -1) {
  fail("weather Ingress does not proxy Dashboard 2.0 assets, the PWA manifest, and the HTTP login path");
}
if (weatherIngress.indexOf("pathType: Exact") === -1 || weatherIngress.indexOf("node-red-weather-root-redirect@kubernetescrd") === -1) {
  fail("weather root redirect is not isolated on an Exact / Ingress with the Traefik middleware annotation");
}
if (weatherMiddleware.indexOf("kind: Middleware") === -1 || weatherMiddleware.indexOf("redirectRegex:") === -1) {
  fail("weather middleware is not a Traefik redirectRegex");
}
if (weatherMiddleware.indexOf("regex: ^https?://weather-staging\\.jameshomelab\\.org/?(\\?.*)?$") === -1) {
  fail("weather middleware regex is not limited to the weather host root");
}
if (weatherMiddleware.indexOf("replacement: https://weather-staging.jameshomelab.org/ui/weather${1}") === -1) {
  fail("weather middleware does not redirect the root path to /ui/weather");
}
const weatherRoot = /^https?:\/\/weather-staging\.jameshomelab\.org\/?(\?.*)?$/;
[
  "https://weather-staging.jameshomelab.org/",
  "http://weather-staging.jameshomelab.org/",
  "https://weather-staging.jameshomelab.org/?x=1",
].forEach(function (url) {
  if (!weatherRoot.test(url)) {
    fail("weather root redirect regex missed " + url);
  }
});
[
  "https://weather-staging.jameshomelab.org/ui/weather",
  "https://weather-staging.jameshomelab.org/ui/socket.io/?EIO=4&transport=polling",
  "https://weather-staging.jameshomelab.org/dashboard/manifest.webmanifest",
  "https://weather-staging.jameshomelab.org/node-red-http-login",
].forEach(function (url) {
  if (weatherRoot.test(url)) {
    fail("weather root redirect regex matched a proxied path: " + url);
  }
});
ok("staging weather hostname redirects only / and keeps the editor host");
const skynetKustomization = fs.readFileSync(path.join(repoRoot, "apps/skynet/node-red/kustomization.yaml"), "utf8");
if (skynetKustomization.indexOf("weather-flow.json") !== -1 || skynetKustomization.indexOf("configMapGenerator") !== -1) {
  fail("skynet overlay should keep consuming the shared base weather flow");
}
if (skynetKustomization.indexOf("weather-ingress.yaml") === -1 || skynetKustomization.indexOf("weather-middleware.yaml") === -1) {
  fail("skynet overlay does not include the weather hostname Ingress and redirect middleware");
}
if (skynetKustomization.indexOf("weather-staging.jameshomelab.org") !== -1) {
  fail("skynet overlay should not publish the staging weather hostname");
}
const skynetEditorIngress = fs.readFileSync(path.join(repoRoot, "apps/skynet/node-red/ingress.yaml"), "utf8");
if (skynetEditorIngress.indexOf("nodered.jameshomelab.org") === -1) {
  fail("skynet editor Ingress lost nodered.jameshomelab.org");
}
if (skynetEditorIngress.indexOf("tls:") === -1) {
  fail("skynet editor Ingress lost production TLS");
}
const skynetWeatherIngress = fs.readFileSync(path.join(repoRoot, "apps/skynet/node-red/weather-ingress.yaml"), "utf8");
const skynetWeatherMiddleware = fs.readFileSync(path.join(repoRoot, "apps/skynet/node-red/weather-middleware.yaml"), "utf8");
if (skynetWeatherIngress.indexOf("weather.jameshomelab.org") === -1) {
  fail("skynet weather Ingress does not use weather.jameshomelab.org");
}
if (skynetWeatherIngress.indexOf("weather-staging.jameshomelab.org") !== -1) {
  fail("skynet weather Ingress still uses the staging weather hostname");
}
if (skynetWeatherIngress.indexOf("dashboard.jameshomelab.org/name: \"Weather\"") === -1) {
  fail("skynet weather Ingress does not publish the Weather dashboard card");
}
if (skynetWeatherIngress.indexOf("path: /ui") === -1 || skynetWeatherIngress.indexOf("path: /dashboard/manifest.webmanifest") === -1 || skynetWeatherIngress.indexOf("path: /node-red-http-login") === -1) {
  fail("skynet weather Ingress does not proxy Dashboard 2.0 assets, the PWA manifest, and the HTTP login path");
}
if (skynetWeatherIngress.indexOf("pathType: Exact") === -1 || skynetWeatherIngress.indexOf("node-red-weather-root-redirect@kubernetescrd") === -1) {
  fail("skynet weather root redirect is not isolated on an Exact / Ingress with the Traefik middleware annotation");
}
if ((skynetWeatherIngress.match(/^  tls:$/gm) || []).length !== 2) {
  fail("skynet weather Ingresses are missing production TLS for weather.jameshomelab.org");
}
if (skynetWeatherMiddleware.indexOf("kind: Middleware") === -1 || skynetWeatherMiddleware.indexOf("redirectRegex:") === -1) {
  fail("skynet weather middleware is not a Traefik redirectRegex");
}
if (skynetWeatherMiddleware.indexOf("regex: ^https?://weather\\.jameshomelab\\.org/?(\\?.*)?$") === -1) {
  fail("skynet weather middleware regex is not limited to the weather host root");
}
if (skynetWeatherMiddleware.indexOf("replacement: https://weather.jameshomelab.org/ui/weather${1}") === -1) {
  fail("skynet weather middleware does not redirect the root path to /ui/weather");
}
const skynetWeatherRoot = /^https?:\/\/weather\.jameshomelab\.org\/?(\?.*)?$/;
[
  "https://weather.jameshomelab.org/",
  "http://weather.jameshomelab.org/",
  "https://weather.jameshomelab.org/?x=1",
].forEach(function (url) {
  if (!skynetWeatherRoot.test(url)) {
    fail("skynet weather root redirect regex missed " + url);
  }
});
[
  "https://weather.jameshomelab.org/ui/weather",
  "https://weather.jameshomelab.org/ui/socket.io/?EIO=4&transport=polling",
  "https://weather.jameshomelab.org/dashboard/manifest.webmanifest",
  "https://weather.jameshomelab.org/node-red-http-login",
].forEach(function (url) {
  if (skynetWeatherRoot.test(url)) {
    fail("skynet weather root redirect regex matched a proxied path: " + url);
  }
});
ok("skynet weather hostname redirects only / and keeps the editor host");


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

const poll = flow.find((node) => node.name === "Poll Open-Meteo");
const buildUrl = flow.find((node) => node.name === "Build Open-Meteo URL");
const openMeteo = flow.find((node) => node.name === "Open-Meteo Forecast");
const parseWeather = flow.find((node) => node.name === "Parse Open-Meteo");
const publishWeather = flow.find((node) => node.name === "Publish Outside Weather");
const weatherMqtt = flow.find((node) => node.name === "Outside Weather MQTT");
const updateOutside = flow.find((node) => node.name === "Update Outside Weather");
if (!poll || poll.type !== "inject" || poll.once !== true || String(poll.repeat) !== "900") {
  fail("Open-Meteo poll does not run on start and every 15 minutes");
}
if (!buildUrl || buildUrl.type !== "function" || !wiresTo(poll, buildUrl.id)) {
  fail("Open-Meteo poll is not wired to the URL builder");
}
if (!openMeteo || openMeteo.type !== "http request" || !wiresTo(buildUrl, openMeteo.id)) {
  fail("Open-Meteo URL builder is not wired to an HTTP request");
}
if (!parseWeather || parseWeather.type !== "function" || !wiresTo(openMeteo, parseWeather.id)) {
  fail("Open-Meteo HTTP request is not wired to the parser");
}
if (
  !publishWeather ||
  publishWeather.type !== "mqtt out" ||
  publishWeather.topic !== "weather/outside" ||
  String(publishWeather.retain) !== "true" ||
  publishWeather.broker !== "ed4a450b9ac5ab42" ||
  !wiresTo(parseWeather, publishWeather.id)
) {
  fail("parsed outside weather is not published to retained MQTT weather/outside");
}
if (
  !weatherMqtt ||
  weatherMqtt.type !== "mqtt in" ||
  weatherMqtt.topic !== "weather/outside" ||
  weatherMqtt.broker !== "ed4a450b9ac5ab42"
) {
  fail("dashboard is not subscribed to MQTT weather/outside");
}
if (!updateOutside || updateOutside.outputs !== 5 || !wiresTo(weatherMqtt, updateOutside.id)) {
  fail("Outside Weather MQTT is not wired to the dashboard updater");
}
const storeOutside = flow.find((node) => node.name === "Store Outside Weather");
const applyOutside = flow.find((node) => node.name === "Apply Outside Weather");
if (!storeOutside || storeOutside.type !== "function" || !wiresTo(parseWeather, storeOutside.id) || !wiresTo(storeOutside, "d573406aaa5189d4")) {
  fail("parsed outside weather is not persisted through WeatherDataInsert");
}
if (
  String(storeOutside.func).indexOf("insert into public.weatherdata") === -1 ||
  String(storeOutside.func).indexOf("$1") === -1 ||
  String(storeOutside.func).indexOf("altitude") === -1
) {
  fail("outside weather store is not a parameterized public.weatherdata insert with altitude");
}
if (!applyOutside || applyOutside.outputs !== 8 || !wiresTo(parseWeather, applyOutside.id) || !wiresTo(weatherMqtt, applyOutside.id)) {
  fail("outside weather lookup is not wired to the gauge and chart updater");
}
for (const [title, type] of [
  ["Outside Temperature", "ui-text"],
  ["Outside Pressure", "ui-text"],
  ["Sunrise", "ui-template"],
  ["Sunset", "ui-template"],
  ["Today and Tomorrow Forecast", "ui-template"],
]) {
  if (!wiresTo(updateOutside, widgetByTitle(title, type).id)) {
    fail("Outside Weather updater is not wired to " + title);
  }
}

const weatherEnv = { WEATHER_LAT: 29.56, WEATHER_LON: -98.23 };
const built = runFunction(buildUrl.func, { payload: Date.now() }, {}, weatherEnv);
if (
  !built ||
  String(built.url).indexOf("https://api.open-meteo.com/v1/forecast") === -1 ||
  String(built.url).indexOf("latitude=29.56") === -1 ||
  String(built.url).indexOf("longitude=-98.23") === -1 ||
  String(built.url).indexOf("temperature_unit=fahrenheit") === -1 ||
  (String(built.url).indexOf("timezone=America/Chicago") === -1 &&
    String(built.url).indexOf("timezone=America%2FChicago") === -1) ||
  String(built.url).indexOf("temperature_2m") === -1 ||
  String(built.url).indexOf("relative_humidity_2m") === -1 ||
  String(built.url).indexOf("pressure_msl") === -1 ||
  String(built.url).indexOf("sunrise") === -1 ||
  String(built.url).indexOf("sunset") === -1 ||
  String(built.url).indexOf("weather_code") === -1 ||
  String(built.url).indexOf("forecast_days=2") === -1
) {
  fail("Open-Meteo URL is missing city coordinates, units, or requested fields");
}
if (/apikey|api_key|key=/i.test(built.url)) {
  fail("Open-Meteo URL includes an API key");
}

const parsed = runFunction(
  parseWeather.func,
  {
    payload: {
      current: {
        temperature_2m: 63.9,
        relative_humidity_2m: 44,
        pressure_msl: 1025.1,
        surface_pressure: 999.4,
        weather_code: 2,
      },
      daily: {
        time: ["2026-12-27", "2026-12-28"],
        weather_code: [2, 61],
        temperature_2m_max: [71.2, 66.4],
        temperature_2m_min: [39.7, 45.1],
        precipitation_probability_max: [20, 70],
        sunrise: ["2026-12-27T07:26", "2026-12-28T07:27"],
        sunset: ["2026-12-27T17:42", "2026-12-28T17:42"],
      },
    },
  },
  {},
  weatherEnv
);
if (!parsed || parsed.topic !== "weather/outside" || parsed.retain !== true) {
  fail("Open-Meteo parser did not emit a retained weather/outside MQTT payload");
}
const weatherPayload = typeof parsed.payload === "string" ? JSON.parse(parsed.payload) : parsed.payload;
if (weatherPayload.temperature_f !== 63.9) {
  fail("Open-Meteo parser did not keep current temperature in °F");
}
if (weatherPayload.humidity !== 44) {
  fail("Open-Meteo parser did not keep relative_humidity_2m");
}
if (weatherPayload.surface_pressure_hpa !== 999.4) {
  fail("Open-Meteo parser did not keep station surface pressure in hPa");
}
if (weatherPayload.pressure_hpa !== 1025.1 || weatherPayload.pressure_inhg !== 30.27) {
  fail("Open-Meteo parser did not convert 1025.1 hPa to 30.27 inHg");
}
if (weatherPayload.sunrise !== "7:26 AM" || weatherPayload.sunset !== "5:42 PM") {
  fail("Open-Meteo parser did not format sunrise/sunset in local 12-hour time");
}
if (weatherPayload.condition !== "Partly cloudy") {
  fail("Open-Meteo parser did not map WMO weather code 2 to Partly cloudy");
}
if (weatherPayload.high_f !== 71.2 || weatherPayload.low_f !== 39.7 || weatherPayload.precip_probability !== 20) {
  fail("Open-Meteo parser did not keep today's high, low, and precip chance");
}
if (String(weatherPayload.forecast).indexOf("Partly cloudy") === -1 || String(weatherPayload.forecast).indexOf("20%") === -1) {
  fail("Open-Meteo parser did not build a human-readable forecast");
}
if (
  weatherPayload.tomorrow_condition !== "Slight rain" ||
  weatherPayload.tomorrow_high_f !== 66.4 ||
  weatherPayload.tomorrow_low_f !== 45.1 ||
  weatherPayload.tomorrow_precip_probability !== 70 ||
  weatherPayload.tomorrow_date !== "2026-12-28"
) {
  fail("Open-Meteo parser did not keep tomorrow's condition, high, low, and precip chance from daily index 1");
}
if (weatherPayload.tomorrow_forecast !== "Slight rain · High 66.4°F / Low 45.1°F · Precip 70%") {
  fail("Open-Meteo parser did not build tomorrow's forecast in the same style as today's: " + weatherPayload.tomorrow_forecast);
}

const surfaceOnly = runFunction(
  parseWeather.func,
  {
    payload: {
      current: { temperature_2m: 50, surface_pressure: 1000, weather_code: 0 },
      daily: {
        weather_code: [0],
        temperature_2m_max: [55],
        temperature_2m_min: [40],
        precipitation_probability_max: [0],
        sunrise: ["2026-06-21T06:05"],
        sunset: ["2026-06-21T20:30"],
      },
    },
  },
  {},
  weatherEnv
);
const surfacePayload = typeof surfaceOnly.payload === "string" ? JSON.parse(surfaceOnly.payload) : surfaceOnly.payload;
if (surfacePayload.pressure_inhg !== 29.53 || surfacePayload.condition !== "Clear sky") {
  fail("Open-Meteo parser did not fall back to surface_pressure or map WMO code 0");
}
if (surfacePayload.sunrise !== "6:05 AM" || surfacePayload.sunset !== "8:30 PM") {
  fail("Open-Meteo parser did not format morning and evening times");
}

const outsideDisplayed = runFunction(updateOutside.func, { payload: parsed.payload }, {}, weatherEnv);
if (!Array.isArray(outsideDisplayed) || outsideDisplayed.length !== 5) {
  fail("Outside Weather updater did not emit the five dashboard fields");
}
if (String(outsideDisplayed[0].payload).indexOf("63.9") === -1 || String(outsideDisplayed[1].payload).indexOf("30.27") === -1) {
  fail("Outside Weather dashboard text is missing temperature or pressure");
}
if (outsideDisplayed[2].payload !== "7:26 AM" || outsideDisplayed[3].payload !== "5:42 PM") {
  fail("Outside Weather dashboard text is missing sunrise or sunset");
}
const forecastShown = outsideDisplayed[4] && outsideDisplayed[4].payload;
if (!forecastShown || typeof forecastShown !== "object" || String(forecastShown.today).indexOf("Partly cloudy") === -1) {
  fail("Outside Weather dashboard text is missing today's forecast");
}
if (forecastShown.tomorrow !== "Slight rain · High 66.4°F / Low 45.1°F · Precip 70%") {
  fail("Outside Weather dashboard text is missing tomorrow's forecast");
}
if (forecastShown.today_code === null || forecastShown.today_code === undefined || forecastShown.tomorrow_code !== 61) {
  fail("Outside Weather updater did not pass WMO weather codes for the forecast icons: " + JSON.stringify(forecastShown));
}
const legacyDisplayed = runFunction(
  updateOutside.func,
  { payload: JSON.stringify({ forecast: "Clear sky", high_f: 60, low_f: 40 }) },
  {},
  weatherEnv
);
if (!Array.isArray(legacyDisplayed) || !legacyDisplayed[4] || legacyDisplayed[4].payload.tomorrow !== "—") {
  fail("Outside Weather updater should show a dash for tomorrow until a payload with tomorrow arrives");
}

const storedOutside = runFunction(
  storeOutside.func,
  { payload: parsed.payload },
  {},
  { STATION_ALTITUDE_FT: 789.3, WEATHER_LAT: 29.56, WEATHER_LON: -98.23 }
);
if (
  !storedOutside ||
  !storedOutside.query ||
  storedOutside.query.text.indexOf("insert into public.weatherdata") === -1 ||
  storedOutside.query.values[0] !== 789.3 ||
  storedOutside.query.values[1] !== 999.4 ||
  storedOutside.query.values[2] !== 63.9 ||
  storedOutside.query.values[3] !== 44
) {
  fail("outside weather insert did not persist altitude, station hPa, °F, and humidity");
}

const applyGlobals = {};
const applied = runFunction(
  applyOutside.func,
  { payload: parsed.payload },
  applyGlobals,
  { STATION_ALTITUDE_FT: 789.3 }
);
if (!Array.isArray(applied) || applied.length !== 8) {
  fail("outside weather apply did not emit gauges, charts, and text widgets");
}
if (!applied[0] || applied[0].payload.temperature !== 63.9) {
  fail("outside weather apply did not populate the Outside Temp gauge in °F");
}
if (!applied[1] || applied[1].payload !== 44) {
  fail("outside weather apply did not populate the Outside Humidity gauge");
}
if (!applied[2] || typeof applied[2].payload.adj_pressure !== "number" || applied[2].payload.adj_pressure < 20 || applied[2].payload.adj_pressure > 40) {
  fail("outside weather apply did not populate the Pressure gauge in inHg");
}
if (applyGlobals.temperature !== 63.9 || applyGlobals.humidity !== 44 || typeof applyGlobals.pressure !== "number") {
  fail("outside weather apply did not cache outdoor readings in global context");
}
assertLivePoint(runFunction(outdoorTempFn.func, {}, applyGlobals), "Outdoor", 63.9, "Open-Meteo outdoor temperature");
assertLivePoint(runFunction(outdoorHumFn.func, {}, applyGlobals), "Outdoor", 44, "Open-Meteo outdoor humidity");

const restoreInject = flow.find((node) => node.name === "Restore Latest Gauges On Start");
const restoreQuery = flow.find((node) => node.name === "Restore Gauges Query");
const restore = flow.find((node) => node.name === "Restore Latest Gauges");
if (!restoreInject || restoreInject.once !== true) {
  fail("startup gauge restore inject is missing or does not run on start");
}
const restoreSql = (((restoreInject.props || []).find((prop) => prop.p === "query") || {}).v) || "";
for (const column of [
  "temperature",
  "humidity",
  "pressure",
  "indoor_humidity",
  "indoor_temp_hallway",
  "indoor_temp_main_floor",
  "indoor_temp_bedroom",
]) {
  if (
    restoreSql.indexOf("public.weatherdata") === -1 ||
    restoreSql.indexOf(column + " is not null") === -1 ||
    restoreSql.indexOf("order by timelog desc limit 1") === -1
  ) {
    fail("startup restore query does not load the latest non-null " + column);
  }
}
if (!restoreQuery || restoreQuery.server !== "b6d92e0a600e272b" || !wiresTo(restoreInject, restoreQuery.id)) {
  fail("startup restore query is not wired through the WeatherData connection");
}
if (!restore || restore.type !== "function" || restore.outputs !== 11 || !wiresTo(restoreQuery, restore.id)) {
  fail("startup restore query is not wired to Restore Latest Gauges");
}
if (wiresTo(historyQuery, restore.id)) {
  fail("gauge restore is still tied to the 4-day chart history query");
}
const outdoorTempGauge = widgetByTitle("Outside Temp", "ui-gauge");
const outsideHumidityGauge = widgetByTitle("Outside Humidity", "ui-gauge");
const indoorHumidityGauge = widgetByTitle("Indoor Humidity", "ui-gauge");
const hallwayGauge = widgetByTitle("Hallway (Thermostat)", "ui-gauge");
const mainGauge = widgetByTitle("Main Floor", "ui-gauge");
const bedroomGauge = widgetByTitle("Bedroom", "ui-gauge");
const indoorHumText = widgetByTitle("Indoor Humidity", "ui-text");
const indoorUpdatedText = widgetByTitle("Indoor Updated Last", "ui-text");
if (
  !wiresTo(restore, outdoorTempGauge.id) ||
  !wiresTo(restore, pressureGauge.id) ||
  !wiresTo(restore, outsideHumidityGauge.id) ||
  !wiresTo(restore, indoorHumidityGauge.id) ||
  !wiresTo(restore, hallwayGauge.id) ||
  !wiresTo(restore, mainGauge.id) ||
  !wiresTo(restore, bedroomGauge.id) ||
  !wiresTo(restore, indoorHumText.id) ||
  !wiresTo(restore, indoorUpdatedText.id)
) {
  fail("startup restore is not wired to the gauges and indoor text widgets");
}

const restoreGlobals = {};
const restored = runFunction(
  restore.func,
  {
    payload: {
      rows: [
        {
          timestamp: 1700000000000,
          temperature: 70.1,
          humidity: 21,
          pressure: 1015.2,
          indoor_humidity: null,
          indoor_temp_hallway: null,
          indoor_temp_main_floor: null,
          indoor_temp_bedroom: null,
        },
        {
          timestamp: 1700000060000,
          temperature: null,
          humidity: null,
          pressure: null,
          indoor_humidity: 39,
          indoor_temp_hallway: 69.4,
          indoor_temp_main_floor: 69.1,
          indoor_temp_bedroom: null,
        },
        {
          timestamp: 1700000120000,
          temperature: 71.5,
          humidity: 22.5,
          pressure: 1016.4,
          indoor_humidity: null,
          indoor_temp_hallway: null,
          indoor_temp_main_floor: null,
          indoor_temp_bedroom: 67.8,
        },
      ],
    },
  },
  restoreGlobals,
  { STATION_ALTITUDE_FT: 789.3 }
);
if (!Array.isArray(restored) || restored.length !== 11) {
  fail("startup restore did not emit gauge, indoor, and outdoor widget messages");
}
if (!restored[0] || restored[0].payload.temperature !== 71.5) {
  fail("startup restore did not use the latest non-null outdoor temperature");
}
if (!restored[1] || typeof restored[1].payload.adj_pressure !== "number") {
  fail("startup restore did not populate barometric pressure");
}
if (!restored[2] || restored[2].payload !== 69.4 || restored[3].payload !== 69.1 || restored[4].payload !== 67.8) {
  fail("startup restore did not use the latest non-null indoor temperatures");
}
if (!restored[5] || String(restored[5].payload).indexOf("39") === -1) {
  fail("startup restore did not populate indoor humidity");
}
if (!restored[6] || !restored[6].payload) {
  fail("startup restore did not populate indoor last updated text");
}
if (!restored[9] || restored[9].payload !== 22.5) {
  fail("startup restore did not populate the outside humidity gauge");
}
if (!restored[10] || restored[10].payload !== 39) {
  fail("startup restore did not populate the indoor humidity gauge");
}
if (
  restoreGlobals.temperature !== 71.5 ||
  restoreGlobals.humidity !== 22.5 ||
  restoreGlobals.indoor_humidity !== 39 ||
  restoreGlobals.indoor_temp_hallway !== 69.4 ||
  restoreGlobals.indoor_temp_bedroom !== 67.8 ||
  typeof restoreGlobals.pressure !== "number" ||
  typeof restoreGlobals.adj_pressure !== "number"
) {
  fail("startup restore did not cache the latest readings in global context");
}

const coalesceGlobals = {};
const coalesced = runFunction(
  restore.func,
  {
    payload: {
      rows: [
        {
          temperature: 71.5,
          temperature_ts: 1700000120000,
          humidity: 22.5,
          humidity_ts: 1700000120000,
          pressure: 1016.4,
          pressure_ts: 1700000120000,
          indoor_humidity: 39,
          indoor_humidity_ts: 1700000060000,
          indoor_temp_hallway: 69.4,
          indoor_temp_hallway_ts: 1700000060000,
          indoor_temp_main_floor: 69.1,
          indoor_temp_main_floor_ts: 1700000060000,
          indoor_temp_bedroom: 67.8,
          indoor_temp_bedroom_ts: 1700000120000,
        },
      ],
    },
  },
  coalesceGlobals,
  { STATION_ALTITUDE_FT: 789.3 }
);
if (!coalesced || coalesced[0].payload.temperature !== 71.5 || coalesced[2].payload !== 69.4 || coalesced[9].payload !== 22.5 || coalesced[10].payload !== 39) {
  fail("startup restore did not keep outdoor and indoor gauges from a per-column latest-value row");
}


const pollOutside = flow.find((node) => node.type === "inject" && node.name === "Poll Open-Meteo");
const buildAq = flow.find((node) => node.name === "Build Air Quality URL");
const aqRequest = flow.find((node) => node.name === "Open-Meteo Air Quality");
const parseAq = flow.find((node) => node.name === "Parse Air Quality");
const pollenLimit = flow.find((node) => node.name === "Limit Pollen Lookups");
const buildPollen = flow.find((node) => node.name === "Build Pollen URL");
const pollenRequest = flow.find((node) => node.name === "Pollen.com Forecast");
const parsePollen = flow.find((node) => node.name === "Parse Pollen");
const showAq = flow.find((node) => node.name === "Show Air Quality & Allergy");
if (
  !pollOutside ||
  !buildAq || !aqRequest || !parseAq || !buildPollen || !pollenRequest || !parsePollen || !showAq ||
  !wiresTo(pollOutside, buildAq.id) ||
  !wiresTo(buildAq, aqRequest.id) ||
  !wiresTo(aqRequest, parseAq.id) ||
  !wiresTo(parseAq, showAq.id) ||
  !wiresTo(pollOutside, pollenLimit && pollenLimit.id) ||
  !wiresTo(pollenLimit, buildPollen.id) ||
  wiresTo(pollOutside, buildPollen.id) ||
  !wiresTo(buildPollen, pollenRequest.id) ||
  !wiresTo(pollenRequest, parsePollen.id) ||
  !wiresTo(parsePollen, showAq.id) ||
  !wiresTo(showAq, aqWidget.id)
) {
  fail("air quality and pollen lookups are not polled with Open-Meteo and wired to the top-left widget");
}

function runFlowFunction(func, msg, flowStore, envStore) {
  const flowCtx = {
    get: function (key) { return flowStore[key]; },
    set: function (key, value) { flowStore[key] = value; },
  };
  const node = { warn: function () {}, error: function () {} };
  const env = { get: function (key) { return envStore ? envStore[key] : undefined; } };
  const runner = new Function("msg", "flow", "node", "env", func);
  return runner(msg, flowCtx, node, env);
}

const aqUrl = runFlowFunction(buildAq.func, { payload: 1 }, {}, weatherEnv);
if (
  !aqUrl ||
  String(aqUrl.url).indexOf("https://air-quality-api.open-meteo.com/v1/air-quality?latitude=29.56&longitude=-98.23") !== 0 ||
  String(aqUrl.url).indexOf("us_aqi") === -1 ||
  /apikey|api_key|key=/i.test(aqUrl.url)
) {
  fail("air quality URL is not the free Open-Meteo lookup for the Cibolo coordinates");
}
const pollenUrl = runFlowFunction(buildPollen.func, { payload: 1 }, {}, weatherEnv);
if (
  !pollenUrl ||
  pollenUrl.url !== "https://www.pollen.com/api/forecast/current/pollen/78108" ||
  !pollenUrl.headers ||
  !pollenUrl.headers.Referer ||
  /apikey|api_key|key=/i.test(pollenUrl.url)
) {
  fail("pollen URL is not the unauthenticated Pollen.com lookup for Cibolo");
}

const aqFlow = {};
runFlowFunction(parseAq.func, {
  statusCode: 200,
  payload: { current: { us_aqi: 34, pm2_5: 7.2, pm10: 8, ozone: 57 } },
}, aqFlow, weatherEnv);
runFlowFunction(parsePollen.func, {
  statusCode: 200,
  payload: {
    Location: {
      DisplayLocation: "Cibolo, TX",
      periods: [
        { Type: "Yesterday", Index: 9.4, Triggers: [{ Name: "Juniper" }] },
        { Type: "Today", Index: 10.3, Triggers: [{ Name: "Juniper" }] },
        { Type: "Tomorrow", Index: 9.4, Triggers: [{ Name: "Juniper" }] },
      ],
    },
  },
}, aqFlow, weatherEnv);
const aqShown = runFlowFunction(showAq.func, { payload: {} }, aqFlow, weatherEnv);
if (
  !aqShown ||
  aqShown.payload.aqi !== 34 ||
  aqShown.payload.aqi_category !== "Good" ||
  String(aqShown.payload.pollutants).indexOf("PM2.5 7.2") === -1 ||
  String(aqShown.payload.pollutants).indexOf("Ozone 57.0") === -1 ||
  aqShown.payload.pollen_index !== "10.3" ||
  aqShown.payload.pollen_level !== "High" ||
  String(aqShown.payload.pollen_detail).indexOf("Juniper") === -1
) {
  fail("air quality and allergy display did not use the live-shaped readings: " + JSON.stringify(aqShown && aqShown.payload));
}
const aqMissing = {};
runFlowFunction(parseAq.func, { statusCode: 503, payload: "" }, aqMissing, weatherEnv);
runFlowFunction(parsePollen.func, { statusCode: 200, payload: { Location: { periods: [] } } }, aqMissing, weatherEnv);
const aqUnavailable = runFlowFunction(showAq.func, { payload: {} }, aqMissing, weatherEnv);
if (
  !aqUnavailable ||
  aqUnavailable.payload.aqi !== null ||
  aqUnavailable.payload.pollen_index !== null ||
  aqUnavailable.payload.pollutants !== "Air quality unavailable" ||
  aqUnavailable.payload.pollen_detail !== "Allergy data unavailable"
) {
  fail("failed air quality or pollen lookups should show unavailable instead of invented readings");
}
if (/29\.5729|-98\.2417/.test(String(buildAq.func) + String(buildPollen.func))) {
  fail("air quality lookup stores a street-level coordinate");
}

const wiredIds = new Set(flow.map((node) => node.id));
for (const node of flow) {
  for (const ports of node.wires || []) {
    for (const dest of ports) {
      if (!wiredIds.has(dest)) {
        fail("dangling wire from " + (node.name || node.id) + " to " + dest);
      }
    }
  }
}


const tempChartNode = flow.find((node) => node.id === "109c0ed6bd3eb8b9");
const humChartNode = flow.find((node) => node.id === "90ba46d7d4d368e5");
if (!tempChartNode || !humChartNode || !(tempChartNode.pointRadius > 0) || !(humChartNode.pointRadius > 0)) {
  fail("temperature and humidity charts need visible point markers so a single indoor reading is drawn");
}

const compactHeights = {
  "2f9188f163801664": 1,
  "9217f241bcbdca5a": 1,
  "e6295c6f83071bd9": 1,
  "2a6390a3c7415f1d": 1,
  "ef350cbe64eac9f8": 1,
  "41ac8a0831d2dbc0": 1,
};
for (const [id, height] of Object.entries(compactHeights)) {
  const widget = flow.find((node) => node.id === id);
  if (!widget || widget.group !== "6dd2fb88d99ba040" || widget.height !== height) {
    fail("Weather Data text rows are not compacted: " + id);
  }
}
const siteCss = flow.find((node) => node.id === "c190de61be427174");
if (
  !siteCss ||
  siteCss.templateScope !== "site:style" ||
  siteCss.format.indexOf("#nrdb-ui-group-c8f1a4d70e2b3956 .v-card-item") === -1 ||
  siteCss.format.indexOf("#nrdb-ui-widget-3b4e7180d5f602c9 .forecast-stack") === -1 ||
  siteCss.format.indexOf("#nrdb-ui-group-6dd2fb88d99ba040 .nrdb-layout-group--grid") === -1
) {
  fail("site stylesheet does not tighten Outside Weather and Weather Data spacing");
}
const forecastHeightWidget = flow.find((node) => node.id === "3b4e7180d5f602c9");
if (!forecastHeightWidget || forecastHeightWidget.height !== 3) {
  fail("forecast widget should keep height 3 so wrapped phone text is not clipped");
}

function runContextFunction(func, msg, store) {
  const context = {
    get: function (key) { return store[key]; },
    set: function (key, value) { store[key] = value; },
  };
  const runner = new Function("msg", "context", "node", func);
  return runner(msg, context, { warn: function () {}, error: function () {} });
}
if (!pollenLimit || pollenLimit.type !== "function") {
  fail("pollen lookup limiter is missing");
}
const pollenStore = {};
const realNow = Date.now;
let fakeNow = 1_800_000_000_000;
Date.now = function () { return fakeNow; };
try {
  const first = runContextFunction(pollenLimit.func, { payload: 1 }, pollenStore);
  fakeNow += 10 * 60 * 1000;
  const tenMinutes = runContextFunction(pollenLimit.func, { payload: 2 }, pollenStore);
  fakeNow += 109 * 60 * 1000;
  const beforeTwoHours = runContextFunction(pollenLimit.func, { payload: 3 }, pollenStore);
  fakeNow += 1 * 60 * 1000;
  const atTwoHours = runContextFunction(pollenLimit.func, { payload: 4 }, pollenStore);
  if (!first || tenMinutes !== null || beforeTwoHours !== null || !atTwoHours) {
    fail("pollen lookups are not limited to once every 2 hours");
  }
} finally {
  Date.now = realNow;
}

function temperatureTickSources(nodes) {
  const history = nodes.find((node) => node.id === "b8d2f5c01e3a4967");
  const forecast = nodes.find((node) => node.id === "3b4e7180d5f602c9");
  return {
    history: (history && history.func) || "",
    forecast: (forecast && forecast.format) || "",
  };
}

const ticks = temperatureTickSources(flow);
if (
  ticks.history.indexOf("interval: 5") === -1 ||
  ticks.history.indexOf("Humidity chart: 5% major ticks") === -1 ||
  ticks.history.indexOf("minorTick: { show: false }") === -1 ||
  ticks.history.indexOf("minorSplitLine: { show: false }") === -1 ||
  ticks.history.indexOf("1-degree sub-ticks") === -1
) {
  fail("history loader does not draw 5-degree Temperature ticks without sub-ticks");
}
if (
  ticks.history.indexOf("Pressure chart: keep 1 hPa divisions") === -1 ||
  ticks.history.indexOf("interval: 1") === -1 ||
  ticks.history.indexOf("minSpan = 10") === -1
) {
  fail("history loader does not keep 1-unit Pressure ticks with tightened spacing");
}
if (
  ticks.forecast.indexOf("interval: 5") === -1 ||
  ticks.forecast.indexOf("interval !== 5") === -1 ||
  ticks.forecast.indexOf("HUM =") === -1 ||
  ticks.forecast.indexOf("PRESS =") === -1 ||
  ticks.forecast.indexOf("interval: 1") === -1 ||
  ticks.forecast.indexOf("interval !== 1") === -1 ||
  ticks.forecast.indexOf("minorTick: { show: false }") === -1 ||
  ticks.forecast.indexOf("minorSplitLine: { show: false }") === -1
) {
  fail("forecast template does not reapply Humidity 5% ticks and Pressure 1-unit ticks");
}
if (
  !historyOut[0] ||
  !historyOut[0].ui_update ||
  !historyOut[0].ui_update.chartOptions ||
  !historyOut[0].ui_update.chartOptions.yAxis ||
  historyOut[0].ui_update.chartOptions.yAxis.interval !== 5 ||
  !historyOut[0].ui_update.chartOptions.yAxis.minorTick ||
  historyOut[0].ui_update.chartOptions.yAxis.minorTick.show !== false
) {
  fail("temperature history replace does not set 5-degree ticks without sub-ticks");
}
if (
  !historyOut[1] ||
  !historyOut[1].ui_update ||
  !historyOut[1].ui_update.chartOptions ||
  !historyOut[1].ui_update.chartOptions.yAxis ||
  historyOut[1].ui_update.chartOptions.yAxis.interval !== 5 ||
  historyOut[1].ui_update.chartOptions.yAxis.min !== 20 ||
  historyOut[1].ui_update.chartOptions.yAxis.max !== 40 ||
  !historyOut[1].ui_update.chartOptions.yAxis.minorTick ||
  historyOut[1].ui_update.chartOptions.yAxis.minorTick.show !== false ||
  !historyOut[1].ui_update.chartOptions.yAxis.minorSplitLine ||
  historyOut[1].ui_update.chartOptions.yAxis.minorSplitLine.show !== false
) {
  fail("humidity history replace does not set 5% ticks snapped to 20-40 without sub-ticks");
}

const pressureHistoryOut = runFunction(
  historyFn.func,
  {
    payload: {
      rows: [
        { timestamp: 1700000000000, pressure: 1008.4 },
        { timestamp: 1700000060000, pressure: 1011.2 },
      ],
    },
  },
  {}
);
if (
  !pressureHistoryOut ||
  !pressureHistoryOut[2] ||
  !pressureHistoryOut[2].ui_update ||
  !pressureHistoryOut[2].ui_update.chartOptions ||
  !pressureHistoryOut[2].ui_update.chartOptions.yAxis ||
  pressureHistoryOut[2].ui_update.chartOptions.yAxis.interval !== 1 ||
  pressureHistoryOut[2].ui_update.chartOptions.yAxis.min !== 1005 ||
  pressureHistoryOut[2].ui_update.chartOptions.yAxis.max !== 1015 ||
  !pressureHistoryOut[2].ui_update.chartOptions.yAxis.minorTick ||
  pressureHistoryOut[2].ui_update.chartOptions.yAxis.minorTick.show !== false ||
  !pressureHistoryOut[2].ui_update.chartOptions.yAxis.minorSplitLine ||
  pressureHistoryOut[2].ui_update.chartOptions.yAxis.minorSplitLine.show !== false
) {
  fail("pressure history replace does not keep 1-unit ticks across a tightened 10 hPa span");
}

ok("base weather flow is Dashboard 2.0, view-only, wired for indoor ingest, and uses tightened Temperature, Humidity, and Pressure grids");
console.log("base weather flow checks passed");
