// Regression tests for the audit batch: theme (F-018), rain-gauge row (F-020),
// and the last-washed minute tick (F-090).

import { test, mock } from "node:test";
import assert from "node:assert/strict";
import { Card, NOTHING } from "./_harness.mjs";

// ── F-018 theme ──────────────────────────────────────────────────────────────

function hostStub(hass) {
  const attrs = new Map();
  return {
    hass,
    attrs,
    setAttribute: (k, v) => attrs.set(k, String(v)),
    removeAttribute: (k) => attrs.delete(k),
    toggleAttribute: (k, on) => (on ? attrs.set(k, "") : attrs.delete(k)),
  };
}

test("_applyHostAttributes: auto leaves data-theme unset so HA theme variables apply", () => {
  const self = hostStub({ themes: { darkMode: true } });
  self.attrs.set("data-theme", "light"); // stale value from a previous explicit config
  Card.prototype._applyHostAttributes.call(self, { theme: "auto" });
  assert.equal(self.attrs.has("data-theme"), false);
  assert.equal(self.attrs.has("data-dark"), true, "auto follows hass dark mode for the warn tone");
});

test("_applyHostAttributes: explicit theme is applied; light is not dark", () => {
  const self = hostStub({ themes: { darkMode: true } });
  Card.prototype._applyHostAttributes.call(self, { theme: "light" });
  assert.equal(self.attrs.get("data-theme"), "light");
  assert.equal(self.attrs.has("data-dark"), false);
  Card.prototype._applyHostAttributes.call(self, { theme: "dark" });
  assert.equal(self.attrs.get("data-theme"), "dark");
  assert.equal(self.attrs.has("data-dark"), true);
});

test("shouldUpdate: true when only hass.themes changes (dark-mode toggle)", () => {
  const id = "binary_sensor.x_can_wash";
  const states = { [id]: { state: "on" } };
  const self = {
    hass: { states, themes: { darkMode: true } },
    _config: { entity: id },
  };
  const oldHass = { states, themes: { darkMode: false } };
  assert.equal(Card.prototype.shouldUpdate.call(self, { has: () => false, get: () => oldHass }), true);
});

// ── F-020 rain-gauge row ─────────────────────────────────────────────────────

const CAN_WASH = "binary_sensor.garden_can_wash";
const GAUGE = "sensor.garden_measured_rainfall";
const SUPPRESSED = "binary_sensor.garden_irrigation_suppressed";

function gaugeSelf(states, config = {}) {
  return {
    hass: { states },
    _irrigationIds: Card.prototype._irrigationIds,
    _config: { entity: CAN_WASH, mode: "irrigation", ...config },
  };
}

test("_renderRainGauge: shows measured rain and threshold from the derived sensors by default", () => {
  const self = gaugeSelf({
    [GAUGE]: { state: "3.5", attributes: { threshold_mm: 5 } },
    [SUPPRESSED]: { state: "on", attributes: {} },
  });
  const out = Card.prototype._renderRainGauge.call(self, self._config).__html;
  assert.match(out, /3\.5 mm/);
  assert.match(out, /5\.0 mm threshold/);
  assert.match(out, /Suppressed/);
});

test("_renderRainGauge: honours a configured irrigation_suppressed_sensor", () => {
  const self = gaugeSelf(
    { "binary_sensor.custom_supp": { state: "on", attributes: { measured_rain_mm: 7 } } },
    { irrigation_suppressed_sensor: "binary_sensor.custom_supp" }
  );
  const out = Card.prototype._renderRainGauge.call(self, self._config).__html;
  assert.match(out, /7\.0 mm/);
  assert.match(out, /Suppressed/);
});

test("_renderRainGauge: hidden when neither source has data and nothing is suppressed", () => {
  const self = gaugeSelf({ [SUPPRESSED]: { state: "off", attributes: {} } });
  assert.equal(Card.prototype._renderRainGauge.call(self, self._config), NOTHING);
});

test("shouldUpdate: irrigation mode re-renders when only the gauge sensor changes", () => {
  const states = {
    [CAN_WASH]: { state: "off" },
    [GAUGE]: { state: "1" },
  };
  const self = {
    hass: { states: { ...states, [GAUGE]: { state: "2" } } },
    _irrigationIds: Card.prototype._irrigationIds,
    _config: { entity: CAN_WASH, mode: "irrigation" },
  };
  const changed = { has: () => false, get: () => ({ states }) };
  assert.equal(Card.prototype.shouldUpdate.call(self, changed), true);
});

test("shouldUpdate: irrigation mode stays quiet when gauge and suppressed are unchanged", () => {
  const states = { [CAN_WASH]: { state: "off" }, [GAUGE]: { state: "1" } };
  const self = {
    hass: { states },
    _irrigationIds: Card.prototype._irrigationIds,
    _config: { entity: CAN_WASH, mode: "irrigation" },
  };
  const changed = { has: () => false, get: () => ({ states }) };
  assert.equal(Card.prototype.shouldUpdate.call(self, changed), false);
});

// ── F-090 minute tick ────────────────────────────────────────────────────────

function tickSelf(showLastWashed) {
  const self = {
    _config: { entity: CAN_WASH, show_last_washed: showLastWashed },
    _mergedConfig: Card.prototype._mergedConfig,
    _loadingTimer: null,
    _tickTimer: null,
    updates: 0,
    requestUpdate() {
      this.updates += 1;
    },
  };
  return self;
}

test("tick: re-renders every minute while show_last_washed is on, stops on disconnect", () => {
  mock.timers.enable({ apis: ["setInterval"] });
  try {
    const self = tickSelf(true);
    Card.prototype.connectedCallback.call(self);
    mock.timers.tick(60000);
    assert.equal(self.updates, 1);
    mock.timers.tick(120000);
    assert.equal(self.updates, 3);
    Card.prototype.disconnectedCallback.call(self);
    mock.timers.tick(120000);
    assert.equal(self.updates, 3, "no ticks after disconnect");
    assert.equal(self._tickTimer, null);
  } finally {
    mock.timers.reset();
  }
});

test("tick: no re-render when show_last_washed is off", () => {
  mock.timers.enable({ apis: ["setInterval"] });
  try {
    const self = tickSelf(false);
    Card.prototype.connectedCallback.call(self);
    mock.timers.tick(180000);
    assert.equal(self.updates, 0);
    Card.prototype.disconnectedCallback.call(self);
  } finally {
    mock.timers.reset();
  }
});
