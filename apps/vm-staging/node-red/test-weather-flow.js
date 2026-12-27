// Validates the vm-staging Dashboard 2.0 weather flow and palette.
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
const flow = JSON.parse(fs.readFileSync(path.join(root, "flows/weather-flow.json"), "utf8"));
const palette = JSON.parse(fs.readFileSync(path.join(root, "palette/package.json"), "utf8"));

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
const page = flow.find((node) => node.type === "ui-page");
if (!page || page.ui !== base.id || page.theme !== flow.find((node) => node.type === "ui-theme").id) {
  fail("ui-page is not wired to ui-base and ui-theme");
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

ok("staging weather flow is Dashboard 2.0, view-only, and the palette matches");
console.log("weather flow checks passed");
