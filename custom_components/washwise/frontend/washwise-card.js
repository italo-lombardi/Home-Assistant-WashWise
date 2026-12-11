/**
 * WashWise Card v0.3.4
 * Custom Lovelace card for the Home Assistant WashWise integration.
 * Single-file, hand-coded, no build step.
 */

const CARD_VERSION = "0.3.4";

console.info(
  `%c WASHWISE-CARD %c v${CARD_VERSION} %c — github.com/italo-lombardi/Home-Assistant-WashWise `,
  "color: white; background: #2e7d32; font-weight: bold; padding: 2px 6px; border-radius: 3px 0 0 3px;",
  "color: #2e7d32; background: #e8f5e9; font-weight: bold; padding: 2px 6px;",
  "color: #9e9e9e; background: #e8f5e9; padding: 2px 6px; border-radius: 0 3px 3px 0;"
);

window.customCards = window.customCards || [];
window.customCards.push({
  type: "washwise-card",
  name: "WashWise Card",
  description: "Display the WashWise wash advisor verdict, score, forecast and diagnostics.",
  preview: true,
  documentationURL: "https://github.com/italo-lombardi/Home-Assistant-WashWise",
});

// Canonical no-build LitElement bootstrap — matches thomasloven/lovelace-card-tools.
const LitElement = Object.getPrototypeOf(
  customElements.get("home-assistant-main") || customElements.get("hui-view")
);
const html = LitElement.prototype.html;
const nothing = LitElement.prototype.nothing ?? "";
const css = LitElement.prototype.css || (() => {
  class CSSResult {
    constructor(cssText) {
      this.cssText = cssText;
      this._styleSheet = null;
    }
    get styleSheet() {
      if (this._styleSheet === null && window.CSSStyleSheet) {
        try {
          this._styleSheet = new CSSStyleSheet();
          this._styleSheet.replaceSync(this.cssText);
        } catch (e) {
          this._styleSheet = null;
        }
      }
      return this._styleSheet;
    }
    toString() { return this.cssText; }
  }
  return (strings, ...values) => new CSSResult(
    strings.reduce((acc, str, i) => acc + str + (values[i] != null ? String(values[i]) : ""), "")
  );
})();

// ── Styles ──────────────────────────────────────────────────────────────────

const cardStyles = css`
  :host {
    --ww-accent: var(--washwise-accent, #2e7d32);
    --ww-bad: var(--washwise-bad, #c62828);
    --ww-radius: 20px;
    --ww-bg: var(--ha-card-background, var(--card-background-color, #fff));
    --ww-fg: var(--primary-text-color, #1a1a1a);
    --ww-fg-muted: var(--secondary-text-color, #6b6b6b);
    --ww-divider: var(--divider-color, rgba(0, 0, 0, 0.12));
    --ww-pad: 16px;
    --ww-gap: 12px;
    display: block;
    color: var(--ww-fg);
  }

  :host([data-theme='dark']) {
    --ww-bg: #1f1f23;
    --ww-fg: #f1f1f1;
    --ww-fg-muted: #aaa;
    --ww-divider: rgba(255, 255, 255, 0.12);
  }

  :host([data-theme='light']) {
    --ww-bg: #ffffff;
    --ww-fg: #1a1a1a;
    --ww-fg-muted: #6b6b6b;
    --ww-divider: rgba(0, 0, 0, 0.12);
  }

  :host([data-compact='true']) {
    --ww-pad: 10px;
    --ww-gap: 8px;
  }

  ha-card {
    background: var(--ww-bg);
    color: var(--ww-fg);
    border-radius: var(--ww-radius);
    overflow: hidden;
  }

  .ww-card {
    padding: var(--ww-pad);
    display: flex;
    flex-direction: column;
    gap: var(--ww-gap);
    box-sizing: border-box;
  }

  .ww-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--ww-gap);
  }

  .ww-title {
    font-size: 1.05rem;
    font-weight: 600;
    margin: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .ww-badge {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 4px 10px;
    border-radius: 999px;
    font-size: 0.85rem;
    font-weight: 600;
    color: #fff;
  }

  .ww-badge.ok { background: var(--ww-accent); }
  .ww-badge.bad { background: var(--ww-bad); }
  .ww-badge.warn { background: #e8a33d; }
  .ww-badge.snoozed { background: var(--ww-fg-muted); }
  .ww-badge.unknown { background: var(--ww-fg-muted); }

  .ww-row {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 0.92rem;
    color: var(--ww-fg-muted);
  }

  .ww-row strong {
    color: var(--ww-fg);
    font-weight: 500;
  }

  /* Gauge */
  .ww-gauge {
    display: flex;
    align-items: center;
    gap: 12px;
  }

  .ww-gauge-bar-track {
    flex: 1 1 auto;
    height: 8px;
    background: var(--ww-divider);
    border-radius: 999px;
    overflow: hidden;
  }

  .ww-gauge-bar-fill {
    height: 100%;
    background: var(--ww-accent);
    border-radius: 999px;
    transition: width 240ms ease-out;
  }

  .ww-gauge-bar-fill.bad { background: var(--ww-bad); }

  .ww-gauge-value {
    font-weight: 600;
    font-variant-numeric: tabular-nums;
    min-width: 4ch;
    text-align: right;
  }

  /* Forecast strip */
  .ww-forecast {
    display: grid;
    grid-auto-flow: column;
    grid-auto-columns: minmax(56px, 1fr);
    gap: 6px;
    overflow-x: auto;
  }

  .ww-day {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 4px;
    padding: 8px 6px;
    border-radius: calc(var(--ww-radius) * 0.66);
    background: var(--ww-divider);
    color: var(--ww-fg);
    font-size: 0.78rem;
    text-align: center;
  }

  .ww-day.ok {
    background: color-mix(in srgb, var(--ww-accent) 18%, transparent);
  }

  .ww-day.bad {
    background: color-mix(in srgb, var(--ww-bad) 18%, transparent);
  }

  .ww-day .label {
    font-weight: 600;
    color: var(--ww-fg);
  }

  .ww-day .meta {
    color: var(--ww-fg-muted);
    font-variant-numeric: tabular-nums;
  }

  .ww-day .icon {
    font-size: 1.1rem;
    line-height: 1;
  }

  /* Diagnostics */
  details.ww-diagnostics {
    border-top: 1px solid var(--ww-divider);
    padding-top: 8px;
    font-size: 0.85rem;
    color: var(--ww-fg-muted);
  }

  details.ww-diagnostics summary {
    cursor: pointer;
    color: var(--ww-fg);
    font-weight: 500;
    list-style: none;
    user-select: none;
    display: flex;
    align-items: center;
    gap: 6px;
  }

  details.ww-diagnostics summary::-webkit-details-marker { display: none; }

  details.ww-diagnostics summary::before {
    content: "▶";
    font-size: 0.65em;
    display: inline-block;
    transition: transform 200ms ease;
    color: var(--ww-fg-muted);
  }

  details.ww-diagnostics[open] summary::before {
    transform: rotate(90deg);
  }

  /* Diagnostics value list — icon · label · value-chip rows. */
  .ww-diag-list {
    display: flex;
    flex-direction: column;
    gap: 2px;
    margin: 8px 0 0;
  }

  .ww-diag-row {
    display: grid;
    grid-template-columns: 1.4em max-content 1fr;
    align-items: center;
    gap: 8px;
    padding: 3px 0;
  }

  .ww-diag-icon {
    font-size: 0.95rem;
    line-height: 1;
    text-align: center;
  }

  .ww-diag-label { color: var(--ww-fg-muted); }

  .ww-diag-value {
    justify-self: end;
    padding: 2px 8px;
    border-radius: 999px;
    background: var(--ww-divider);
    color: var(--ww-fg);
    font-weight: 600;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
    max-width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  /* Semantic value tones. */
  .ww-diag-value.ok   { background: color-mix(in srgb, var(--ww-accent) 20%, transparent); color: var(--ww-accent); }
  .ww-diag-value.warn { background: color-mix(in srgb, #e8a33d 24%, transparent); color: #a9680f; }
  .ww-diag-value.bad  { background: color-mix(in srgb, var(--ww-bad) 18%, transparent); color: var(--ww-bad); }
  .ww-diag-value.muted { background: var(--ww-divider); color: var(--ww-fg-muted); font-weight: 500; }

  :host([data-dark]) .ww-diag-value.warn { color: #e8a33d; }

  .ww-diag-divider {
    height: 1px;
    background: var(--ww-divider);
    margin: 6px 0;
  }

  /* Clickable entity link (e.g. weather source → more-info dialog). The
     diagnostics weather-source value is both a chip and a link. */
  .ww-link {
    appearance: none;
    border: none;
    font: inherit;
    cursor: pointer;
    text-align: right;
  }

  .ww-diag-value.ww-link {
    color: var(--ww-accent);
    background: color-mix(in srgb, var(--ww-accent) 12%, transparent);
    text-decoration: underline;
    text-underline-offset: 2px;
    font-weight: 600;
  }

  .ww-link:hover { opacity: 0.8; }

  .ww-link:focus-visible {
    outline: 2px solid var(--ww-accent);
    outline-offset: 2px;
    border-radius: 999px;
  }

  .ww-error {
    color: var(--ww-bad);
    padding: var(--ww-pad);
    background: color-mix(in srgb, var(--ww-bad) 10%, transparent);
    border-radius: var(--ww-radius);
    font-size: 0.9rem;
  }

  /* Action row */
  .ww-actions {
    display: flex;
    gap: 8px;
    flex-wrap: wrap;
    border-top: 1px solid var(--ww-divider);
    padding-top: var(--ww-gap);
  }

  .ww-action {
    flex: 1 1 auto;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    padding: 8px 10px;
    min-height: 36px;
    border: 1px solid var(--ww-divider);
    border-radius: 10px;
    background: transparent;
    color: var(--ww-fg);
    font: inherit;
    font-size: 0.88rem;
    font-weight: 500;
    cursor: pointer;
    user-select: none;
    transition: background 120ms ease, border-color 120ms ease;
  }

  .ww-action:hover { background: var(--ww-divider); }

  .ww-action:focus-visible {
    outline: 2px solid var(--ww-accent);
    outline-offset: 2px;
  }

  .ww-action[disabled] {
    opacity: 0.5;
    cursor: default;
    pointer-events: none;
  }

  /* Skeleton shimmer */
  @keyframes ww-shimmer {
    0% { background-position: 200% 0; }
    100% { background-position: -200% 0; }
  }

  .ww-skel {
    display: inline-block;
    border-radius: 4px;
    background: linear-gradient(
      90deg,
      var(--secondary-background-color, #eee) 0%,
      var(--divider-color, rgba(0, 0, 0, 0.12)) 50%,
      var(--secondary-background-color, #eee) 100%
    );
    background-size: 200% 100%;
    animation: ww-shimmer 1.4s ease-in-out infinite;
  }

  .ww-skel-title { height: 16px; width: 140px; }
  .ww-skel-badge { height: 22px; width: 60px; border-radius: 999px; }
  .ww-skel-bar   { height: 8px; width: 100%; border-radius: 999px; flex: 1 1 auto; }
  .ww-skel-val   { height: 14px; width: 36px; }
  .ww-skel-row   { height: 12px; width: 120px; }
  .ww-skel-day   { height: 72px; border-radius: calc(var(--ww-radius) * 0.66); flex: 1 1 0; }
`;

// ── Constants & helpers ─────────────────────────────────────────────────────

const DEFAULT_CONFIG = {
  theme: "auto",
  show_score_gauge: true,
  show_reason: true,
  show_forecast_strip: true,
  show_diagnostics: true,
  diagnostics_open: false,
  compact_mode: false,
  show_actions: false,
  show_last_washed: false,
  mode: "wash",
  verdict_source: "can_wash",
};

const REASON_MAP = {
  clear: "Clear conditions",
  rain: "Rain in forecast",
  freeze: "Freeze risk",
  snow: "Snow in forecast",
  bad_condition: "Bad weather expected",
  bad_current_condition: "Bad current weather",
  raining_now: "Raining now — natural cleaning",
  wind: "High wind",
  no_data: "No forecast data",
  unavailable: "No data",
  snoozed: "Snoozed",
};

const FORECAST_ICON_MAP = {
  sunny: "☀️",
  "clear-night": "🌙",
  cloudy: "☁️",
  partlycloudy: "⛅",
  rainy: "🌧️",
  pouring: "🌧️",
  "lightning-rainy": "⛈️",
  snowy: "❄️",
  "snowy-rainy": "🌨️",
  hail: "🧊",
  fog: "🌫️",
  windy: "💨",
  exceptional: "⚠️",
};

function forecastIcon(condition) {
  if (!condition) return "·";
  return FORECAST_ICON_MAP[condition] ?? condition.slice(0, 2);
}

function shortDay(iso) {
  // A date-only ISO ("2026-01-15") parses as UTC midnight; toLocaleDateString
  // then shifts it to the previous day for negative-UTC-offset users. Build a
  // LOCAL date from the Y/M/D parts so the weekday label matches the forecast
  // day regardless of timezone.
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  const d = m
    ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]))
    : new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(5, 10);
  return d.toLocaleDateString(undefined, { weekday: "short" });
}

function prettyReason(key) {
  if (!key) return "—";
  return REASON_MAP[key] ?? key;
}

// Humanise a HA weather condition key (e.g. "lightning-rainy" → "Lightning rainy").
function prettyCondition(key) {
  if (!key) return "—";
  return String(key)
    .replace(/[-_]+/g, " ")
    .replace(/^\w/, (c) => c.toUpperCase());
}

// Severe weather conditions (backend BAD_CONDITION_SEVERITY ≥ 0.9) → red tone
// in diagnostics; milder bad conditions stay amber. Kept as a small local set
// to avoid coupling the no-build card to the Python const.
const SEVERE_CONDITIONS = new Set(["pouring", "hail", "lightning-rainy", "exceptional"]);

// Diagnostics tone for a worst-condition value: red when severe, else amber.
function conditionTone(key) {
  return SEVERE_CONDITIONS.has(key) ? "bad" : "warn";
}

// Humanise a past ISO timestamp into a coarse "… ago" string (or "just now").
// Returns null for a missing/unparseable/future value so the caller can hide
// the row. Buckets mirror the snooze formatter: weeks, days, hours, minutes.
function timeAgo(iso) {
  if (!iso) return null;
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return null;
  const secs = (Date.now() - then) / 1000;
  if (secs < 0) return null;
  if (secs < 60) return "just now";
  const mins = Math.floor(secs / 60);
  if (mins < 60) return `${mins} minute${mins === 1 ? "" : "s"} ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? "" : "s"} ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days} day${days === 1 ? "" : "s"} ago`;
  const weeks = Math.floor(days / 7);
  return `${weeks} week${weeks === 1 ? "" : "s"} ago`;
}

function _stripEntitySuffix(name) {
  if (!name) return name;
  // HA appends the entity translation name (e.g. "Can wash") to the device name.
  // Strip trailing " Can wash" (case-insensitive) to get the device/config name.
  return name.replace(/\s+can\s+wash$/i, "").trim() || name;
}

// Build a string for an inline `style="..."` attribute from an object.
function buildStyle(obj) {
  return Object.entries(obj)
    .filter(([, v]) => v !== undefined && v !== null && v !== "")
    .map(([k, v]) => `${k}: ${v}`)
    .join("; ");
}

// ── Card class ──────────────────────────────────────────────────────────────

class WashWiseCard extends LitElement {
  static get properties() {
    return {
      hass: { attribute: false },
      _config: { state: true },
    };
  }

  static get styles() {
    return cardStyles;
  }

  static getConfigElement() {
    return document.createElement("washwise-card-editor");
  }

  static getStubConfig(hass) {
    const states = hass?.states ?? {};
    const candidate = Object.keys(states).find(
      (id) => id.startsWith("binary_sensor.") && /can_wash$/.test(id)
    );
    return {
      type: "custom:washwise-card",
      entity: candidate ?? "binary_sensor.washwise_can_wash",
    };
  }

  constructor() {
    super();
    this._config = undefined;
    this._mountedAt = 0;
    this._loadingTimer = null;
    this._tickTimer = null;
  }

  connectedCallback() {
    super.connectedCallback?.();
    this._mountedAt = Date.now();
    if (this._loadingTimer) clearTimeout(this._loadingTimer);
    // Grace window: while this is pending, a missing entity renders the loading
    // skeleton rather than an error, covering the state-restore race on a fresh
    // HA boot. Generous so slow boots with many entities don't flash an error.
    this._loadingTimer = setTimeout(() => {
      this._loadingTimer = null;
      this.requestUpdate();
    }, 8000);
    // "Last washed … ago" is computed at render time, and shouldUpdate skips
    // renders when no watched entity changed, so re-render once a minute while
    // that row is shown (requestUpdate carries no old hass, so shouldUpdate passes).
    if (this._tickTimer) clearInterval(this._tickTimer);
    this._tickTimer = setInterval(() => {
      if (this._mergedConfig().show_last_washed) this.requestUpdate();
    }, 60000);
  }

  disconnectedCallback() {
    super.disconnectedCallback?.();
    if (this._tickTimer) {
      clearInterval(this._tickTimer);
      this._tickTimer = null;
    }
    if (this._loadingTimer) {
      clearTimeout(this._loadingTimer);
      this._loadingTimer = null;
    }
  }

  setConfig(config) {
    if (!config || typeof config !== "object") {
      throw new Error("Invalid configuration");
    }
    if (!config.entity || typeof config.entity !== "string") {
      throw new Error("You must define an entity");
    }
    if (!config.entity.startsWith("binary_sensor.")) {
      console.warn(
        `[washwise-card] entity ${config.entity} is not a binary_sensor; rendering anyway`
      );
    }
    this._config = { ...config };
  }

  getCardSize() {
    const cfg = this._mergedConfig();
    let size = 2; // header always shown
    if (cfg.show_score_gauge) size += 1;
    if (cfg.show_reason) size += 1;
    if (cfg.show_forecast_strip) size += 2;
    if (cfg.show_diagnostics) size += 1;
    if (cfg.show_actions) size += 1;
    if (cfg.show_last_washed) size += 1;
    return size;
  }

  shouldUpdate(changedProps) {
    if (changedProps.has("_config")) return true;
    if (!this.hass || !this._config) return false;
    const oldHass = changedProps.get("hass");
    if (!oldHass) return true;
    const id = this._config.entity;
    if (oldHass.states?.[id] !== this.hass.states?.[id]) return true;
    // Theme / dark-mode switch: re-render so data-dark follows the active theme.
    if (oldHass.themes !== this.hass.themes) return true;
    const base = id.replace("binary_sensor.", "sensor.").replace(/_can_wash$/, "");
    const snoozeSensorId = `${base}_snooze_remaining`;
    if (oldHass.states?.[snoozeSensorId] !== this.hass.states?.[snoozeSensorId]) return true;
    const lastWashedId = `${base}_last_washed`;
    if (oldHass.states?.[lastWashedId] !== this.hass.states?.[lastWashedId]) return true;
    // In verdict_source=should_wash the badge is driven by the sibling
    // should_wash binary_sensor, so a should_wash-only flip must trigger a
    // re-render even when can_wash is unchanged.
    const shouldWashId = `binary_sensor.${base.replace("sensor.", "")}_should_wash`;
    if (oldHass.states?.[shouldWashId] !== this.hass.states?.[shouldWashId]) return true;
    // Irrigation mode also shows the rain-gauge row: watch its two sources.
    if (this._config.mode === "irrigation") {
      const { gauge, suppressed } = this._irrigationIds(this._config);
      return [gauge, suppressed].some(
        (eid) => eid && oldHass.states?.[eid] !== this.hass.states?.[eid]
      );
    }
    return false;
  }

  render() {
    if (!this._config) {
      return html`<ha-card><div class="ww-card"><div class="ww-error">Card not configured.</div></div></ha-card>`;
    }
    if (!this.hass) {
      return this._renderSkeleton();
    }
    const cfg = this._mergedConfig();
    const stateObj = this.hass.states[cfg.entity];
    if (!stateObj) {
      // Entity not in hass yet. This is almost always a transient load race
      // (HA restores states gradually, especially on a fresh boot with many
      // entities), not a real misconfiguration — so keep showing the loading
      // animation during a grace window instead of flashing an error. Only
      // after the window elapses (timer fired) do we surface the error. Before
      // the card has mounted (_mountedAt === 0) we are always still loading.
      if (this._mountedAt === 0 || this._loadingTimer !== null) {
        return this._renderSkeleton();
      }
      return html`
        <ha-card>
          <div class="ww-card">
            <div class="ww-error">Entity ${cfg.entity} not found.</div>
          </div>
        </ha-card>
      `;
    }

    this._applyHostAttributes(cfg);
    const hostStyle = buildStyle(this._hostStyle(cfg));

    const isIrrigation = cfg.mode === "irrigation";
    // verdict_source lets the card badge follow the stricter should_wash gate
    // instead of can_wash. Irrigation mode ignores it (should_wash is a
    // wash-timing concept). Falls back to the can_wash badge if the sibling
    // should_wash sensor isn't available yet.
    const gateObj =
      cfg.verdict_source === "should_wash" && !isIrrigation
        ? this._shouldWashStateObj()
        : null;
    const useShould = gateObj != null;
    const verdict = useShould
      ? this._shouldWashVerdict(gateObj)
      : this._verdict(stateObj, isIrrigation);
    const score = this._score(stateObj);
    const friendly =
      cfg.name ?? _stripEntitySuffix(stateObj.attributes.friendly_name) ?? cfg.entity;
    const snoozed = stateObj.attributes.reason === "snoozed";
    // A snooze is a paused state, not a weather verdict — show a dedicated
    // Snoozed badge (both modes) instead of the misleading "No".
    const headerVerdict = snoozed ? "snoozed" : verdict;

    return html`
      <ha-card style=${hostStyle}>
        <div class="ww-card">
          ${this._renderHeader(friendly, headerVerdict, isIrrigation, useShould)}
          ${cfg.show_score_gauge && !snoozed ? this._renderGauge(score, verdict) : nothing}
          ${cfg.show_reason ? this._renderReason(stateObj, isIrrigation, useShould ? gateObj : null, verdict) : nothing}
          ${cfg.show_last_washed ? this._renderLastWashed() : nothing}
          ${isIrrigation ? this._renderRainGauge(cfg) : nothing}
          ${cfg.show_forecast_strip
            ? this._renderForecastStrip(stateObj)
            : nothing}
          ${cfg.show_diagnostics ? this._renderDiagnostics(stateObj, cfg.diagnostics_open) : nothing}
          ${cfg.show_actions ? this._renderActions(stateObj, snoozed, isIrrigation) : nothing}
        </div>
      </ha-card>
    `;
  }

  // ── Render helpers ─────────────────────────────────────────────────────

  _renderHeader(title, verdict, isIrrigation = false, useShould = false) {
    let label;
    let symbol;
    if (verdict === "snoozed") {
      // Paused state, both modes — not a weather verdict.
      [symbol, label] = ["🔕", "Snoozed"];
    } else if (useShould) {
      // should_wash gate: ok = wash now, warn = weather fine but not due yet,
      // bad = weather blocks it.
      const map = {
        ok: ["✅", "Wash now"],
        warn: ["⏸️", "Not yet"],
        bad: ["⛔", "No"],
      };
      [symbol, label] = map[verdict] ?? ["❓", "—"];
    } else {
      const okLabel = isIrrigation ? "Irrigate" : "OK";
      const badLabel = isIrrigation ? "Skip" : "No";
      const okSymbol = isIrrigation ? "💧" : "✅";
      const badSymbol = isIrrigation ? "🌧️" : "⛔";
      label = verdict === "ok" ? okLabel : verdict === "bad" ? badLabel : "—";
      symbol = verdict === "ok" ? okSymbol : verdict === "bad" ? badSymbol : "❓";
    }
    return html`
      <div class="ww-header">
        <h2 class="ww-title">${title}</h2>
        <span class="ww-badge ${verdict}">${symbol}<span>${label}</span></span>
      </div>
    `;
  }

  _renderGauge(score, verdict) {
    const value = score ?? 0;
    const pct = Math.max(0, Math.min(100, value));
    const label = score === null ? "—" : `${Math.round(value)}%`;
    const bad = verdict === "bad";
    // For an unknown (null) score, expose aria-valuetext="Unknown" and omit
    // aria-valuenow so screen readers don't announce a misleading "0" while
    // the visible label shows an em-dash.
    return html`
      <div
        class="ww-gauge"
        role="progressbar"
        aria-valuemin="0"
        aria-valuemax="100"
        aria-valuenow=${score === null ? nothing : Math.round(pct)}
        aria-valuetext=${score === null ? "Unknown" : nothing}
      >
        <div class="ww-gauge-bar-track">
          <div
            class="ww-gauge-bar-fill ${bad ? "bad" : ""}"
            style="width: ${pct}%"
          ></div>
        </div>
        <div class="ww-gauge-value">${label}</div>
      </div>
    `;
  }

  _renderReason(stateObj, isIrrigation = false, gateObj = null, verdict = null) {
    const reason = stateObj.attributes.reason;
    if (!reason) return nothing;
    if (reason === "snoozed") {
      // Derive snooze_remaining sensor id from can_wash entity id.
      const snoozeSensorId = stateObj.entity_id
        .replace("binary_sensor.", "sensor.")
        .replace(/_can_wash$/, "_snooze_remaining");
      const snoozeSensor = this.hass?.states[snoozeSensorId];
      const snoozeUntil = snoozeSensor?.attributes?.snooze_until;
      // Live, self-ticking relative time via HA's native element (updates on
      // its own ~every minute) instead of a value frozen at render time.
      const remaining =
        snoozeUntil && new Date(snoozeUntil).getTime() > Date.now()
          ? html`<ha-relative-time
              .hass=${this.hass}
              .datetime=${snoozeUntil}
              capitalize
            ></ha-relative-time>`
          : html`—`;
      return html`
        <div class="ww-row"><span>Reason:</span><strong>Snoozed</strong></div>
        <div class="ww-row"><span>Resumes:</span><strong>${remaining}</strong></div>
      `;
    }
    // should_wash mode: the badge follows the recency gate, so the reason row
    // must agree. "warn" = weather fine but washed too recently → the reason is
    // recency, NOT the (clear) weather. "bad" = weather blocks; if ALSO washed
    // too recently, note both so the row isn't recency-silent.
    if (gateObj) {
      const a = gateObj.attributes ?? {};
      const recentlyWashed =
        typeof a.min_days === "number" &&
        a.min_days > 0 &&
        a.days_since_last_wash != null &&
        a.days_since_last_wash < a.min_days;
      if (verdict === "warn") {
        return html`
          <div class="ww-row">
            <span>Reason:</span>
            <strong>Washed too recently</strong>
          </div>
        `;
      }
      // Only the six real weather blockers get the combined "+ washed
      // recently" note — mirrors the sensor's _RECENT_NO_REASONS, which
      // excludes no_data/clear/snoozed. Keeps the card reason row byte-aligned
      // with the should_wash_status enum state.
      const RECENT_WEATHER = [
        "rain",
        "freeze",
        "snow",
        "wind",
        "bad_condition",
        "bad_current_condition",
      ];
      if (verdict === "bad" && recentlyWashed && RECENT_WEATHER.includes(reason)) {
        const weather = isIrrigation
          ? this._irrigationReason(reason)
          : prettyReason(reason);
        return html`
          <div class="ww-row">
            <span>Reason:</span>
            <strong>${weather} · washed recently</strong>
          </div>
        `;
      }
    }
    const reasonLabel = isIrrigation
      ? this._irrigationReason(reason)
      : prettyReason(reason);
    return html`
      <div class="ww-row">
        <span>Reason:</span>
        <strong>${reasonLabel}</strong>
      </div>
    `;
  }

  // Last-washed footer. Reads the integration's own last_washed timestamp
  // sensor (derived from the can_wash entity id, same trick as snooze), shows a
  // coarse "… ago" with the absolute time as a tooltip. Hidden when there is no
  // wash recorded yet (sensor unknown/unavailable or no parseable timestamp).
  _renderLastWashed() {
    const id = this._config?.entity;
    if (!id) return nothing;
    const sensorId = id
      .replace("binary_sensor.", "sensor.")
      .replace(/_can_wash$/, "_last_washed");
    const iso = this.hass?.states?.[sensorId]?.state;
    const rel = timeAgo(iso);
    if (!rel) return nothing;
    const exact = new Date(iso).toLocaleString();
    return html`
      <div class="ww-row ww-last-washed" title=${exact}>
        <span>🧼 Last washed:</span>
        <strong>${rel}</strong>
      </div>
    `;
  }

  _irrigationReason(key) {
    const MAP = {
      clear: "No rain forecast — irrigate",
      rain: "Rain in forecast — skip",
      freeze: "Freeze risk",
      snow: "Snow in forecast — skip",
      bad_condition: "Bad weather — skip",
      bad_current_condition: "Bad current weather — skip",
      raining_now: "Raining now — skip",
      wind: "High wind — skip",
      no_data: "No forecast data",
      unavailable: "No data",
      snoozed: "Snoozed",
    };
    return MAP[key] ?? key;
  }

  // Sibling entities of an irrigation card: the measured-rain sensor and the
  // irrigation-suppressed binary sensor, derived from the can_wash entity id
  // unless overridden with rain_gauge_sensor / irrigation_suppressed_sensor.
  _irrigationIds(cfg) {
    const base = cfg.entity
      ? cfg.entity.replace(/^binary_sensor\./, "").replace(/_can_wash$/, "")
      : null;
    return {
      gauge: cfg.rain_gauge_sensor ?? (base ? `sensor.${base}_measured_rainfall` : null),
      suppressed:
        cfg.irrigation_suppressed_sensor ??
        (base ? `binary_sensor.${base}_irrigation_suppressed` : null),
    };
  }

  _renderRainGauge(cfg) {
    const { gauge: gaugeEntityId, suppressed: suppressedEntityId } = this._irrigationIds(cfg);

    // Try reading measured_rain_mm sensor directly if configured.
    const gaugeState = gaugeEntityId ? this.hass?.states[gaugeEntityId] : null;
    const measuredMm = gaugeState
      ? parseFloat(gaugeState.state)
      : null;
    const thresholdMm = gaugeState?.attributes?.threshold_mm ?? null;

    // Fallback: read from irrigation_suppressed binary sensor attributes.
    const suppressedState = suppressedEntityId ? this.hass?.states[suppressedEntityId] : null;
    const suppressedMm = suppressedState?.attributes?.measured_rain_mm ?? null;
    const isSuppressed = suppressedState?.state === "on";

    const displayMm = Number.isFinite(measuredMm) ? measuredMm : (Number.isFinite(suppressedMm) ? suppressedMm : null);
    const displayThreshold = thresholdMm ?? null;

    if (displayMm === null && !isSuppressed) return nothing;

    return html`
      <div class="ww-row">
        <span>🌧️ Measured rain:</span>
        <strong>
          ${displayMm !== null ? `${displayMm.toFixed(1)} mm` : "—"}
          ${displayThreshold !== null ? html`<span style="font-weight:normal;color:var(--ww-fg-muted)"> / ${Number(displayThreshold).toFixed(1)} mm threshold</span>` : nothing}
        </strong>
      </div>
      ${isSuppressed ? html`
        <div class="ww-row">
          <span>Irrigation:</span>
          <strong style="color:var(--ww-bad)">🚫 Suppressed</strong>
        </div>
      ` : nothing}
    `;
  }

  _renderForecastStrip(stateObj) {
    const summary = stateObj.attributes.forecast_summary;
    if (!Array.isArray(summary) || summary.length === 0) return nothing;
    return html`
      <div class="ww-forecast">
        ${summary.map((day, idx) => {
          const blocked = day.blocked ?? null;
          const cls = blocked === false ? "ok" : blocked === true ? "bad" : "";
          const dayLabel = day.date ? shortDay(day.date) : `D${idx + 1}`;
          const precip = day.precipitation_mm ?? day.precipitation;
          return html`
            <div class="ww-day ${cls}" title=${day.condition ?? ""}>
              <span class="label">${dayLabel}</span>
              <span class="icon">${forecastIcon(day.condition)}</span>
              <span class="meta">
                ${typeof precip === "number" ? `${precip.toFixed(1)}mm` : "—"}
              </span>
            </div>
          `;
        })}
      </div>
    `;
  }

  _renderDiagnostics(stateObj, open) {
    const a = stateObj.attributes;
    const details = a.decision_details ?? {};
    const daysUntil = a.days_until_wash ?? details.days_until_wash;
    const blockingCount = Array.isArray(details.blocking_days)
      ? details.blocking_days.length
      : null;

    // Score tone: green when confident, amber mid, red low.
    const scoreTone =
      typeof a.score !== "number" ? "" : a.score >= 67 ? "ok" : a.score >= 34 ? "warn" : "bad";
    // Merge min/max into a single temperature range row.
    const temp =
      typeof a.min_temp === "number" && typeof a.max_temp === "number"
        ? `${a.min_temp} – ${a.max_temp} °C`
        : typeof a.min_temp === "number"
          ? `${a.min_temp} °C`
          : typeof a.max_temp === "number"
            ? `${a.max_temp} °C`
            : null;

    // [icon, label, value, tone] — tone ∈ "" | "ok" | "warn" | "bad" | "muted".
    // null value → row omitted. A `null` ROW entry renders a group divider.
    const rows = [
      ["🌦️", "Reason", a.reason ? prettyReason(a.reason) : null, ""],
      ["💯", "Score", typeof a.score === "number" ? `${a.score} / 100` : null, scoreTone],
      [
        "📅",
        "Days until wash",
        daysUntil === 0 ? "Today" : typeof daysUntil === "number" ? `${daysUntil}` : null,
        "",
      ],
      ["🔎", "Days analyzed", a.days_analyzed != null ? `${a.days_analyzed}` : null, ""],
      ["⛔", "Blocking days", typeof blockingCount === "number" ? `${blockingCount}` : null, ""],
      [
        "📆",
        "Min days between washes",
        typeof a.min_days === "number" && a.min_days > 0 ? `${a.min_days}` : null,
        "",
      ],
      [
        "🧼",
        "Days since last wash",
        typeof a.min_days === "number" && a.min_days > 0 && a.days_since_last_wash != null
          ? `${a.days_since_last_wash}`
          : null,
        "",
      ],
      null, // divider: verdict ↑ / forecast ↓
      ["🌧️", "Total precip", typeof a.precip_total_mm === "number" ? `${a.precip_total_mm} mm` : null, ""],
      ["💨", "Max wind", typeof a.max_wind_kmh === "number" ? `${a.max_wind_kmh} km/h` : null, ""],
      [
        "❄️",
        "Freeze risk",
        typeof a.freeze_risk === "boolean" ? (a.freeze_risk ? "Yes" : "No") : null,
        a.freeze_risk === true ? "bad" : a.freeze_risk === false ? "muted" : "",
      ],
      [
        "🌩️",
        "Worst condition",
        a.worst_condition ? prettyCondition(a.worst_condition) : null,
        a.worst_condition ? conditionTone(a.worst_condition) : "",
      ],
      ["🌡️", "Temperature", temp, ""],
    ];

    // Drop a leading/trailing/duplicate divider once empty rows are filtered.
    const kept = rows.filter(
      (r) => r === null || (r[2] !== undefined && r[2] !== null && r[2] !== "")
    );
    const cleaned = [];
    for (const r of kept) {
      if (r === null && (cleaned.length === 0 || cleaned[cleaned.length - 1] === null)) continue;
      cleaned.push(r);
    }
    while (cleaned.length && cleaned[cleaned.length - 1] === null) cleaned.pop();

    // Weather source: clickable, shows the provider's friendly name.
    const srcId = a.active_weather_entity;
    const srcName = srcId
      ? (this.hass?.states?.[srcId]?.attributes?.friendly_name ?? srcId)
      : null;

    return html`
      <details class="ww-diagnostics" ?open=${open}>
        <summary>Diagnostics</summary>
        <div class="ww-diag-list">
          ${cleaned.map((r) =>
            r === null
              ? html`<div class="ww-diag-divider"></div>`
              : html`
                  <div class="ww-diag-row">
                    <span class="ww-diag-icon" aria-hidden="true">${r[0]}</span>
                    <span class="ww-diag-label">${r[1]}</span>
                    <span class="ww-diag-value ${r[3]}">${r[2]}</span>
                  </div>
                `
          )}
          ${srcId
            ? html`
                <div class="ww-diag-row">
                  <span class="ww-diag-icon" aria-hidden="true">🛰️</span>
                  <span class="ww-diag-label">Weather source</span>
                  <button
                    type="button"
                    class="ww-diag-value ww-link"
                    title="Show entity details"
                    @click=${() => this._moreInfo(srcId)}
                  >${srcName}</button>
                </div>
              `
            : nothing}
        </div>
      </details>
    `;
  }

  // Open Home Assistant's more-info dialog for an entity. The frontend listens
  // for a bubbling, composed "hass-more-info" CustomEvent carrying entityId.
  _moreInfo(entityId) {
    if (!entityId) return;
    this.dispatchEvent(
      new CustomEvent("hass-more-info", {
        detail: { entityId },
        bubbles: true,
        composed: true,
      })
    );
  }

  // ── Actions ──────────────────────────────────────────────────────────────

  _renderActions(stateObj, snoozed, isIrrigation = false) {
    // ponytail: wash-only. mark_washed/snooze are meaningless for a
    // garden_irrigation entry (that path uses set_irrigation_switch); hide the
    // row rather than show wrong-semantic buttons. Add irrigation actions here
    // if that mode ever needs tappable controls.
    if (isIrrigation) return nothing;
    // The row renders whenever show_actions is on. Buttons target the service by
    // entity_id (always known from config); the backend resolves the config
    // entry. Do NOT gate on the client-side entity registry — hass.entities has
    // no config_entry_id in the editor preview / early load, which used to make
    // an enabled show_actions silently render nothing.
    // A dead coordinator rejects every service call; disable the whole row, not
    // just Mark washed, so Snooze/Clear don't fire into a raw error toast.
    const unavailable = stateObj.state === "unavailable" || stateObj.state === "unknown";
    return html`
      <div class="ww-actions">
        <button
          class="ww-action"
          type="button"
          ?disabled=${unavailable}
          @click=${() => this._onMarkWashed()}
        >🧺<span>Mark washed</span></button>
        ${snoozed
          ? html`<button
              class="ww-action"
              type="button"
              ?disabled=${unavailable}
              @click=${() => this._onClearSnooze()}
            >▶️<span>Clear snooze</span></button>`
          : html`<button
              class="ww-action"
              type="button"
              ?disabled=${unavailable}
              @click=${() => this._onSnooze()}
            >⏸️<span>Snooze</span></button>`}
      </div>
    `;
  }

  // Thin wrapper so tests can stub the confirm without touching window.
  // Fails safe: if confirm is unavailable (webview/SSR/kiosk) the destructive
  // action is NOT fired — a missing prompt must never read as "yes".
  _confirm(message) {
    if (typeof window === "undefined" || typeof window.confirm !== "function") {
      return false;
    }
    return window.confirm(message);
  }

  _callService(service, data) {
    const p = this.hass?.callService?.("washwise", service, data);
    // A rejected service call (e.g. stale entry_id → HomeAssistantError) must
    // not surface as an unhandled rejection. Surface it; HA raises its own toast.
    if (p && typeof p.catch === "function") {
      p.catch((err) => {
        console.error(`[washwise-card] service washwise.${service} failed`, err);
      });
    }
    return p;
  }

  _onMarkWashed() {
    // Target the service by entity_id — the card always knows it. The backend
    // resolves the owning config entry from the entity registry, so this works
    // even in the editor preview / early load where the client-side registry
    // (hass.entities) has no config_entry_id.
    const entity = this._config?.entity;
    if (!entity) return;
    // Mark washed resets the wash state; confirm before firing. Name the entity
    // (the card's title override, else the stripped friendly name) so the prompt
    // reads naturally instead of "this surface".
    const name =
      this._config?.name ??
      _stripEntitySuffix(this.hass?.states?.[entity]?.attributes?.friendly_name);
    const prompt = name ? `Mark ${name} as washed now?` : "Mark as washed now?";
    if (!this._confirm(prompt)) return;
    this._callService("mark_washed", { entity_id: entity });
  }

  _onSnooze() {
    const entity = this._config?.entity;
    if (!entity) return;
    // No hours → backend applies the configured default (24h).
    this._callService("snooze", { entity_id: entity });
  }

  _onClearSnooze() {
    const entity = this._config?.entity;
    if (!entity) return;
    this._callService("clear_snooze", { entity_id: entity });
  }

  // ── Internals ──────────────────────────────────────────────────────────

  _renderSkeleton() {
    const title = this._config?.name;
    return html`
      <ha-card aria-busy="true">
        <div class="ww-card">
          <div class="ww-header">
            ${title
              ? html`<h2 class="ww-title">${title}</h2>`
              : html`<span class="ww-skel ww-skel-title" aria-hidden="true"></span>`}
            <span class="ww-skel ww-skel-badge" aria-hidden="true"></span>
          </div>
          <div class="ww-gauge">
            <span class="ww-skel ww-skel-bar" aria-hidden="true"></span>
            <span class="ww-skel ww-skel-val" aria-hidden="true"></span>
          </div>
          <div class="ww-row">
            <span class="ww-skel ww-skel-row" aria-hidden="true"></span>
          </div>
          <div class="ww-forecast" style="display:flex;gap:6px;">
            ${[0, 1, 2, 3, 4].map(
              () => html`<span class="ww-skel ww-skel-day" aria-hidden="true"></span>`
            )}
          </div>
        </div>
      </ha-card>
    `;
  }

  _mergedConfig() {
    return { ...DEFAULT_CONFIG, ...(this._config ?? { entity: "" }) };
  }

  _applyHostAttributes(cfg) {
    const theme = cfg.theme ?? "auto";
    // auto: leave data-theme unset so the :host var() fallbacks follow the active
    // HA theme (including custom themes and dark-mode toggles) through CSS.
    if (theme === "auto") this.removeAttribute("data-theme");
    else this.setAttribute("data-theme", theme);
    // Dark-ness only drives the one hardcoded tone (warn text); everything else
    // comes from CSS variables.
    const dark = theme === "auto" ? Boolean(this.hass?.themes?.darkMode) : theme === "dark";
    this.toggleAttribute("data-dark", dark);
    this.setAttribute("data-compact", cfg.compact_mode ? "true" : "false");
  }

  _hostStyle(cfg) {
    const out = {};
    if (cfg.accent_color) out["--ww-accent"] = cfg.accent_color;
    if (cfg.bad_color) out["--ww-bad"] = cfg.bad_color;
    return out;
  }

  _verdict(stateObj, isIrrigation = false) {
    // garden_irrigation uses invert=True: can_wash=True means rain expected (skip).
    // can_wash=False means no rain (irrigate = good).
    if (isIrrigation) {
      if (stateObj.state === "on") return "bad";   // rain expected → skip
      if (stateObj.state === "off") return "ok";   // no rain → irrigate
      return "unknown";
    }
    if (stateObj.state === "on") return "ok";
    if (stateObj.state === "off") return "bad";
    return "unknown";
  }

  // Resolve the sibling should_wash binary_sensor from the configured can_wash
  // entity. Returns null when the entity isn't a can_wash id or the sibling
  // isn't registered yet (card falls back to the can_wash badge).
  _shouldWashStateObj() {
    const id = this._config?.entity;
    if (!id || !/_can_wash$/.test(id)) return null;
    const shouldId = id.replace(/_can_wash$/, "_should_wash");
    return this.hass?.states?.[shouldId] ?? null;
  }

  // Three-way verdict for should_wash mode:
  //   on              → ok   (weather fine AND due → wash now)
  //   off + can_wash  → warn (weather fine but washed too recently → not yet)
  //   off + !can_wash → bad  (weather blocks it → no)
  _shouldWashVerdict(gateObj) {
    if (gateObj.state === "on") return "ok";
    if (gateObj.state === "off") {
      return gateObj.attributes?.can_wash ? "warn" : "bad";
    }
    return "unknown";
  }

  _score(stateObj) {
    const s = stateObj.attributes.score;
    if (typeof s === "number" && Number.isFinite(s)) return s;
    if (typeof s === "string" && s.trim() !== "") {
      const n = Number(s);
      return Number.isFinite(n) ? n : null;
    }
    return null;
  }
}

customElements.define("washwise-card", WashWiseCard);

// ── Editor ──────────────────────────────────────────────────────────────────

const editorStyles = css`
  :host {
    display: block;
    color: var(--primary-text-color, #1a1a1a);
  }

  .form {
    display: flex;
    flex-direction: column;
    gap: 14px;
    padding: 12px 16px;
  }

  .field {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .field label {
    font-weight: 600;
    font-size: 0.92rem;
  }

  .field .helper {
    color: var(--secondary-text-color, #6b6b6b);
    font-size: 0.82rem;
    line-height: 1.35;
  }

  .field input[type='text'],
  .field input[type='color'],
  .field select {
    padding: 8px 10px;
    border-radius: 6px;
    border: 1px solid var(--divider-color, rgba(0, 0, 0, 0.2));
    background: var(--card-background-color, #fff);
    color: inherit;
    font: inherit;
    width: 100%;
    box-sizing: border-box;
  }

  .field input[type='color'] {
    height: 38px;
    padding: 2px;
    cursor: pointer;
  }

  .field.row {
    flex-direction: row;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
  }

  .field.row > div {
    display: flex;
    flex-direction: column;
    flex: 1 1 auto;
  }

  .field.row input[type='checkbox'] {
    flex: 0 0 auto;
    width: 18px;
    height: 18px;
  }

  .group-title {
    font-weight: 700;
    font-size: 0.85rem;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    color: var(--secondary-text-color, #6b6b6b);
    margin-top: 4px;
  }

  .empty {
    padding: 8px 10px;
    border-radius: 6px;
    border: 1px dashed var(--divider-color, rgba(0, 0, 0, 0.2));
    color: var(--secondary-text-color, #6b6b6b);
    font-size: 0.85rem;
  }
`;

class WashWiseCardEditor extends LitElement {
  static get properties() {
    return {
      hass: { attribute: false },
      _config: { state: true },
    };
  }

  static get styles() {
    return editorStyles;
  }

  constructor() {
    super();
    this._config = { entity: "" };
  }

  setConfig(config) {
    this._config = { ...config };
  }

  // ── Instance discovery ─────────────────────────────────────────────────
  // Find all WashWise instances by looking for can_wash binary sensors.
  // Each returns { entity, label } where label is the friendly name.

  _washWiseInstances() {
    const states = this.hass?.states ?? {};
    const out = [];
    for (const [id, state] of Object.entries(states)) {
      if (!id.startsWith("binary_sensor.")) continue;
      if (!/_can_wash$/.test(id)) continue;
      const attrs = state?.attributes ?? {};
      // Must have forecast_summary or score to confirm it's a WashWise entity.
      if (!Array.isArray(attrs.forecast_summary) && attrs.score === undefined) continue;
      out.push({
        entity: id,
        label: attrs.friendly_name || id,
      });
    }
    out.sort((a, b) => a.label.localeCompare(b.label));
    return out;
  }

  render() {
    if (!this._config) return html``;
    const cfg = this._config;
    const instances = this._washWiseInstances();
    const currentEntity = cfg.entity || "";
    const currentInList = instances.some((i) => i.entity === currentEntity);

    return html`
      <div class="form">
        <div class="group-title">Source</div>

        <div class="field">
          <label for="ww-entity">WashWise configuration (required)</label>
          ${instances.length === 0
            ? html`<div class="empty">
                No WashWise entities found. Add the WashWise integration first
                (Settings → Devices &amp; Services → Add Integration → WashWise).
              </div>`
            : html`<select
                id="ww-entity"
                .value=${currentEntity}
                @change=${(e) => this._set("entity", e.target.value)}
              >
                <option value="" ?selected=${!currentEntity}>— pick a WashWise configuration —</option>
                ${instances.map(
                  (i) => html`<option value=${i.entity} ?selected=${currentEntity === i.entity}>
                    ${i.label}
                  </option>`
                )}
                ${currentEntity && !currentInList
                  ? html`<option value=${currentEntity} selected>${currentEntity}</option>`
                  : nothing}
              </select>`}
          <span class="helper">
            Select the WashWise configuration to display. Each configuration entry
            appears as its own option.
          </span>
        </div>

        <div class="field">
          <label for="ww-title">Title (optional)</label>
          <input
            id="ww-title"
            type="text"
            .value=${cfg.name ?? ""}
            placeholder="Defaults to entity friendly name"
            @input=${(e) => this._set("name", e.target.value || undefined)}
          />
          <span class="helper">Optional override for the card header title.</span>
        </div>

        <div class="group-title">Appearance</div>

        <div class="field">
          <label for="ww-mode">Card mode</label>
          <select
            id="ww-mode"
            .value=${cfg.mode ?? "wash"}
            @change=${(e) => this._set("mode", e.target.value)}
          >
            <option value="wash" ?selected=${(cfg.mode ?? "wash") === "wash"}>Wash advisor</option>
            <option value="irrigation" ?selected=${(cfg.mode ?? "wash") === "irrigation"}>Garden irrigation</option>
          </select>
          <span class="helper">
            Irrigation mode relabels the verdict badge and shows rain gauge data when available.
          </span>
        </div>

        <div class="field">
          <label for="ww-verdict-source">Verdict source</label>
          <select
            id="ww-verdict-source"
            .value=${cfg.verdict_source ?? "can_wash"}
            @change=${(e) => this._set("verdict_source", e.target.value)}
          >
            <option value="can_wash" ?selected=${(cfg.verdict_source ?? "can_wash") === "can_wash"}>Can wash (weather only)</option>
            <option value="should_wash" ?selected=${(cfg.verdict_source ?? "can_wash") === "should_wash"}>Should wash (weather + timing)</option>
          </select>
          <span class="helper">
            Should wash shows a three-way badge: Wash now, Not yet (washed recently), or No (weather blocks it). Ignored in irrigation mode.
          </span>
        </div>

        <div class="field">
          <label for="ww-theme">Theme</label>
          <select
            id="ww-theme"
            .value=${cfg.theme ?? "auto"}
            @change=${(e) => this._set("theme", e.target.value)}
          >
            <option value="auto" ?selected=${(cfg.theme ?? "auto") === "auto"}>
              Auto (follow Home Assistant)
            </option>
            <option value="light" ?selected=${cfg.theme === "light"}>Light</option>
            <option value="dark" ?selected=${cfg.theme === "dark"}>Dark</option>
          </select>
          <span class="helper">
            Auto matches the active HA theme; pick light or dark to lock the card.
          </span>
        </div>

        <div class="field">
          <label for="ww-accent">Accent colour</label>
          <input
            id="ww-accent"
            type="color"
            .value=${cfg.accent_color ?? "#2e7d32"}
            @input=${(e) => this._set("accent_color", e.target.value)}
          />
          <span class="helper">
            Used for the positive verdict badge and score gauge fill.
          </span>
        </div>

        <div class="field">
          <label for="ww-bad">Bad colour</label>
          <input
            id="ww-bad"
            type="color"
            .value=${cfg.bad_color ?? "#c62828"}
            @input=${(e) => this._set("bad_color", e.target.value)}
          />
          <span class="helper">
            Used for the negative verdict badge and blocking forecast days.
          </span>
        </div>

        <div class="group-title">Sections</div>

        ${this._renderToggle("show_score_gauge", "Show score gauge",
          "Display the 0–100 score as a horizontal bar.", true)}
        ${this._renderToggle("show_reason", "Show reason",
          "Display the human-readable reason behind the current verdict.", true)}
        ${this._renderToggle("show_last_washed", "Show last washed",
          "Show how long ago the surface was last marked washed (e.g. \"3 days ago\"), below the reason. Hidden until the first wash is recorded.", false)}
        ${this._renderToggle("show_forecast_strip", "Show forecast strip",
          "Display per-day forecast tiles below the verdict.", true)}
        ${this._renderToggle("show_diagnostics", "Show diagnostics",
          "Append a diagnostics block (provider, totals, temperatures, etc.).", true)}
        ${this._renderToggle("diagnostics_open", "Diagnostics open by default",
          "When enabled, the diagnostics section starts expanded. Otherwise it starts collapsed.", false)}
        ${this._renderToggle("compact_mode", "Compact mode",
          "Tighten paddings and typography to fit denser dashboards.", false)}
        ${this._renderToggle("show_actions", "Show action buttons",
          "Append tappable Mark washed / Snooze / Clear snooze buttons wired to the WashWise services.", false)}
      </div>
    `;
  }

  _renderToggle(key, label, helper, fallback) {
    const current = this._config?.[key] ?? fallback;
    const id = `ww-${String(key)}`;
    return html`
      <div class="field row">
        <div>
          <label for=${id}>${label}</label>
          <span class="helper">${helper}</span>
        </div>
        <input
          id=${id}
          type="checkbox"
          .checked=${current === true}
          @change=${(e) => this._set(key, e.target.checked)}
        />
      </div>
    `;
  }

  _set(key, value) {
    if (!this._config) return;
    const next = { ...this._config };
    if (value === undefined || value === "" || value === null) {
      delete next[key];
    } else {
      next[key] = value;
    }
    this._config = next;
    this.dispatchEvent(
      new CustomEvent("config-changed", {
        detail: { config: next },
        bubbles: true,
        composed: true,
      })
    );
  }
}

customElements.define("washwise-card-editor", WashWiseCardEditor);
