// Tests for the card i18n + units + localized title + hourly labels (F-064, F-043, F-044).
// One behavior per test; each fails on the pre-i18n card.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Card, Editor } from "./_harness.mjs";

const SRC = readFileSync(
  new URL("../../custom_components/washwise/frontend/washwise-card.js", import.meta.url),
  "utf8"
);

// The bundled dictionaries, evaluated out of the shipped source (not exported).
function loadI18N() {
  const m = /\/\/ <i18n:begin>\n(const I18N = [\s\S]*?\n\};)\n\/\/ <i18n:end>/.exec(SRC);
  assert.ok(m, "i18n block markers present");
  return new Function(`${m[1]}; return I18N;`)();
}
const I18N = loadI18N();

const metric = { temperature: "°C", wind_speed: "m/s", accumulated_precipitation: "mm", length: "km" };
const imperial = { temperature: "°F", wind_speed: "mph", accumulated_precipitation: "in", length: "mi" };
const mkHass = (lang, extra = {}) => ({
  locale: { language: lang },
  config: { unit_system: metric },
  states: {},
  ...extra,
});
const CAN_WASH = "binary_sensor.x_can_wash";

// ── dictionaries ─────────────────────────────────────────────────────────────

test("every locale ships exactly the English keys with the same placeholders", () => {
  const en = I18N.en;
  const ph = (s) => (s.match(/\{\w+\}/g) ?? []).sort().join();
  assert.equal(Object.keys(I18N).length, 29, "en + 28 translated locales");
  for (const [loc, dict] of Object.entries(I18N)) {
    assert.deepEqual(Object.keys(dict).sort(), Object.keys(en).sort(), `${loc}: key set`);
    for (const [k, v] of Object.entries(dict)) {
      assert.ok(v.trim(), `${loc}.${k} empty`);
      assert.equal(ph(v), ph(en[k]), `${loc}.${k}: placeholders`);
    }
  }
});

test("every tr() key used by the card exists in the dictionary", () => {
  const used = new Set();
  for (const call of SRC.matchAll(/\btr\(\s*(?:this\.hass|hass|h),\s*([^)]*?)[,)]/g)) {
    for (const lit of call[1].matchAll(/"([a-z_]+)"/g)) used.add(lit[1]);
  }
  assert.ok(used.size > 50, "found the tr() calls");
  for (const k of used) assert.ok(k in I18N.en, `missing key ${k}`);
});

// ── language resolution ──────────────────────────────────────────────────────

test("badge text follows the HA language (German)", () => {
  const out = Card.prototype._renderHeader.call({ hass: mkHass("de") }, "T", "ok", false, true).__html;
  assert.ok(out.includes(I18N.de.badge_wash_now));
  assert.notEqual(I18N.de.badge_wash_now, I18N.en.badge_wash_now);
});

test("regional tags map onto the bundled locale; unknown languages fall back to English", () => {
  const badge = (lang) =>
    Card.prototype._renderHeader.call({ hass: mkHass(lang) }, "T", "ok", false, true).__html;
  assert.ok(badge("pt-BR").includes(I18N.pt.badge_wash_now));
  assert.ok(badge("zh-TW").includes(I18N["zh-Hant"].badge_wash_now));
  assert.ok(badge("zh-CN").includes(I18N["zh-Hans"].badge_wash_now));
  assert.ok(badge("no").includes(I18N.nb.badge_wash_now));
  assert.ok(badge("xx").includes(I18N.en.badge_wash_now));
});

test("reason row label and snooze rows are translated", () => {
  const out = Card.prototype._renderReason.call(
    { hass: mkHass("de") },
    { attributes: { reason: "rain" } }
  ).__html;
  assert.ok(out.includes(I18N.de.lbl_reason));
});

// ── backend translations ─────────────────────────────────────────────────────

test("reason text comes from hass.localize (backend translation) when loaded", () => {
  const hass = mkHass("de", {
    localize: (k) => (k === "component.washwise.entity.sensor.reason.state.rain" ? "Regen (backend)" : ""),
  });
  const out = Card.prototype._renderReason.call({ hass }, { attributes: { reason: "rain" } }).__html;
  assert.ok(out.includes("Regen (backend)"));
});

test("reason text falls back to the bundled translation while backend ones are loading", () => {
  const hass = mkHass("de", { localize: () => "" });
  const out = Card.prototype._renderReason.call({ hass }, { attributes: { reason: "rain" } }).__html;
  assert.ok(out.includes(I18N.de.reason_rain));
});

test("irrigation-mode reason wording is translated", () => {
  const self = { hass: mkHass("de"), _irrigationReason: Card.prototype._irrigationReason };
  const out = Card.prototype._renderReason.call(self, { attributes: { reason: "rain" } }, true).__html;
  assert.ok(out.includes(I18N.de.irr_rain));
});

test("worst condition uses HA's weather translation", () => {
  const hass = mkHass("de", {
    localize: (k) => (k === "component.weather.entity_component._.state.pouring" ? "Starkregen" : ""),
  });
  const out = Card.prototype._renderDiagnostics.call(
    { hass, _irrigationReason: Card.prototype._irrigationReason, _moreInfo() {} },
    { attributes: { worst_condition: "pouring" } },
    true
  ).__html;
  assert.ok(out.includes("Starkregen"));
});

// ── units follow hass.config.unit_system ─────────────────────────────────────

function diag(hass, attributes) {
  return Card.prototype._renderDiagnostics.call(
    { hass, _irrigationReason: Card.prototype._irrigationReason, _moreInfo() {} },
    { attributes },
    true
  ).__html;
}

test("diagnostics temperature follows the unit system (°F imperial, °C metric)", () => {
  const attrs = { min_temp: 0, max_temp: 10 };
  assert.match(diag(mkHass("en", { config: { unit_system: imperial } }), attrs), /32 – 50 °F/);
  assert.match(diag(mkHass("en"), attrs), /0 – 10 °C/);
});

test("diagnostics wind follows the unit system (mph imperial, km/h metric)", () => {
  const attrs = { max_wind_kmh: 40 };
  assert.match(diag(mkHass("en", { config: { unit_system: imperial } }), attrs), /24\.9 mph/);
  assert.match(diag(mkHass("en"), attrs), /40 km\/h/);
});

test("diagnostics precipitation converts to inches for an imperial install", () => {
  const out = diag(mkHass("en", { config: { unit_system: imperial } }), { precip_total_mm: 25.4 });
  assert.match(out, /1\.00 in/);
});

test("forecast strip precipitation converts to inches for an imperial install", () => {
  const out = Card.prototype._renderForecastStrip.call(
    { hass: mkHass("en", { config: { unit_system: imperial } }) },
    { attributes: { forecast_summary: [{ date: "2026-06-11", condition: "rainy", precipitation: 12.7 }] } }
  ).__html;
  assert.match(out, /0\.50in/);
});

test("rain gauge row converts an inch-reporting gauge sensor to the metric display unit", () => {
  // The gauge sensor has the precipitation device class, so HA reports it in the
  // user's unit; a metric dashboard viewer must still see mm.
  const states = {
    "sensor.garden_measured_rainfall": {
      state: "0.2",
      attributes: { unit_of_measurement: "in", threshold_mm: 5 },
    },
  };
  const self = {
    hass: mkHass("en", { states }),
    _irrigationIds: Card.prototype._irrigationIds,
  };
  const out = Card.prototype._renderRainGauge.call(self, { entity: "binary_sensor.garden_can_wash" }).__html;
  assert.match(out, /5\.1 mm/);
  assert.match(out, /5\.0 mm threshold/);
});

test("rain gauge row shows inches for an imperial install", () => {
  const states = {
    "sensor.garden_measured_rainfall": {
      state: "0.2",
      attributes: { unit_of_measurement: "in", threshold_mm: 25.4 },
    },
  };
  const self = {
    hass: mkHass("en", { states, config: { unit_system: imperial } }),
    _irrigationIds: Card.prototype._irrigationIds,
  };
  const out = Card.prototype._renderRainGauge.call(self, { entity: "binary_sensor.garden_can_wash" }).__html;
  assert.match(out, /0\.20 in/);
  assert.match(out, /1\.00 in threshold/);
});

// ── title ─────────────────────────────────────────────────────────────────────

function renderTitle(hass) {
  const self = {
    hass,
    _config: { entity: CAN_WASH },
    _mergedConfig: Card.prototype._mergedConfig,
    _mountedAt: 1,
    _loadingTimer: null,
    _applyHostAttributes() {},
    _hostStyle: () => ({}),
    _verdict: Card.prototype._verdict,
    _score: Card.prototype._score,
    _renderHeader: (title) => ({ __html: `TITLE=${title};` }),
    _renderGauge: () => "",
    _renderReason: () => "",
    _renderLastWashed: () => "",
    _renderRainGauge: () => "",
    _renderForecastStrip: () => "",
    _renderDiagnostics: () => "",
    _renderActions: () => "",
    _shouldWashStateObj: () => null,
  };
  return /TITLE=([^;]*);/.exec(Card.prototype.render.call(self).__html)[1];
}

test("title strips the localized entity name from the friendly name", () => {
  const hass = mkHass("de", {
    localize: (k) =>
      k === "component.washwise.entity.binary_sensor.can_wash.name" ? "Waschen möglich" : "",
    states: {
      [CAN_WASH]: { state: "on", attributes: { friendly_name: "WashWise Daily Driver Waschen möglich" } },
    },
  });
  assert.equal(renderTitle(hass), "WashWise Daily Driver");
});

test("title prefers the registry device name over parsing the friendly name", () => {
  const hass = mkHass("de", {
    states: { [CAN_WASH]: { state: "on", attributes: { friendly_name: "Renamed by user" } } },
    entities: { [CAN_WASH]: { device_id: "dev1" } },
    devices: { dev1: { name: "WashWise Daily Driver", name_by_user: null } },
  });
  assert.equal(renderTitle(hass), "WashWise Daily Driver");
});

// ── hourly (F-044) ────────────────────────────────────────────────────────────

const hourlySummary = [
  { date: "2026-06-10", datetime: "2026-06-10T22:00:00+02:00", condition: "sunny", blocked: false, precipitation: 0 },
  { date: "2026-06-10", datetime: "2026-06-10T23:00:00+02:00", condition: "sunny", blocked: false, precipitation: 0 },
  { date: "2026-06-11", datetime: "2026-06-11T00:00:00+02:00", condition: "sunny", blocked: false, precipitation: 0 },
];

test("hourly forecast tiles are labelled by hour, not a repeated weekday", () => {
  const out = Card.prototype._renderForecastStrip.call(
    {
      hass: mkHass("en", {
        locale: { language: "en", time_format: "24" },
        config: { unit_system: metric, time_zone: "Europe/Berlin" },
      }),
    },
    { attributes: { forecast_type: "hourly", forecast_summary: hourlySummary } }
  ).__html;
  const labels = [...out.matchAll(/<span class="label">([^<]*)<\/span>/g)].map((m) => m[1]);
  assert.equal(labels.length, 3);
  assert.match(labels[0], /22/, "first tile carries weekday + hour");
  assert.match(labels[1], /^23/, "same-day tile is just the hour");
  assert.match(labels[2], /00/, "tile after midnight shows the new weekday + hour");
  assert.notEqual(labels[0], labels[1]);

  // A daily entry keeps weekday labels.
  const daily = Card.prototype._renderForecastStrip.call(
    { hass: mkHass("en") },
    {
      attributes: {
        forecast_type: "daily",
        forecast_summary: [{ date: "2026-06-11", datetime: null, condition: "sunny" }],
      },
    }
  ).__html;
  assert.match(daily, /<span class="label">Thu<\/span>/);
});

test("diagnostics say Hours analyzed for an hourly entry and Days analyzed otherwise", () => {
  const hourly = diag(mkHass("en"), { forecast_type: "hourly", days_analyzed: 24 });
  assert.match(hourly, new RegExp(I18N.en.diag_hours_analyzed));
  assert.doesNotMatch(hourly, new RegExp(I18N.en.diag_days_analyzed));
  const daily = diag(mkHass("en"), { forecast_type: "daily", days_analyzed: 5 });
  assert.match(daily, new RegExp(I18N.en.diag_days_analyzed));
});

// ── F-043: irrigation score tone follows the badge verdict ───────────────────

test("irrigation diagnostics colour the score by the verdict, not the inverted raw score", () => {
  const out = Card.prototype._renderDiagnostics.call(
    { hass: mkHass("en"), _irrigationReason: Card.prototype._irrigationReason, _moreInfo() {} },
    { attributes: { score: 2 } },
    true,
    true,
    "ok"
  ).__html;
  assert.match(out, /ww-diag-value ok">2 \/ 100/);
});

// ── relative time ─────────────────────────────────────────────────────────────

test("last-washed relative time is localized with Intl", () => {
  const states = {
    "sensor.x_last_washed": { state: new Date(Date.now() - 3 * 86400_000 - 1000).toISOString() },
  };
  const self = { hass: mkHass("de", { states }), _config: { entity: CAN_WASH } };
  const out = Card.prototype._renderLastWashed.call(self).__html;
  const expected = new Intl.RelativeTimeFormat("de", { numeric: "always" }).format(-3, "day");
  assert.ok(out.includes(expected), `${out} should contain ${expected}`);
});

// ── actions ───────────────────────────────────────────────────────────────────

test("action buttons are translated", () => {
  const self = { hass: mkHass("de"), _config: { entity: CAN_WASH }, _onMarkWashed() {}, _onSnooze() {}, _onClearSnooze() {} };
  const out = Card.prototype._renderActions.call(self, { state: "on" }, false).__html;
  assert.ok(out.includes(I18N.de.mark_washed));
  assert.ok(out.includes(I18N.de.snooze));
});

test("mark-washed confirmation is translated and names the entity", () => {
  let prompt;
  const self = {
    hass: mkHass("de", { states: { [CAN_WASH]: { attributes: {} } } }),
    _config: { entity: CAN_WASH, name: "Auto" },
    _confirm: (m) => ((prompt = m), false),
    _callService() {},
  };
  Card.prototype._onMarkWashed.call(self);
  assert.equal(prompt, I18N.de.confirm_mark_washed_named.replace("{name}", "Auto"));
});

// ── editor ────────────────────────────────────────────────────────────────────

test("editor labels follow the HA language", () => {
  const self = {
    hass: mkHass("de"),
    _config: { entity: "" },
    _washWiseInstances: () => [],
    _renderToggle: Editor.prototype._renderToggle,
  };
  const out = Editor.prototype.render.call(self).__html;
  assert.ok(out.includes(I18N.de.ed_source));
  assert.ok(out.includes(I18N.de.ed_sections));
});

// ── translations are requested from the backend once per language ────────────

test("card asks HA to load the washwise + weather translations once per language", () => {
  const calls = [];
  const self = {
    hass: { ...mkHass("de"), loadBackendTranslation: (...a) => (calls.push(a), Promise.resolve()) },
    _i18nLoadedFor: null,
  };
  Card.prototype._loadBackendTranslations.call(self);
  Card.prototype._loadBackendTranslations.call(self);
  assert.deepEqual(calls, [
    ["entity", "washwise"],
    ["entity_component", "weather"],
  ]);
});

test("shouldUpdate re-renders when translations or the unit system change", () => {
  const states = { [CAN_WASH]: { state: "on" } };
  const base = { states, localize: () => "", locale: { language: "en" }, config: { unit_system: metric } };
  const mk = (over) => ({ hass: { ...base, ...over }, _config: { entity: CAN_WASH } });
  const changed = { has: () => false, get: () => base };
  assert.equal(Card.prototype.shouldUpdate.call(mk({ localize: () => "x" }), changed), true, "localize");
  assert.equal(Card.prototype.shouldUpdate.call(mk({ locale: { language: "de" } }), changed), true, "locale");
  assert.equal(Card.prototype.shouldUpdate.call(mk({ config: { unit_system: imperial } }), changed), true, "units");
  assert.equal(Card.prototype.shouldUpdate.call(mk({}), changed), false, "nothing changed");
});

// ── irrigation badge/reason follow irrigation_suppressed (forecast OR gauge) ──

const IRR_CAN_WASH = "binary_sensor.garden_can_wash";
const IRR_SUPPRESSED = "binary_sensor.garden_irrigation_suppressed";

function renderIrrigation(lang, canWash, suppressed) {
  const states = {
    [IRR_CAN_WASH]: { entity_id: IRR_CAN_WASH, state: canWash, attributes: { reason: canWash === "on" ? "rain" : "clear" } },
  };
  if (suppressed) states[IRR_SUPPRESSED] = { state: suppressed, attributes: {} };
  const self = {
    hass: mkHass(lang, { states }),
    _config: { entity: IRR_CAN_WASH, mode: "irrigation" },
    _mergedConfig: Card.prototype._mergedConfig,
    _mountedAt: 1,
    _loadingTimer: null,
    _applyHostAttributes() {},
    _hostStyle: () => ({}),
    _verdict: Card.prototype._verdict,
    _score: Card.prototype._score,
    _irrigationIds: Card.prototype._irrigationIds,
    _irrigationSuppressedObj: Card.prototype._irrigationSuppressedObj,
    _irrigationReason: Card.prototype._irrigationReason,
    _renderHeader: Card.prototype._renderHeader,
    _renderReason: Card.prototype._renderReason,
    _renderGauge: () => "",
    _renderLastWashed: () => "",
    _renderRainGauge: () => "",
    _renderForecastStrip: () => "",
    _renderDiagnostics: () => "",
    _renderActions: () => "",
    _shouldWashStateObj: () => null,
  };
  return Card.prototype.render.call(self).__html;
}

test("irrigation badge and reason follow irrigation_suppressed, not just the forecast", () => {
  // Gauge-only suppression: forecast clear (can_wash off), suppressed on.
  const gauge = renderIrrigation("de", "off", "on");
  assert.match(gauge, /class="ww-badge bad"/);
  assert.ok(gauge.includes(I18N.de.badge_skip), "badge says skip");
  assert.ok(gauge.includes(I18N.de.irr_gauge), "gauge-specific reason");
  assert.ok(!gauge.includes(I18N.de.irr_clear), "no 'no rain forecast — irrigate' text");

  // Forecast-driven suppression keeps the forecast wording.
  const forecast = renderIrrigation("de", "on", "on");
  assert.match(forecast, /class="ww-badge bad"/);
  assert.ok(forecast.includes(I18N.de.irr_rain));
  assert.ok(!forecast.includes(I18N.de.irr_gauge));

  // Not suppressed: irrigate, existing text.
  const go = renderIrrigation("de", "off", "off");
  assert.match(go, /class="ww-badge ok"/);
  assert.ok(go.includes(I18N.de.badge_irrigate));
  assert.ok(go.includes(I18N.de.irr_clear));

  // Sensor missing: falls back to the can_wash-driven behaviour.
  const missing = renderIrrigation("de", "off", null);
  assert.match(missing, /class="ww-badge ok"/);
  assert.ok(missing.includes(I18N.de.irr_clear));
});

test("forecast tile labels never wrap", () => {
  assert.match(SRC, /\.ww-day \.label \{[^}]*white-space: nowrap/);
});

test("irrigation diagnostics reason matches the headline on a gauge-driven skip", () => {
  const stateObj = { entity_id: IRR_CAN_WASH, state: "off", attributes: { reason: "clear", score: 0 } };
  const self = Object.create(Card.prototype);
  Object.defineProperty(self, "hass", { value: mkHass("de", { states: { [IRR_CAN_WASH]: stateObj } }) });
  const render = (gauge) => JSON.stringify(self._renderDiagnostics(stateObj, true, true, "bad", gauge));
  const gauge = render(true);
  assert.ok(gauge.includes(I18N.de.irr_gauge), "diagnostics show the gauge reason");
  assert.ok(!gauge.includes(I18N.de.irr_clear), "never 'no rain forecast — irrigate' under a skip");
  assert.ok(render(false).includes(I18N.de.irr_clear), "forecast-only keeps the forecast reason");
});
