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
    white-space: nowrap;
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

// ── i18n ────────────────────────────────────────────────────────────────────
// Card-only text lives in I18N (one dictionary per HA language tag). Text the
// backend already translates (reason, worst-condition and weather-condition
// names) is read from hass.localize so the card matches the entities; the
// reason_* / cond_* keys below are only the fallback while those backend
// translations are still loading.
// <i18n:begin>
const I18N = {
  "en": {
    "card_not_configured": "Card not configured.",
    "entity_not_found": "Entity {entity} not found.",
    "unknown": "Unknown",
    "badge_ok": "OK",
    "badge_no": "No",
    "badge_irrigate": "Irrigate",
    "badge_skip": "Skip",
    "badge_snoozed": "Snoozed",
    "badge_wash_now": "Wash now",
    "badge_not_yet": "Not yet",
    "lbl_reason": "Reason:",
    "lbl_resumes": "Resumes:",
    "lbl_last_washed": "Last washed:",
    "lbl_measured_rain": "Measured rain:",
    "lbl_irrigation": "Irrigation:",
    "washed_too_recently": "Washed too recently",
    "weather_washed_recently": "{weather} · washed recently",
    "rain_threshold_suffix": "/ {value} threshold",
    "suppressed": "Suppressed",
    "irr_clear": "No rain forecast — irrigate",
    "irr_rain": "Rain in forecast — skip",
    "irr_freeze": "Freeze risk — skip",
    "irr_snow": "Snow in forecast — skip",
    "irr_bad_condition": "Bad weather — skip",
    "irr_bad_current_condition": "Bad current weather — skip",
    "irr_raining_now": "Raining now — skip",
    "irr_wind": "High wind — skip",
    "irr_gauge": "Measured rain above threshold — skip",
    "diagnostics": "Diagnostics",
    "diag_reason": "Reason",
    "diag_score": "Score",
    "diag_days_until": "Days until wash",
    "today": "Today",
    "diag_days_analyzed": "Days analyzed",
    "diag_hours_analyzed": "Hours analyzed",
    "diag_blocking_days": "Blocking days",
    "diag_min_days": "Min days between washes",
    "diag_days_since": "Days since last wash",
    "diag_total_precip": "Total precip",
    "diag_max_wind": "Max wind",
    "diag_freeze_risk": "Freeze risk",
    "yes": "Yes",
    "no": "No",
    "diag_worst_condition": "Worst condition",
    "diag_temperature": "Temperature",
    "diag_weather_source": "Weather source",
    "show_entity_details": "Show entity details",
    "mark_washed": "Mark washed",
    "clear_snooze": "Clear snooze",
    "snooze": "Snooze",
    "confirm_mark_washed_named": "Mark {name} as washed now?",
    "confirm_mark_washed": "Mark as washed now?",
    "ed_source": "Source",
    "ed_entity": "WashWise configuration (required)",
    "ed_no_entities": "No WashWise entities found. Add the WashWise integration first (Settings → Devices & Services → Add Integration → WashWise).",
    "ed_pick_entity": "— pick a WashWise configuration —",
    "ed_entity_helper": "Select the WashWise configuration to display. Each configuration entry appears as its own option.",
    "ed_title": "Title (optional)",
    "ed_title_placeholder": "Defaults to entity friendly name",
    "ed_title_helper": "Optional override for the card header title.",
    "ed_appearance": "Appearance",
    "ed_mode": "Card mode",
    "ed_mode_wash": "Wash advisor",
    "ed_mode_irrigation": "Garden irrigation",
    "ed_mode_helper": "Irrigation mode relabels the verdict badge and shows rain gauge data when available.",
    "ed_verdict_source": "Verdict source",
    "ed_vs_can_wash": "Can wash (weather only)",
    "ed_vs_should_wash": "Should wash (weather + timing)",
    "ed_verdict_source_helper": "Should wash shows a three-way badge: Wash now, Not yet (washed recently), or No (weather blocks it). Ignored in irrigation mode.",
    "ed_theme": "Theme",
    "ed_theme_auto": "Auto (follow Home Assistant)",
    "ed_theme_light": "Light",
    "ed_theme_dark": "Dark",
    "ed_theme_helper": "Auto matches the active HA theme; pick light or dark to lock the card.",
    "ed_accent": "Accent colour",
    "ed_accent_helper": "Used for the positive verdict badge and score gauge fill.",
    "ed_bad": "Bad colour",
    "ed_bad_helper": "Used for the negative verdict badge and blocking forecast days.",
    "ed_sections": "Sections",
    "ed_show_score_gauge": "Show score gauge",
    "ed_show_score_gauge_helper": "Display the 0–100 score as a horizontal bar.",
    "ed_show_reason": "Show reason",
    "ed_show_reason_helper": "Display the human-readable reason behind the current verdict.",
    "ed_show_last_washed": "Show last washed",
    "ed_show_last_washed_helper": "Show how long ago the surface was last marked washed (e.g. \"3 days ago\"), below the reason. Hidden until the first wash is recorded.",
    "ed_show_forecast_strip": "Show forecast strip",
    "ed_show_forecast_strip_helper": "Display per-day forecast tiles below the verdict.",
    "ed_show_diagnostics": "Show diagnostics",
    "ed_show_diagnostics_helper": "Append a diagnostics block (provider, totals, temperatures, etc.).",
    "ed_diagnostics_open": "Diagnostics open by default",
    "ed_diagnostics_open_helper": "When enabled, the diagnostics section starts expanded. Otherwise it starts collapsed.",
    "ed_compact_mode": "Compact mode",
    "ed_compact_mode_helper": "Tighten paddings and typography to fit denser dashboards.",
    "ed_show_actions": "Show action buttons",
    "ed_show_actions_helper": "Append tappable Mark washed / Snooze / Clear snooze buttons wired to the WashWise services.",
    "reason_clear": "Clear",
    "reason_rain": "Rain",
    "reason_freeze": "Freeze",
    "reason_snow": "Snow",
    "reason_wind": "Wind",
    "reason_bad_condition": "Bad weather",
    "reason_bad_current_condition": "Bad current weather",
    "reason_raining_now": "Raining now — natural cleaning",
    "reason_no_data": "No forecast data",
    "reason_snoozed": "Snoozed",
    "reason_unavailable": "Unavailable",
    "entity_can_wash": "Can wash",
  },
  "bg": {
    "card_not_configured": "Картата не е конфигурирана.",
    "entity_not_found": "Обектът {entity} не е намерен.",
    "unknown": "Неизвестно",
    "badge_ok": "ОК",
    "badge_no": "Не",
    "badge_irrigate": "Напоявайте",
    "badge_skip": "Пропуснете",
    "badge_snoozed": "Отложено",
    "badge_wash_now": "Перете сега",
    "badge_not_yet": "Още не",
    "lbl_reason": "Причина:",
    "lbl_resumes": "Възобновява се:",
    "lbl_last_washed": "Последно пране:",
    "lbl_measured_rain": "Измерени валежи:",
    "lbl_irrigation": "Напояване:",
    "washed_too_recently": "Прано твърде наскоро",
    "weather_washed_recently": "{weather} · прано наскоро",
    "rain_threshold_suffix": "/ праг {value}",
    "suppressed": "Потиснато",
    "irr_clear": "Без прогнозен дъжд — напоявайте",
    "irr_rain": "Очаква се дъжд — пропуснете",
    "irr_freeze": "Риск от замръзване — пропуснете",
    "irr_snow": "Очаква се сняг — пропуснете",
    "irr_bad_condition": "Лошо време — пропуснете",
    "irr_bad_current_condition": "Лошо текущо време — пропуснете",
    "irr_raining_now": "Вали дъжд — пропуснете",
    "irr_wind": "Силен вятър — пропуснете",
    "irr_gauge": "Измерени валежи над прага — пропуснете",
    "diagnostics": "Диагностика",
    "diag_reason": "Причина",
    "diag_score": "Оценка",
    "diag_days_until": "Дни до възможно пране",
    "today": "Днес",
    "diag_days_analyzed": "Анализирани дни",
    "diag_hours_analyzed": "Анализирани часове",
    "diag_blocking_days": "Блокиращи дни",
    "diag_min_days": "Мин. дни между пранията",
    "diag_days_since": "Дни от последното пране",
    "diag_total_precip": "Общо валежи",
    "diag_max_wind": "Макс. вятър",
    "diag_freeze_risk": "Риск от замръзване",
    "yes": "Да",
    "no": "Не",
    "diag_worst_condition": "Най-тежко условие",
    "diag_temperature": "Температура",
    "diag_weather_source": "Метеорологичен източник",
    "show_entity_details": "Показване на подробности за обекта",
    "mark_washed": "Маркиране като измито",
    "clear_snooze": "Изчистване на отлагането",
    "snooze": "Отлагане",
    "confirm_mark_washed_named": "Да се маркира ли {name} като измито сега?",
    "confirm_mark_washed": "Да се маркира ли като измито сега?",
    "ed_source": "Източник",
    "ed_entity": "Конфигурация на WashWise (задължително)",
    "ed_no_entities": "Не са намерени обекти на WashWise. Първо добавете интеграцията WashWise (Настройки → Устройства & услуги → Добавяне на интеграция → WashWise).",
    "ed_pick_entity": "— изберете конфигурация на WashWise —",
    "ed_entity_helper": "Изберете конфигурацията на WashWise, която да се показва. Всеки запис на конфигурация се появява като отделна опция.",
    "ed_title": "Заглавие (по избор)",
    "ed_title_placeholder": "По подразбиране е приятелското наименование на обекта",
    "ed_title_helper": "Незадължително заместване на заглавието в горната част на картата.",
    "ed_appearance": "Външен вид",
    "ed_mode": "Режим на картата",
    "ed_mode_wash": "Съветник за пране",
    "ed_mode_irrigation": "Градинско напояване",
    "ed_mode_helper": "Режимът на напояване променя надписа на значката с решението и показва данни от дъждомера, когато са налични.",
    "ed_verdict_source": "Източник на решението",
    "ed_vs_can_wash": "Може да се пере (само времето)",
    "ed_vs_should_wash": "Трябва да се пере (време + момент)",
    "ed_verdict_source_helper": "„Трябва да се пере“ показва значка с три състояния: Перете сега, Още не (прано наскоро) или Не (времето го блокира). Игнорира се в режим на напояване.",
    "ed_theme": "Тема",
    "ed_theme_auto": "Автоматична (според Home Assistant)",
    "ed_theme_light": "Светла",
    "ed_theme_dark": "Тъмна",
    "ed_theme_helper": "Автоматичната следва активната тема на HA; изберете светла или тъмна, за да заключите картата.",
    "ed_accent": "Акцентен цвят",
    "ed_accent_helper": "Използва се за значката с положително решение и запълването на скалата за оценка.",
    "ed_bad": "Цвят за отрицателно",
    "ed_bad_helper": "Използва се за значката с отрицателно решение и за блокиращите прогнозни дни.",
    "ed_sections": "Секции",
    "ed_show_score_gauge": "Показване на скалата за оценка",
    "ed_show_score_gauge_helper": "Показва оценката 0–100 като хоризонтална лента.",
    "ed_show_reason": "Показване на причината",
    "ed_show_reason_helper": "Показва разбираемата причина зад текущото решение.",
    "ed_show_last_washed": "Показване на последното пране",
    "ed_show_last_washed_helper": "Показва преди колко време повърхността е била маркирана като измита (напр. „преди 3 дни“), под причината. Скрито, докато не бъде записано първо пране.",
    "ed_show_forecast_strip": "Показване на лентата с прогнозата",
    "ed_show_forecast_strip_helper": "Показва плочки с прогноза за всеки ден под решението.",
    "ed_show_diagnostics": "Показване на диагностика",
    "ed_show_diagnostics_helper": "Добавя блок с диагностика (доставчик, суми, температури и др.).",
    "ed_diagnostics_open": "Диагностиката е отворена по подразбиране",
    "ed_diagnostics_open_helper": "Когато е включено, секцията с диагностика започва разгъната. Иначе започва свита.",
    "ed_compact_mode": "Компактен режим",
    "ed_compact_mode_helper": "Намалява отстъпите и типографията, за да паснат на по-гъсти табла.",
    "ed_show_actions": "Показване на бутоните за действия",
    "ed_show_actions_helper": "Добавя бутони за докосване „Маркиране като измито“ / „Отлагане“ / „Изчистване на отлагането“, свързани с услугите на WashWise.",
    "reason_clear": "Ясно",
    "reason_rain": "Дъжд",
    "reason_freeze": "Замръзване",
    "reason_snow": "Сняг",
    "reason_wind": "Вятър",
    "reason_bad_condition": "Лошо време",
    "reason_bad_current_condition": "Лошо текущо време",
    "reason_raining_now": "Вали дъжд — естествено почистване",
    "reason_no_data": "Няма данни от прогнозата",
    "reason_snoozed": "Отложено",
    "reason_unavailable": "Недостъпно",
    "entity_can_wash": "Може да се пере",
  },
  "ca": {
    "card_not_configured": "La targeta no està configurada.",
    "entity_not_found": "No s'ha trobat l'entitat {entity}.",
    "unknown": "Desconegut",
    "badge_ok": "OK",
    "badge_no": "No",
    "badge_irrigate": "Rega",
    "badge_skip": "Omet",
    "badge_snoozed": "Ajornat",
    "badge_wash_now": "Renta ara",
    "badge_not_yet": "Encara no",
    "lbl_reason": "Motiu:",
    "lbl_resumes": "Es reprèn:",
    "lbl_last_washed": "Últim rentat:",
    "lbl_measured_rain": "Pluja mesurada:",
    "lbl_irrigation": "Reg:",
    "washed_too_recently": "Rentat fa massa poc",
    "weather_washed_recently": "{weather} · rentat fa poc",
    "rain_threshold_suffix": "/ llindar de {value}",
    "suppressed": "Suprimit",
    "irr_clear": "Sense pluja prevista — rega",
    "irr_rain": "Pluja prevista — omet",
    "irr_freeze": "Risc de gelada — omet",
    "irr_snow": "Neu prevista — omet",
    "irr_bad_condition": "Mal temps — omet",
    "irr_bad_current_condition": "Mal temps actual — omet",
    "irr_raining_now": "Plou ara — omet",
    "irr_wind": "Vent fort — omet",
    "irr_gauge": "Pluja mesurada per sobre del llindar — omet",
    "diagnostics": "Diagnòstic",
    "diag_reason": "Motiu",
    "diag_score": "Puntuació",
    "diag_days_until": "Dies fins al proper rentat possible",
    "today": "Avui",
    "diag_days_analyzed": "Dies analitzats",
    "diag_hours_analyzed": "Hores analitzades",
    "diag_blocking_days": "Dies bloquejants",
    "diag_min_days": "Mín. dies entre rentats",
    "diag_days_since": "Dies des de l'últim rentat",
    "diag_total_precip": "Precipitació total",
    "diag_max_wind": "Vent màxim",
    "diag_freeze_risk": "Risc de gelada",
    "yes": "Sí",
    "no": "No",
    "diag_worst_condition": "Pitjor condició",
    "diag_temperature": "Temperatura",
    "diag_weather_source": "Font meteorològica",
    "show_entity_details": "Mostra els detalls de l'entitat",
    "mark_washed": "Marca com a rentat",
    "clear_snooze": "Cancel·la l'ajornament",
    "snooze": "Ajorna",
    "confirm_mark_washed_named": "Voleu marcar {name} com a rentat ara?",
    "confirm_mark_washed": "Voleu marcar-ho com a rentat ara?",
    "ed_source": "Font",
    "ed_entity": "Configuració de WashWise (obligatori)",
    "ed_no_entities": "No s'ha trobat cap entitat de WashWise. Afegiu primer la integració WashWise (Configuració → Dispositius i serveis → Afegeix integració → WashWise).",
    "ed_pick_entity": "— trieu una configuració de WashWise —",
    "ed_entity_helper": "Seleccioneu la configuració de WashWise que es mostrarà. Cada entrada de configuració apareix com una opció pròpia.",
    "ed_title": "Títol (opcional)",
    "ed_title_placeholder": "Per defecte, el nom descriptiu de l'entitat",
    "ed_title_helper": "Substitució opcional del títol de la capçalera de la targeta.",
    "ed_appearance": "Aparença",
    "ed_mode": "Mode de la targeta",
    "ed_mode_wash": "Assessor de rentat",
    "ed_mode_irrigation": "Reg de jardí",
    "ed_mode_helper": "El mode de reg canvia l'etiqueta de la insígnia del veredicte i mostra les dades del pluviòmetre quan estan disponibles.",
    "ed_verdict_source": "Origen del veredicte",
    "ed_vs_can_wash": "Es pot rentar (només meteorologia)",
    "ed_vs_should_wash": "Cal rentar (meteorologia + moment)",
    "ed_verdict_source_helper": "«Cal rentar» mostra una insígnia de tres estats: Renta ara, Encara no (rentat fa poc) o No (la meteorologia ho impedeix). S'ignora en mode de reg.",
    "ed_theme": "Tema",
    "ed_theme_auto": "Automàtic (segueix Home Assistant)",
    "ed_theme_light": "Clar",
    "ed_theme_dark": "Fosc",
    "ed_theme_helper": "Automàtic segueix el tema actiu d'HA; trieu clar o fosc per fixar la targeta.",
    "ed_accent": "Color d'accent",
    "ed_accent_helper": "S'utilitza per a la insígnia de veredicte positiu i l'emplenament de l'indicador de puntuació.",
    "ed_bad": "Color negatiu",
    "ed_bad_helper": "S'utilitza per a la insígnia de veredicte negatiu i els dies de previsió bloquejants.",
    "ed_sections": "Seccions",
    "ed_show_score_gauge": "Mostra l'indicador de puntuació",
    "ed_show_score_gauge_helper": "Mostra la puntuació de 0–100 com a barra horitzontal.",
    "ed_show_reason": "Mostra el motiu",
    "ed_show_reason_helper": "Mostra el motiu comprensible del veredicte actual.",
    "ed_show_last_washed": "Mostra l'últim rentat",
    "ed_show_last_washed_helper": "Mostra fa quant es va marcar la superfície com a rentada per última vegada (p. ex. «fa 3 dies»), sota el motiu. Amagat fins que es registri el primer rentat.",
    "ed_show_forecast_strip": "Mostra la tira de previsió",
    "ed_show_forecast_strip_helper": "Mostra rajoles de previsió per dia sota el veredicte.",
    "ed_show_diagnostics": "Mostra el diagnòstic",
    "ed_show_diagnostics_helper": "Afegeix un bloc de diagnòstic (proveïdor, totals, temperatures, etc.).",
    "ed_diagnostics_open": "Diagnòstic obert per defecte",
    "ed_diagnostics_open_helper": "Si està activat, la secció de diagnòstic comença desplegada. Si no, comença plegada.",
    "ed_compact_mode": "Mode compacte",
    "ed_compact_mode_helper": "Redueix els marges i la tipografia per adaptar-se a taulers més densos.",
    "ed_show_actions": "Mostra els botons d'acció",
    "ed_show_actions_helper": "Afegeix botons tàctils Marca com a rentat / Ajorna / Cancel·la l'ajornament connectats als serveis de WashWise.",
    "reason_clear": "Sense incidències",
    "reason_rain": "Pluja",
    "reason_freeze": "Gelada",
    "reason_snow": "Neu",
    "reason_wind": "Vent",
    "reason_bad_condition": "Mal temps",
    "reason_bad_current_condition": "Mal temps actual",
    "reason_raining_now": "Plou ara — neteja natural",
    "reason_no_data": "Sense dades de previsió",
    "reason_snoozed": "Ajornat",
    "reason_unavailable": "No disponible",
    "entity_can_wash": "Es pot rentar",
  },
  "cs": {
    "card_not_configured": "Karta není nakonfigurována.",
    "entity_not_found": "Entita {entity} nebyla nalezena.",
    "unknown": "Neznámé",
    "badge_ok": "OK",
    "badge_no": "Ne",
    "badge_irrigate": "Zavlažit",
    "badge_skip": "Přeskočit",
    "badge_snoozed": "Odloženo",
    "badge_wash_now": "Myjte nyní",
    "badge_not_yet": "Zatím ne",
    "lbl_reason": "Důvod:",
    "lbl_resumes": "Pokračuje:",
    "lbl_last_washed": "Naposledy umyto:",
    "lbl_measured_rain": "Naměřené srážky:",
    "lbl_irrigation": "Závlaha:",
    "washed_too_recently": "Umyto příliš nedávno",
    "weather_washed_recently": "{weather} · nedávno myto",
    "rain_threshold_suffix": "/ práh {value}",
    "suppressed": "Potlačeno",
    "irr_clear": "Žádný déšť v předpovědi — zavlažit",
    "irr_rain": "Očekává se déšť — přeskočit",
    "irr_freeze": "Riziko mrazu — přeskočit",
    "irr_snow": "Očekává se sníh — přeskočit",
    "irr_bad_condition": "Špatné počasí — přeskočit",
    "irr_bad_current_condition": "Špatné aktuální počasí — přeskočit",
    "irr_raining_now": "Právě prší — přeskočit",
    "irr_wind": "Silný vítr — přeskočit",
    "irr_gauge": "Naměřené srážky nad prahem — přeskočit",
    "diagnostics": "Diagnostika",
    "diag_reason": "Důvod",
    "diag_score": "Skóre",
    "diag_days_until": "Dní do možného mytí",
    "today": "Dnes",
    "diag_days_analyzed": "Analyzované dny",
    "diag_hours_analyzed": "Analyzované hodiny",
    "diag_blocking_days": "Blokující dny",
    "diag_min_days": "Min. dní mezi mytími",
    "diag_days_since": "Dní od posledního mytí",
    "diag_total_precip": "Srážky celkem",
    "diag_max_wind": "Max. vítr",
    "diag_freeze_risk": "Riziko mrazu",
    "yes": "Ano",
    "no": "Ne",
    "diag_worst_condition": "Nejhorší podmínka",
    "diag_temperature": "Teplota",
    "diag_weather_source": "Zdroj počasí",
    "show_entity_details": "Zobrazit podrobnosti entity",
    "mark_washed": "Označit jako umyté",
    "clear_snooze": "Zrušit odložení",
    "snooze": "Odložit",
    "confirm_mark_washed_named": "Označit {name} nyní jako umyté?",
    "confirm_mark_washed": "Označit nyní jako umyté?",
    "ed_source": "Zdroj",
    "ed_entity": "Konfigurace WashWise (povinné)",
    "ed_no_entities": "Nebyly nalezeny žádné entity WashWise. Nejprve přidejte integraci WashWise (Nastavení → Zařízení a služby → Přidat integraci → WashWise).",
    "ed_pick_entity": "— vyberte konfiguraci WashWise —",
    "ed_entity_helper": "Vyberte konfiguraci WashWise, která se má zobrazit. Každý konfigurační záznam se zobrazí jako samostatná volba.",
    "ed_title": "Název (volitelné)",
    "ed_title_placeholder": "Výchozí je popisný název entity",
    "ed_title_helper": "Volitelné přepsání názvu v záhlaví karty.",
    "ed_appearance": "Vzhled",
    "ed_mode": "Režim karty",
    "ed_mode_wash": "Rádce mytí",
    "ed_mode_irrigation": "Zahradní závlaha",
    "ed_mode_helper": "Režim závlahy změní popisek odznaku verdiktu a zobrazí data ze srážkoměru, pokud jsou k dispozici.",
    "ed_verdict_source": "Zdroj verdiktu",
    "ed_vs_can_wash": "Lze mýt (pouze počasí)",
    "ed_vs_should_wash": "Doporučeno mýt (počasí + načasování)",
    "ed_verdict_source_helper": "„Doporučeno mýt“ zobrazuje třístavový odznak: Myjte nyní, Zatím ne (nedávno myto) nebo Ne (počasí to blokuje). V režimu závlahy se ignoruje.",
    "ed_theme": "Motiv",
    "ed_theme_auto": "Automaticky (podle Home Assistant)",
    "ed_theme_light": "Světlý",
    "ed_theme_dark": "Tmavý",
    "ed_theme_helper": "Automaticky odpovídá aktivnímu motivu HA; vyberte světlý nebo tmavý pro pevné nastavení karty.",
    "ed_accent": "Barva zvýraznění",
    "ed_accent_helper": "Používá se pro odznak kladného verdiktu a výplň ukazatele skóre.",
    "ed_bad": "Barva negativního stavu",
    "ed_bad_helper": "Používá se pro odznak záporného verdiktu a blokující dny předpovědi.",
    "ed_sections": "Sekce",
    "ed_show_score_gauge": "Zobrazit ukazatel skóre",
    "ed_show_score_gauge_helper": "Zobrazí skóre 0–100 jako vodorovný pruh.",
    "ed_show_reason": "Zobrazit důvod",
    "ed_show_reason_helper": "Zobrazí srozumitelný důvod aktuálního verdiktu.",
    "ed_show_last_washed": "Zobrazit naposledy umyto",
    "ed_show_last_washed_helper": "Zobrazí, jak dávno byl povrch naposledy označen jako umytý (např. „před 3 dny“), pod důvodem. Skryto, dokud není zaznamenáno první mytí.",
    "ed_show_forecast_strip": "Zobrazit pruh předpovědi",
    "ed_show_forecast_strip_helper": "Zobrazí dlaždice předpovědi pro jednotlivé dny pod verdiktem.",
    "ed_show_diagnostics": "Zobrazit diagnostiku",
    "ed_show_diagnostics_helper": "Přidá blok diagnostiky (zdroj, součty, teploty atd.).",
    "ed_diagnostics_open": "Diagnostika ve výchozím stavu otevřená",
    "ed_diagnostics_open_helper": "Po zapnutí je sekce diagnostiky rozbalená. Jinak je sbalená.",
    "ed_compact_mode": "Kompaktní režim",
    "ed_compact_mode_helper": "Zmenší okraje a typografii pro hustší přehledy.",
    "ed_show_actions": "Zobrazit akční tlačítka",
    "ed_show_actions_helper": "Přidá klepnutelná tlačítka Označit jako umyté / Odložit / Zrušit odložení propojená se službami WashWise.",
    "reason_clear": "Jasno",
    "reason_rain": "Déšť",
    "reason_freeze": "Mráz",
    "reason_snow": "Sníh",
    "reason_wind": "Vítr",
    "reason_bad_condition": "Špatné počasí",
    "reason_bad_current_condition": "Špatné aktuální počasí",
    "reason_raining_now": "Právě prší — přirozené čištění",
    "reason_no_data": "Žádná data předpovědi",
    "reason_snoozed": "Odloženo",
    "reason_unavailable": "Nedostupné",
    "entity_can_wash": "Lze mýt",
  },
  "da": {
    "card_not_configured": "Kortet er ikke konfigureret.",
    "entity_not_found": "Entiteten {entity} blev ikke fundet.",
    "unknown": "Ukendt",
    "badge_ok": "OK",
    "badge_no": "Nej",
    "badge_irrigate": "Vand",
    "badge_skip": "Spring over",
    "badge_snoozed": "Udsat",
    "badge_wash_now": "Vask nu",
    "badge_not_yet": "Ikke endnu",
    "lbl_reason": "Årsag:",
    "lbl_resumes": "Genoptages:",
    "lbl_last_washed": "Sidst vasket:",
    "lbl_measured_rain": "Målt nedbør:",
    "lbl_irrigation": "Vanding:",
    "washed_too_recently": "Vasket for kort tid siden",
    "weather_washed_recently": "{weather} · vasket for nylig",
    "rain_threshold_suffix": "/ tærskel {value}",
    "suppressed": "Undertrykt",
    "irr_clear": "Ingen regn i vente — vand",
    "irr_rain": "Regn i vente — spring over",
    "irr_freeze": "Frostrisiko — spring over",
    "irr_snow": "Sne i vente — spring over",
    "irr_bad_condition": "Dårligt vejr — spring over",
    "irr_bad_current_condition": "Dårligt aktuelt vejr — spring over",
    "irr_raining_now": "Det regner nu — spring over",
    "irr_wind": "Kraftig vind — spring over",
    "irr_gauge": "Målt nedbør over tærsklen — spring over",
    "diagnostics": "Diagnostik",
    "diag_reason": "Årsag",
    "diag_score": "Score",
    "diag_days_until": "Dage til mulig vask",
    "today": "I dag",
    "diag_days_analyzed": "Analyserede dage",
    "diag_hours_analyzed": "Analyserede timer",
    "diag_blocking_days": "Blokerende dage",
    "diag_min_days": "Min. dage mellem vask",
    "diag_days_since": "Dage siden sidste vask",
    "diag_total_precip": "Samlet nedbør",
    "diag_max_wind": "Maks. vind",
    "diag_freeze_risk": "Frostrisiko",
    "yes": "Ja",
    "no": "Nej",
    "diag_worst_condition": "Værste vejrforhold",
    "diag_temperature": "Temperatur",
    "diag_weather_source": "Vejrkilde",
    "show_entity_details": "Vis entitetsdetaljer",
    "mark_washed": "Markér som vasket",
    "clear_snooze": "Annuller udsættelse",
    "snooze": "Udsæt",
    "confirm_mark_washed_named": "Markér {name} som vasket nu?",
    "confirm_mark_washed": "Markér som vasket nu?",
    "ed_source": "Kilde",
    "ed_entity": "WashWise-konfiguration (påkrævet)",
    "ed_no_entities": "Ingen WashWise-entiteter fundet. Tilføj først WashWise-integrationen (Indstillinger → Enheder & tjenester → Tilføj integration → WashWise).",
    "ed_pick_entity": "— vælg en WashWise-konfiguration —",
    "ed_entity_helper": "Vælg den WashWise-konfiguration, der skal vises. Hver konfigurationspost vises som sin egen mulighed.",
    "ed_title": "Titel (valgfri)",
    "ed_title_placeholder": "Standard er entitetens visningsnavn",
    "ed_title_helper": "Valgfri tilsidesættelse af kortets overskrift.",
    "ed_appearance": "Udseende",
    "ed_mode": "Korttilstand",
    "ed_mode_wash": "Vaskeassistent",
    "ed_mode_irrigation": "Havevanding",
    "ed_mode_helper": "Vandingstilstand ændrer etiketten på vurderingsmærket og viser regnmålerdata, når de er tilgængelige.",
    "ed_verdict_source": "Vurderingskilde",
    "ed_vs_can_wash": "Kan vaske (kun vejret)",
    "ed_vs_should_wash": "Bør vaske (vejr + timing)",
    "ed_verdict_source_helper": "„Bør vaske“ viser et tredelt mærke: Vask nu, Ikke endnu (vasket for nylig) eller Nej (vejret blokerer). Ignoreres i vandingstilstand.",
    "ed_theme": "Tema",
    "ed_theme_auto": "Automatisk (følg Home Assistant)",
    "ed_theme_light": "Lyst",
    "ed_theme_dark": "Mørkt",
    "ed_theme_helper": "Automatisk følger det aktive HA-tema; vælg lyst eller mørkt for at låse kortet.",
    "ed_accent": "Accentfarve",
    "ed_accent_helper": "Bruges til det positive vurderingsmærke og udfyldningen af scoremåleren.",
    "ed_bad": "Farve for negativt",
    "ed_bad_helper": "Bruges til det negative vurderingsmærke og blokerende prognosedage.",
    "ed_sections": "Sektioner",
    "ed_show_score_gauge": "Vis scoremåler",
    "ed_show_score_gauge_helper": "Viser scoren 0–100 som en vandret bjælke.",
    "ed_show_reason": "Vis årsag",
    "ed_show_reason_helper": "Viser den letforståelige årsag bag den aktuelle vurdering.",
    "ed_show_last_washed": "Vis sidst vasket",
    "ed_show_last_washed_helper": "Viser, hvor længe siden overfladen sidst blev markeret som vasket (f.eks. „for 3 dage siden“), under årsagen. Skjult, indtil den første vask er registreret.",
    "ed_show_forecast_strip": "Vis prognosestribe",
    "ed_show_forecast_strip_helper": "Viser prognosefliser for hver dag under vurderingen.",
    "ed_show_diagnostics": "Vis diagnostik",
    "ed_show_diagnostics_helper": "Tilføjer en diagnostikblok (udbyder, totaler, temperaturer osv.).",
    "ed_diagnostics_open": "Diagnostik åben som standard",
    "ed_diagnostics_open_helper": "Når aktiveret, starter diagnostiksektionen udvidet. Ellers starter den sammenklappet.",
    "ed_compact_mode": "Kompakt tilstand",
    "ed_compact_mode_helper": "Strammer afstande og typografi, så kortet passer til tættere dashboards.",
    "ed_show_actions": "Vis handlingsknapper",
    "ed_show_actions_helper": "Tilføjer knapper, der kan trykkes på: Markér som vasket / Udsæt / Annuller udsættelse, koblet til WashWise-tjenesterne.",
    "reason_clear": "Klart",
    "reason_rain": "Regn",
    "reason_freeze": "Frost",
    "reason_snow": "Sne",
    "reason_wind": "Vind",
    "reason_bad_condition": "Dårligt vejr",
    "reason_bad_current_condition": "Dårligt aktuelt vejr",
    "reason_raining_now": "Det regner nu — naturlig rengøring",
    "reason_no_data": "Ingen prognosedata",
    "reason_snoozed": "Udsat",
    "reason_unavailable": "Utilgængelig",
    "entity_can_wash": "Kan vaske",
  },
  "de": {
    "card_not_configured": "Karte nicht konfiguriert.",
    "entity_not_found": "Entität {entity} nicht gefunden.",
    "unknown": "Unbekannt",
    "badge_ok": "OK",
    "badge_no": "Nein",
    "badge_irrigate": "Bewässern",
    "badge_skip": "Aussetzen",
    "badge_snoozed": "Pausiert",
    "badge_wash_now": "Jetzt waschen",
    "badge_not_yet": "Noch nicht",
    "lbl_reason": "Grund:",
    "lbl_resumes": "Weiter ab:",
    "lbl_last_washed": "Zuletzt gewaschen:",
    "lbl_measured_rain": "Gemessener Niederschlag:",
    "lbl_irrigation": "Bewässerung:",
    "washed_too_recently": "Erst kürzlich gewaschen",
    "weather_washed_recently": "{weather} · kürzlich gewaschen",
    "rain_threshold_suffix": "/ Schwelle {value}",
    "suppressed": "Unterdrückt",
    "irr_clear": "Kein Regen vorhergesagt — bewässern",
    "irr_rain": "Regen in der Vorhersage — aussetzen",
    "irr_freeze": "Frostrisiko — aussetzen",
    "irr_snow": "Schnee in der Vorhersage — aussetzen",
    "irr_bad_condition": "Schlechtes Wetter — aussetzen",
    "irr_bad_current_condition": "Aktuell schlechtes Wetter — aussetzen",
    "irr_raining_now": "Es regnet gerade — aussetzen",
    "irr_wind": "Starker Wind — aussetzen",
    "irr_gauge": "Gemessener Niederschlag über der Schwelle — aussetzen",
    "diagnostics": "Diagnose",
    "diag_reason": "Grund",
    "diag_score": "Punktzahl",
    "diag_days_until": "Tage bis zur möglichen Wäsche",
    "today": "Heute",
    "diag_days_analyzed": "Analysierte Tage",
    "diag_hours_analyzed": "Analysierte Stunden",
    "diag_blocking_days": "Blockierende Tage",
    "diag_min_days": "Mindestabstand zwischen Wäschen (Tage)",
    "diag_days_since": "Tage seit letzter Wäsche",
    "diag_total_precip": "Gesamtniederschlag",
    "diag_max_wind": "Max. Wind",
    "diag_freeze_risk": "Frostrisiko",
    "yes": "Ja",
    "no": "Nein",
    "diag_worst_condition": "Stärkste Wetterlage",
    "diag_temperature": "Temperatur",
    "diag_weather_source": "Wetterquelle",
    "show_entity_details": "Entitätsdetails anzeigen",
    "mark_washed": "Als gewaschen markieren",
    "clear_snooze": "Pause aufheben",
    "snooze": "Pausieren",
    "confirm_mark_washed_named": "{name} jetzt als gewaschen markieren?",
    "confirm_mark_washed": "Jetzt als gewaschen markieren?",
    "ed_source": "Quelle",
    "ed_entity": "WashWise-Konfiguration (erforderlich)",
    "ed_no_entities": "Keine WashWise-Entitäten gefunden. Fügen Sie zuerst die WashWise-Integration hinzu (Einstellungen → Geräte & Dienste → Integration hinzufügen → WashWise).",
    "ed_pick_entity": "— WashWise-Konfiguration auswählen —",
    "ed_entity_helper": "Wählen Sie die anzuzeigende WashWise-Konfiguration aus. Jeder Konfigurationseintrag erscheint als eigene Option.",
    "ed_title": "Titel (optional)",
    "ed_title_placeholder": "Standardmäßig der Anzeigename der Entität",
    "ed_title_helper": "Optionaler Ersatz für den Titel in der Kartenkopfzeile.",
    "ed_appearance": "Darstellung",
    "ed_mode": "Kartenmodus",
    "ed_mode_wash": "Wasch-Assistent",
    "ed_mode_irrigation": "Gartenbewässerung",
    "ed_mode_helper": "Im Bewässerungsmodus wird die Beschriftung des Bewertungs-Badges angepasst und, sofern verfügbar, werden Regenmesser-Daten angezeigt.",
    "ed_verdict_source": "Bewertungsquelle",
    "ed_vs_can_wash": "Waschen möglich (nur Wetter)",
    "ed_vs_should_wash": "Waschen empfohlen (Wetter + Zeitpunkt)",
    "ed_verdict_source_helper": "Waschen empfohlen zeigt ein Badge mit drei Zuständen: Jetzt waschen, Noch nicht (kürzlich gewaschen) oder Nein (Wetter verhindert es). Wird im Bewässerungsmodus ignoriert.",
    "ed_theme": "Design",
    "ed_theme_auto": "Automatisch (Home Assistant folgen)",
    "ed_theme_light": "Hell",
    "ed_theme_dark": "Dunkel",
    "ed_theme_helper": "Automatisch übernimmt das aktive HA-Design; wählen Sie Hell oder Dunkel, um die Karte festzulegen.",
    "ed_accent": "Akzentfarbe",
    "ed_accent_helper": "Wird für das positive Bewertungs-Badge und die Füllung der Score-Anzeige verwendet.",
    "ed_bad": "Farbe für negative Bewertung",
    "ed_bad_helper": "Wird für das negative Bewertungs-Badge und blockierende Vorhersagetage verwendet.",
    "ed_sections": "Bereiche",
    "ed_show_score_gauge": "Score-Anzeige anzeigen",
    "ed_show_score_gauge_helper": "Zeigt den Score von 0–100 als horizontalen Balken an.",
    "ed_show_reason": "Grund anzeigen",
    "ed_show_reason_helper": "Zeigt den lesbaren Grund für die aktuelle Bewertung an.",
    "ed_show_last_washed": "Zuletzt gewaschen anzeigen",
    "ed_show_last_washed_helper": "Zeigt unterhalb des Grunds an, wie lange es her ist, dass die Oberfläche zuletzt als gewaschen markiert wurde (z. B. \"vor 3 Tagen\"). Bleibt ausgeblendet, bis die erste Wäsche erfasst wurde.",
    "ed_show_forecast_strip": "Vorhersageleiste anzeigen",
    "ed_show_forecast_strip_helper": "Zeigt unterhalb der Bewertung Kacheln für jeden Vorhersagetag an.",
    "ed_show_diagnostics": "Diagnose anzeigen",
    "ed_show_diagnostics_helper": "Fügt einen Diagnoseblock hinzu (Anbieter, Summen, Temperaturen usw.).",
    "ed_diagnostics_open": "Diagnose standardmäßig geöffnet",
    "ed_diagnostics_open_helper": "Wenn aktiviert, ist der Diagnosebereich standardmäßig aufgeklappt. Andernfalls ist er zugeklappt.",
    "ed_compact_mode": "Kompaktmodus",
    "ed_compact_mode_helper": "Verringert Abstände und Schriftgrößen für dichtere Dashboards.",
    "ed_show_actions": "Aktionsschaltflächen anzeigen",
    "ed_show_actions_helper": "Fügt antippbare Schaltflächen Als gewaschen markieren / Pausieren / Pause aufheben hinzu, die mit den WashWise-Diensten verknüpft sind.",
    "reason_clear": "Klar",
    "reason_rain": "Regen",
    "reason_freeze": "Frost",
    "reason_snow": "Schnee",
    "reason_wind": "Wind",
    "reason_bad_condition": "Schlechtes Wetter",
    "reason_bad_current_condition": "Aktuell schlechtes Wetter",
    "reason_raining_now": "Es regnet gerade — natürliche Reinigung",
    "reason_no_data": "Keine Vorhersagedaten",
    "reason_snoozed": "Pausiert",
    "reason_unavailable": "Nicht verfügbar",
    "entity_can_wash": "Waschen möglich",
  },
  "el": {
    "card_not_configured": "Η κάρτα δεν έχει ρυθμιστεί.",
    "entity_not_found": "Η οντότητα {entity} δεν βρέθηκε.",
    "unknown": "Άγνωστο",
    "badge_ok": "OK",
    "badge_no": "Όχι",
    "badge_irrigate": "Άρδευση",
    "badge_skip": "Παράλειψη",
    "badge_snoozed": "Σε αναβολή",
    "badge_wash_now": "Πλύνετε τώρα",
    "badge_not_yet": "Όχι ακόμη",
    "lbl_reason": "Αιτία:",
    "lbl_resumes": "Επανέναρξη:",
    "lbl_last_washed": "Τελευταίο πλύσιμο:",
    "lbl_measured_rain": "Μετρημένη βροχόπτωση:",
    "lbl_irrigation": "Άρδευση:",
    "washed_too_recently": "Πλύθηκε πολύ πρόσφατα",
    "weather_washed_recently": "{weather} · πλύθηκε πρόσφατα",
    "rain_threshold_suffix": "/ όριο {value}",
    "suppressed": "Σε αναστολή",
    "irr_clear": "Χωρίς βροχή στην πρόγνωση — άρδευση",
    "irr_rain": "Βροχή στην πρόγνωση — παράλειψη",
    "irr_freeze": "Κίνδυνος παγετού — παράλειψη",
    "irr_snow": "Χιόνι στην πρόγνωση — παράλειψη",
    "irr_bad_condition": "Κακός καιρός — παράλειψη",
    "irr_bad_current_condition": "Κακός τρέχων καιρός — παράλειψη",
    "irr_raining_now": "Βρέχει τώρα — παράλειψη",
    "irr_wind": "Ισχυρός άνεμος — παράλειψη",
    "irr_gauge": "Μετρημένη βροχόπτωση πάνω από το όριο — παράλειψη",
    "diagnostics": "Διαγνωστικά",
    "diag_reason": "Αιτία",
    "diag_score": "Βαθμολογία",
    "diag_days_until": "Ημέρες έως δυνατό πλύσιμο",
    "today": "Σήμερα",
    "diag_days_analyzed": "Ημέρες που αναλύθηκαν",
    "diag_hours_analyzed": "Ώρες που αναλύθηκαν",
    "diag_blocking_days": "Ημέρες που μπλοκάρουν",
    "diag_min_days": "Ελάχιστες ημέρες μεταξύ πλυσιμάτων",
    "diag_days_since": "Ημέρες από το τελευταίο πλύσιμο",
    "diag_total_precip": "Συνολική βροχόπτωση",
    "diag_max_wind": "Μέγιστος άνεμος",
    "diag_freeze_risk": "Κίνδυνος παγετού",
    "yes": "Ναι",
    "no": "Όχι",
    "diag_worst_condition": "Σοβαρότερη συνθήκη",
    "diag_temperature": "Θερμοκρασία",
    "diag_weather_source": "Πηγή καιρού",
    "show_entity_details": "Εμφάνιση λεπτομερειών οντότητας",
    "mark_washed": "Σήμανση ως πλυμένο",
    "clear_snooze": "Ακύρωση αναβολής",
    "snooze": "Αναβολή",
    "confirm_mark_washed_named": "Να σημανθεί το «{name}» ως πλυμένο τώρα;",
    "confirm_mark_washed": "Να σημανθεί ως πλυμένο τώρα;",
    "ed_source": "Πηγή",
    "ed_entity": "Διαμόρφωση WashWise (υποχρεωτική)",
    "ed_no_entities": "Δεν βρέθηκαν οντότητες WashWise. Προσθέστε πρώτα την ενσωμάτωση WashWise (Ρυθμίσεις → Συσκευές & υπηρεσίες → Προσθήκη ενσωμάτωσης → WashWise).",
    "ed_pick_entity": "— επιλέξτε μια διαμόρφωση WashWise —",
    "ed_entity_helper": "Επιλέξτε τη διαμόρφωση WashWise που θα εμφανίζεται. Κάθε καταχώριση διαμόρφωσης εμφανίζεται ως ξεχωριστή επιλογή.",
    "ed_title": "Τίτλος (προαιρετικό)",
    "ed_title_placeholder": "Από προεπιλογή, το εμφανιζόμενο όνομα της οντότητας",
    "ed_title_helper": "Προαιρετική αντικατάσταση του τίτλου στην κεφαλίδα της κάρτας.",
    "ed_appearance": "Εμφάνιση",
    "ed_mode": "Λειτουργία κάρτας",
    "ed_mode_wash": "Σύμβουλος πλυσίματος",
    "ed_mode_irrigation": "Άρδευση κήπου",
    "ed_mode_helper": "Η λειτουργία άρδευσης αλλάζει τις ετικέτες του σήματος απόφασης και εμφανίζει δεδομένα βροχόμετρου όταν είναι διαθέσιμα.",
    "ed_verdict_source": "Πηγή απόφασης",
    "ed_vs_can_wash": "Μπορώ να πλύνω (μόνο καιρός)",
    "ed_vs_should_wash": "Πρέπει να πλύνω (καιρός + χρονισμός)",
    "ed_verdict_source_helper": "Το «Πρέπει να πλύνω» εμφανίζει σήμα τριών καταστάσεων: Πλύνετε τώρα, Όχι ακόμη (πλύθηκε πρόσφατα) ή Όχι (ο καιρός το εμποδίζει). Αγνοείται στη λειτουργία άρδευσης.",
    "ed_theme": "Θέμα",
    "ed_theme_auto": "Αυτόματο (ακολουθεί το Home Assistant)",
    "ed_theme_light": "Φωτεινό",
    "ed_theme_dark": "Σκούρο",
    "ed_theme_helper": "Το αυτόματο ακολουθεί το ενεργό θέμα του HA· επιλέξτε φωτεινό ή σκούρο για να κλειδώσετε την κάρτα.",
    "ed_accent": "Χρώμα έμφασης",
    "ed_accent_helper": "Χρησιμοποιείται για το σήμα θετικής απόφασης και το γέμισμα του δείκτη βαθμολογίας.",
    "ed_bad": "Χρώμα αρνητικής απόφασης",
    "ed_bad_helper": "Χρησιμοποιείται για το σήμα αρνητικής απόφασης και τις ημέρες πρόγνωσης που αποκλείουν το πλύσιμο.",
    "ed_sections": "Ενότητες",
    "ed_show_score_gauge": "Εμφάνιση δείκτη βαθμολογίας",
    "ed_show_score_gauge_helper": "Εμφανίζει τη βαθμολογία 0–100 ως οριζόντια γραμμή.",
    "ed_show_reason": "Εμφάνιση αιτίας",
    "ed_show_reason_helper": "Εμφανίζει την αναγνώσιμη αιτία πίσω από την τρέχουσα απόφαση.",
    "ed_show_last_washed": "Εμφάνιση τελευταίου πλυσίματος",
    "ed_show_last_washed_helper": "Εμφανίζει πόσο καιρό πριν σημάνθηκε τελευταία φορά ως πλυμένη η επιφάνεια (π.χ. \"πριν από 3 ημέρες\"), κάτω από την αιτία. Παραμένει κρυφό μέχρι να καταγραφεί το πρώτο πλύσιμο.",
    "ed_show_forecast_strip": "Εμφάνιση λωρίδας πρόγνωσης",
    "ed_show_forecast_strip_helper": "Εμφανίζει πλακίδια πρόγνωσης ανά ημέρα κάτω από την απόφαση.",
    "ed_show_diagnostics": "Εμφάνιση διαγνωστικών",
    "ed_show_diagnostics_helper": "Προσθέτει ένα μπλοκ διαγνωστικών (πάροχος, σύνολα, θερμοκρασίες κ.λπ.).",
    "ed_diagnostics_open": "Διαγνωστικά ανοιχτά από προεπιλογή",
    "ed_diagnostics_open_helper": "Όταν είναι ενεργό, η ενότητα διαγνωστικών εμφανίζεται ανεπτυγμένη. Διαφορετικά εμφανίζεται συμπτυγμένη.",
    "ed_compact_mode": "Συμπαγής λειτουργία",
    "ed_compact_mode_helper": "Μειώνει τα κενά και τα μεγέθη γραμματοσειράς ώστε να ταιριάζει σε πιο πυκνούς πίνακες ελέγχου.",
    "ed_show_actions": "Εμφάνιση κουμπιών ενεργειών",
    "ed_show_actions_helper": "Προσθέτει κουμπιά αφής Σήμανση ως πλυμένο / Αναβολή / Ακύρωση αναβολής συνδεδεμένα με τις υπηρεσίες του WashWise.",
    "reason_clear": "Καθαρός καιρός",
    "reason_rain": "Βροχή",
    "reason_freeze": "Παγετός",
    "reason_snow": "Χιόνι",
    "reason_wind": "Άνεμος",
    "reason_bad_condition": "Κακός καιρός",
    "reason_bad_current_condition": "Κακός τρέχων καιρός",
    "reason_raining_now": "Βρέχει τώρα — φυσικός καθαρισμός",
    "reason_no_data": "Χωρίς δεδομένα πρόγνωσης",
    "reason_snoozed": "Αναβολή ενεργή",
    "reason_unavailable": "Μη διαθέσιμο",
    "entity_can_wash": "Μπορώ να πλύνω",
  },
  "es": {
    "card_not_configured": "Tarjeta no configurada.",
    "entity_not_found": "Entidad {entity} no encontrada.",
    "unknown": "Desconocido",
    "badge_ok": "OK",
    "badge_no": "No",
    "badge_irrigate": "Regar",
    "badge_skip": "Omitir",
    "badge_snoozed": "Pospuesto",
    "badge_wash_now": "Lava ahora",
    "badge_not_yet": "Todavía no",
    "lbl_reason": "Motivo:",
    "lbl_resumes": "Se reanuda:",
    "lbl_last_washed": "Último lavado:",
    "lbl_measured_rain": "Lluvia medida:",
    "lbl_irrigation": "Riego:",
    "washed_too_recently": "Lavado hace muy poco",
    "weather_washed_recently": "{weather} · lavado hace poco",
    "rain_threshold_suffix": "/ umbral de {value}",
    "suppressed": "Suprimido",
    "irr_clear": "Sin lluvia prevista — regar",
    "irr_rain": "Lluvia en la previsión — omitir",
    "irr_freeze": "Riesgo de heladas — omitir",
    "irr_snow": "Nieve en la previsión — omitir",
    "irr_bad_condition": "Mal tiempo — omitir",
    "irr_bad_current_condition": "Mal tiempo actual — omitir",
    "irr_raining_now": "Lloviendo ahora — omitir",
    "irr_wind": "Viento fuerte — omitir",
    "irr_gauge": "Lluvia medida por encima del umbral — omitir",
    "diagnostics": "Diagnóstico",
    "diag_reason": "Motivo",
    "diag_score": "Puntuación",
    "diag_days_until": "Días hasta un posible lavado",
    "today": "Hoy",
    "diag_days_analyzed": "Días analizados",
    "diag_hours_analyzed": "Horas analizadas",
    "diag_blocking_days": "Días que bloquean",
    "diag_min_days": "Mín. de días entre lavados",
    "diag_days_since": "Días desde el último lavado",
    "diag_total_precip": "Precipitación total",
    "diag_max_wind": "Viento máx.",
    "diag_freeze_risk": "Riesgo de heladas",
    "yes": "Sí",
    "no": "No",
    "diag_worst_condition": "Condición más severa",
    "diag_temperature": "Temperatura",
    "diag_weather_source": "Fuente meteorológica",
    "show_entity_details": "Mostrar detalles de la entidad",
    "mark_washed": "Marcar como lavado",
    "clear_snooze": "Cancelar posposición",
    "snooze": "Posponer",
    "confirm_mark_washed_named": "¿Marcar {name} como lavado ahora?",
    "confirm_mark_washed": "¿Marcar como lavado ahora?",
    "ed_source": "Fuente",
    "ed_entity": "Configuración de WashWise (obligatoria)",
    "ed_no_entities": "No se encontraron entidades de WashWise. Añade primero la integración WashWise (Ajustes → Dispositivos y servicios → Añadir integración → WashWise).",
    "ed_pick_entity": "— elige una configuración de WashWise —",
    "ed_entity_helper": "Selecciona la configuración de WashWise que se mostrará. Cada entrada de configuración aparece como una opción propia.",
    "ed_title": "Título (opcional)",
    "ed_title_placeholder": "Por defecto, el nombre descriptivo de la entidad",
    "ed_title_helper": "Sustituye opcionalmente el título de la cabecera de la tarjeta.",
    "ed_appearance": "Apariencia",
    "ed_mode": "Modo de la tarjeta",
    "ed_mode_wash": "Asesor de lavado",
    "ed_mode_irrigation": "Riego del jardín",
    "ed_mode_helper": "El modo de riego cambia las etiquetas de la insignia de veredicto y muestra los datos del pluviómetro cuando están disponibles.",
    "ed_verdict_source": "Origen del veredicto",
    "ed_vs_can_wash": "Apto para lavar (solo el tiempo)",
    "ed_vs_should_wash": "Conviene lavar (tiempo + momento oportuno)",
    "ed_verdict_source_helper": "Conviene lavar muestra una insignia de tres estados: Lava ahora, Todavía no (lavado hace poco) o No (el tiempo lo impide). Se ignora en el modo de riego.",
    "ed_theme": "Tema",
    "ed_theme_auto": "Automático (según Home Assistant)",
    "ed_theme_light": "Claro",
    "ed_theme_dark": "Oscuro",
    "ed_theme_helper": "Automático usa el tema activo de HA; elige claro u oscuro para fijar la tarjeta.",
    "ed_accent": "Color de acento",
    "ed_accent_helper": "Se usa en la insignia de veredicto positivo y en el relleno del medidor de puntuación.",
    "ed_bad": "Color negativo",
    "ed_bad_helper": "Se usa en la insignia de veredicto negativo y en los días de previsión que bloquean.",
    "ed_sections": "Secciones",
    "ed_show_score_gauge": "Mostrar medidor de puntuación",
    "ed_show_score_gauge_helper": "Muestra la puntuación de 0–100 como una barra horizontal.",
    "ed_show_reason": "Mostrar motivo",
    "ed_show_reason_helper": "Muestra el motivo legible del veredicto actual.",
    "ed_show_last_washed": "Mostrar último lavado",
    "ed_show_last_washed_helper": "Muestra cuánto hace que se marcó la superficie como lavada por última vez (p. ej., \"hace 3 días\"), debajo del motivo. Permanece oculto hasta que se registre el primer lavado.",
    "ed_show_forecast_strip": "Mostrar franja de previsión",
    "ed_show_forecast_strip_helper": "Muestra debajo del veredicto un recuadro por cada día de la previsión.",
    "ed_show_diagnostics": "Mostrar diagnóstico",
    "ed_show_diagnostics_helper": "Añade un bloque de diagnóstico (proveedor, totales, temperaturas, etc.).",
    "ed_diagnostics_open": "Diagnóstico abierto por defecto",
    "ed_diagnostics_open_helper": "Si se activa, la sección de diagnóstico aparece desplegada. Si no, aparece contraída.",
    "ed_compact_mode": "Modo compacto",
    "ed_compact_mode_helper": "Reduce márgenes y tipografía para ajustarse a paneles más densos.",
    "ed_show_actions": "Mostrar botones de acción",
    "ed_show_actions_helper": "Añade botones táctiles Marcar como lavado / Posponer / Cancelar posposición conectados a los servicios de WashWise.",
    "reason_clear": "Sin incidencias",
    "reason_rain": "Lluvia",
    "reason_freeze": "Heladas",
    "reason_snow": "Nieve",
    "reason_wind": "Viento",
    "reason_bad_condition": "Mal tiempo",
    "reason_bad_current_condition": "Mal tiempo actual",
    "reason_raining_now": "Lloviendo ahora — limpieza natural",
    "reason_no_data": "Sin datos de previsión",
    "reason_snoozed": "Pospuesto",
    "reason_unavailable": "No disponible",
    "entity_can_wash": "Apto para lavar",
  },
  "fi": {
    "card_not_configured": "Korttia ei ole määritetty.",
    "entity_not_found": "Entiteettiä {entity} ei löytynyt.",
    "unknown": "Tuntematon",
    "badge_ok": "OK",
    "badge_no": "Ei",
    "badge_irrigate": "Kastele",
    "badge_skip": "Ohita",
    "badge_snoozed": "Torkussa",
    "badge_wash_now": "Pese nyt",
    "badge_not_yet": "Ei vielä",
    "lbl_reason": "Syy:",
    "lbl_resumes": "Jatkuu:",
    "lbl_last_washed": "Viimeksi pesty:",
    "lbl_measured_rain": "Mitattu sademäärä:",
    "lbl_irrigation": "Kastelu:",
    "washed_too_recently": "Pesty liian äskettäin",
    "weather_washed_recently": "{weather} · pesty äskettäin",
    "rain_threshold_suffix": "/ kynnys {value}",
    "suppressed": "Estetty",
    "irr_clear": "Ei sadetta ennusteessa — kastele",
    "irr_rain": "Sadetta ennusteessa — ohita",
    "irr_freeze": "Jäätymisriski — ohita",
    "irr_snow": "Lunta ennusteessa — ohita",
    "irr_bad_condition": "Huono sää — ohita",
    "irr_bad_current_condition": "Huono nykyinen sää — ohita",
    "irr_raining_now": "Sataa nyt — ohita",
    "irr_wind": "Kova tuuli — ohita",
    "irr_gauge": "Mitattu sademäärä ylittää kynnyksen — ohita",
    "diagnostics": "Diagnostiikka",
    "diag_reason": "Syy",
    "diag_score": "Pisteet",
    "diag_days_until": "Päiviä seuraavaan mahdolliseen pesuun",
    "today": "Tänään",
    "diag_days_analyzed": "Analysoituja päiviä",
    "diag_hours_analyzed": "Analysoituja tunteja",
    "diag_blocking_days": "Estävät päivät",
    "diag_min_days": "Pesujen vähimmäisväli (päiviä)",
    "diag_days_since": "Päiviä edellisestä pesusta",
    "diag_total_precip": "Kokonaissademäärä",
    "diag_max_wind": "Suurin tuulennopeus",
    "diag_freeze_risk": "Jäätymisriski",
    "yes": "Kyllä",
    "no": "Ei",
    "diag_worst_condition": "Vakavin sääolosuhde",
    "diag_temperature": "Lämpötila",
    "diag_weather_source": "Säälähde",
    "show_entity_details": "Näytä entiteetin tiedot",
    "mark_washed": "Merkitse pestyksi",
    "clear_snooze": "Poista torku",
    "snooze": "Torku",
    "confirm_mark_washed_named": "Merkitäänkö {name} pestyksi nyt?",
    "confirm_mark_washed": "Merkitäänkö pestyksi nyt?",
    "ed_source": "Lähde",
    "ed_entity": "WashWise-määritys (pakollinen)",
    "ed_no_entities": "WashWise-entiteettejä ei löytynyt. Lisää ensin WashWise-integraatio (Asetukset → Laitteet ja palvelut → Lisää integraatio → WashWise).",
    "ed_pick_entity": "— valitse WashWise-määritys —",
    "ed_entity_helper": "Valitse näytettävä WashWise-määritys. Jokainen merkintä näkyy omana vaihtoehtonaan.",
    "ed_title": "Otsikko (valinnainen)",
    "ed_title_placeholder": "Oletuksena entiteetin esitysnimi",
    "ed_title_helper": "Valinnainen korvaus kortin otsikolle.",
    "ed_appearance": "Ulkoasu",
    "ed_mode": "Kortin tila",
    "ed_mode_wash": "Pesuneuvoja",
    "ed_mode_irrigation": "Puutarhan kastelu",
    "ed_mode_helper": "Kastelutila muuttaa tulosmerkin tekstit ja näyttää sademittarin tiedot, kun ne ovat saatavilla.",
    "ed_verdict_source": "Tuloksen lähde",
    "ed_vs_can_wash": "Voi pestä (vain sää)",
    "ed_vs_should_wash": "Pitäisi pestä (sää + ajoitus)",
    "ed_verdict_source_helper": "Pitäisi pestä näyttää kolmitilaisen merkin: Pese nyt, Ei vielä (pesty äskettäin) tai Ei (sää estää). Ohitetaan kastelutilassa.",
    "ed_theme": "Teema",
    "ed_theme_auto": "Automaattinen (seuraa Home Assistantia)",
    "ed_theme_light": "Vaalea",
    "ed_theme_dark": "Tumma",
    "ed_theme_helper": "Automaattinen seuraa HA:n aktiivista teemaa; valitse vaalea tai tumma lukitaksesi kortin.",
    "ed_accent": "Korostusväri",
    "ed_accent_helper": "Käytetään myönteisessä tulosmerkissä ja pistemittarin täytössä.",
    "ed_bad": "Kielteinen väri",
    "ed_bad_helper": "Käytetään kielteisessä tulosmerkissä ja estävissä ennustepäivissä.",
    "ed_sections": "Osiot",
    "ed_show_score_gauge": "Näytä pistemittari",
    "ed_show_score_gauge_helper": "Näyttää 0–100 pisteet vaakapalkkina.",
    "ed_show_reason": "Näytä syy",
    "ed_show_reason_helper": "Näyttää nykyisen tuloksen luettavan syyn.",
    "ed_show_last_washed": "Näytä viimeisin pesu",
    "ed_show_last_washed_helper": "Näyttää syyn alla, kuinka kauan sitten pinta merkittiin viimeksi pestyksi (esim. \"3 päivää sitten\"). Piilotettu, kunnes ensimmäinen pesu on kirjattu.",
    "ed_show_forecast_strip": "Näytä ennustepalkki",
    "ed_show_forecast_strip_helper": "Näyttää tuloksen alla päiväkohtaiset ennusteruudut.",
    "ed_show_diagnostics": "Näytä diagnostiikka",
    "ed_show_diagnostics_helper": "Lisää diagnostiikkalohkon (lähde, summat, lämpötilat jne.).",
    "ed_diagnostics_open": "Diagnostiikka oletuksena avattuna",
    "ed_diagnostics_open_helper": "Kun käytössä, diagnostiikkaosio avautuu laajennettuna. Muuten se on oletuksena suljettu.",
    "ed_compact_mode": "Kompakti tila",
    "ed_compact_mode_helper": "Pienentää marginaaleja ja tekstiä tiheämpiä kojelautoja varten.",
    "ed_show_actions": "Näytä toimintopainikkeet",
    "ed_show_actions_helper": "Lisää napautettavat painikkeet Merkitse pestyksi / Torku / Poista torku, jotka on kytketty WashWisen palveluihin.",
    "reason_clear": "Selkeä",
    "reason_rain": "Sade",
    "reason_freeze": "Jäätyminen",
    "reason_snow": "Lumi",
    "reason_wind": "Tuuli",
    "reason_bad_condition": "Huono sää",
    "reason_bad_current_condition": "Huono nykyinen sää",
    "reason_raining_now": "Sataa nyt — luonnollinen puhdistus",
    "reason_no_data": "Ei ennustetietoja",
    "reason_snoozed": "Torkussa",
    "reason_unavailable": "Ei saatavilla",
    "entity_can_wash": "Voi pestä",
  },
  "fr": {
    "card_not_configured": "Carte non configurée.",
    "entity_not_found": "Entité {entity} introuvable.",
    "unknown": "Inconnu",
    "badge_ok": "OK",
    "badge_no": "Non",
    "badge_irrigate": "Irriguer",
    "badge_skip": "Passer",
    "badge_snoozed": "En pause",
    "badge_wash_now": "Laver maintenant",
    "badge_not_yet": "Pas encore",
    "lbl_reason": "Raison :",
    "lbl_resumes": "Reprise :",
    "lbl_last_washed": "Dernier lavage :",
    "lbl_measured_rain": "Précipitations mesurées :",
    "lbl_irrigation": "Irrigation :",
    "washed_too_recently": "Lavé trop récemment",
    "weather_washed_recently": "{weather} · lavé récemment",
    "rain_threshold_suffix": "/ seuil de {value}",
    "suppressed": "Supprimée",
    "irr_clear": "Aucune pluie prévue — irriguer",
    "irr_rain": "Pluie prévue — passer",
    "irr_freeze": "Risque de gel — passer",
    "irr_snow": "Neige prévue — passer",
    "irr_bad_condition": "Mauvaise météo — passer",
    "irr_bad_current_condition": "Mauvaise météo actuelle — passer",
    "irr_raining_now": "Il pleut — passer",
    "irr_wind": "Vent fort — passer",
    "irr_gauge": "Pluie mesurée au-dessus du seuil — passer",
    "diagnostics": "Diagnostic",
    "diag_reason": "Raison",
    "diag_score": "Score",
    "diag_days_until": "Jours avant lavage",
    "today": "Aujourd'hui",
    "diag_days_analyzed": "Jours analysés",
    "diag_hours_analyzed": "Heures analysées",
    "diag_blocking_days": "Jours bloquants",
    "diag_min_days": "Jours min. entre deux lavages",
    "diag_days_since": "Jours depuis le dernier lavage",
    "diag_total_precip": "Précipitations totales",
    "diag_max_wind": "Vent max.",
    "diag_freeze_risk": "Risque de gel",
    "yes": "Oui",
    "no": "Non",
    "diag_worst_condition": "Condition la plus sévère",
    "diag_temperature": "Température",
    "diag_weather_source": "Source météo",
    "show_entity_details": "Afficher les détails de l'entité",
    "mark_washed": "Marquer comme lavé",
    "clear_snooze": "Annuler la pause",
    "snooze": "Mettre en pause",
    "confirm_mark_washed_named": "Marquer {name} comme lavé maintenant ?",
    "confirm_mark_washed": "Marquer comme lavé maintenant ?",
    "ed_source": "Source",
    "ed_entity": "Configuration WashWise (obligatoire)",
    "ed_no_entities": "Aucune entité WashWise trouvée. Ajoutez d'abord l'intégration WashWise (Paramètres → Appareils et services → Ajouter une intégration → WashWise).",
    "ed_pick_entity": "— choisir une configuration WashWise —",
    "ed_entity_helper": "Sélectionnez la configuration WashWise à afficher. Chaque entrée de configuration apparaît comme une option distincte.",
    "ed_title": "Titre (facultatif)",
    "ed_title_placeholder": "Par défaut : nom convivial de l'entité",
    "ed_title_helper": "Remplace éventuellement le titre de l'en-tête de la carte.",
    "ed_appearance": "Apparence",
    "ed_mode": "Mode de la carte",
    "ed_mode_wash": "Conseiller de lavage",
    "ed_mode_irrigation": "Irrigation du jardin",
    "ed_mode_helper": "Le mode irrigation renomme le badge du verdict et affiche les données du pluviomètre lorsqu'elles sont disponibles.",
    "ed_verdict_source": "Source du verdict",
    "ed_vs_can_wash": "Lavage possible (météo uniquement)",
    "ed_vs_should_wash": "Lavage recommandé (météo + délai)",
    "ed_verdict_source_helper": "« Lavage recommandé » affiche un badge à trois états : Laver maintenant, Pas encore (lavé récemment) ou Non (la météo l'empêche). Ignoré en mode irrigation.",
    "ed_theme": "Thème",
    "ed_theme_auto": "Auto (suivre Home Assistant)",
    "ed_theme_light": "Clair",
    "ed_theme_dark": "Sombre",
    "ed_theme_helper": "Auto suit le thème HA actif ; choisissez clair ou sombre pour verrouiller la carte.",
    "ed_accent": "Couleur d'accent",
    "ed_accent_helper": "Utilisée pour le badge de verdict positif et le remplissage de la jauge de score.",
    "ed_bad": "Couleur négative",
    "ed_bad_helper": "Utilisée pour le badge de verdict négatif et les jours de prévision bloquants.",
    "ed_sections": "Sections",
    "ed_show_score_gauge": "Afficher la jauge de score",
    "ed_show_score_gauge_helper": "Affiche le score de 0 à 100 sous forme de barre horizontale.",
    "ed_show_reason": "Afficher la raison",
    "ed_show_reason_helper": "Affiche la raison, en langage clair, du verdict actuel.",
    "ed_show_last_washed": "Afficher le dernier lavage",
    "ed_show_last_washed_helper": "Affiche depuis combien de temps la surface a été marquée comme lavée (par ex. « il y a 3 jours »), sous la raison. Masqué tant qu'aucun lavage n'est enregistré.",
    "ed_show_forecast_strip": "Afficher la bande de prévisions",
    "ed_show_forecast_strip_helper": "Affiche des tuiles de prévision par jour sous le verdict.",
    "ed_show_diagnostics": "Afficher le diagnostic",
    "ed_show_diagnostics_helper": "Ajoute un bloc de diagnostic (fournisseur, totaux, températures, etc.).",
    "ed_diagnostics_open": "Diagnostic ouvert par défaut",
    "ed_diagnostics_open_helper": "Si activé, la section de diagnostic est développée au départ. Sinon, elle est réduite.",
    "ed_compact_mode": "Mode compact",
    "ed_compact_mode_helper": "Réduit les marges et la typographie pour s'adapter aux tableaux de bord plus denses.",
    "ed_show_actions": "Afficher les boutons d'action",
    "ed_show_actions_helper": "Ajoute des boutons tactiles Marquer comme lavé / Mettre en pause / Annuler la pause reliés aux services WashWise.",
    "reason_clear": "Dégagé",
    "reason_rain": "Pluie",
    "reason_freeze": "Gel",
    "reason_snow": "Neige",
    "reason_wind": "Vent",
    "reason_bad_condition": "Mauvaise météo",
    "reason_bad_current_condition": "Mauvaise météo actuelle",
    "reason_raining_now": "Il pleut — nettoyage naturel",
    "reason_no_data": "Aucune donnée de prévision",
    "reason_snoozed": "En pause",
    "reason_unavailable": "Indisponible",
    "entity_can_wash": "Lavage possible",
  },
  "hr": {
    "card_not_configured": "Kartica nije konfigurirana.",
    "entity_not_found": "Entitet {entity} nije pronađen.",
    "unknown": "Nepoznato",
    "badge_ok": "OK",
    "badge_no": "Ne",
    "badge_irrigate": "Navodnjavaj",
    "badge_skip": "Preskoči",
    "badge_snoozed": "Odgođeno",
    "badge_wash_now": "Operi odmah",
    "badge_not_yet": "Još ne",
    "lbl_reason": "Razlog:",
    "lbl_resumes": "Nastavlja se:",
    "lbl_last_washed": "Zadnje oprano:",
    "lbl_measured_rain": "Izmjerene oborine:",
    "lbl_irrigation": "Navodnjavanje:",
    "washed_too_recently": "Prerano za novo pranje",
    "weather_washed_recently": "{weather} · nedavno oprano",
    "rain_threshold_suffix": "/ prag {value}",
    "suppressed": "Potisnuto",
    "irr_clear": "Nema kiše u prognozi — navodnjavaj",
    "irr_rain": "Kiša u prognozi — preskoči",
    "irr_freeze": "Rizik od smrzavanja — preskoči",
    "irr_snow": "Snijeg u prognozi — preskoči",
    "irr_bad_condition": "Loše vrijeme — preskoči",
    "irr_bad_current_condition": "Loši trenutni vremenski uvjeti — preskoči",
    "irr_raining_now": "Trenutno pada kiša — preskoči",
    "irr_wind": "Jak vjetar — preskoči",
    "irr_gauge": "Izmjerena kiša iznad praga — preskoči",
    "diagnostics": "Dijagnostika",
    "diag_reason": "Razlog",
    "diag_score": "Rezultat",
    "diag_days_until": "Dani do pranja",
    "today": "Danas",
    "diag_days_analyzed": "Analizirani dani",
    "diag_hours_analyzed": "Analizirani sati",
    "diag_blocking_days": "Dani koji blokiraju",
    "diag_min_days": "Min. dana između pranja",
    "diag_days_since": "Dani od posljednjeg pranja",
    "diag_total_precip": "Ukupne oborine",
    "diag_max_wind": "Maks. vjetar",
    "diag_freeze_risk": "Rizik od smrzavanja",
    "yes": "Da",
    "no": "Ne",
    "diag_worst_condition": "Najteži uvjet",
    "diag_temperature": "Temperatura",
    "diag_weather_source": "Izvor vremena",
    "show_entity_details": "Prikaži detalje entiteta",
    "mark_washed": "Označi kao oprano",
    "clear_snooze": "Poništi odgodu",
    "snooze": "Odgodi",
    "confirm_mark_washed_named": "Označiti {name} kao oprano sada?",
    "confirm_mark_washed": "Označiti kao oprano sada?",
    "ed_source": "Izvor",
    "ed_entity": "WashWise konfiguracija (obavezno)",
    "ed_no_entities": "Nije pronađen nijedan WashWise entitet. Prvo dodaj integraciju WashWise (Postavke → Uređaji i usluge → Dodaj integraciju → WashWise).",
    "ed_pick_entity": "— odaberi WashWise konfiguraciju —",
    "ed_entity_helper": "Odaberi WashWise konfiguraciju koju želiš prikazati. Svaki konfiguracijski unos prikazuje se kao zasebna opcija.",
    "ed_title": "Naslov (neobavezno)",
    "ed_title_placeholder": "Zadano je prijateljski naziv entiteta",
    "ed_title_helper": "Neobavezna zamjena naslova u zaglavlju kartice.",
    "ed_appearance": "Izgled",
    "ed_mode": "Način kartice",
    "ed_mode_wash": "Savjetnik za pranje",
    "ed_mode_irrigation": "Vrtno navodnjavanje",
    "ed_mode_helper": "Način navodnjavanja mijenja oznaku odluke i prikazuje podatke kišomjera ako su dostupni.",
    "ed_verdict_source": "Izvor odluke",
    "ed_vs_can_wash": "Može se prati (samo vrijeme)",
    "ed_vs_should_wash": "Trebalo bi oprati (vrijeme + razmak između pranja)",
    "ed_verdict_source_helper": "Opcija „Trebalo bi oprati” prikazuje oznaku s tri stanja: Operi odmah, Još ne (nedavno oprano) ili Ne (vrijeme to onemogućuje). U načinu navodnjavanja zanemaruje se.",
    "ed_theme": "Tema",
    "ed_theme_auto": "Automatski (prati Home Assistant)",
    "ed_theme_light": "Svijetla",
    "ed_theme_dark": "Tamna",
    "ed_theme_helper": "Automatski prati aktivnu HA temu; odaberi svijetlu ili tamnu za zaključavanje kartice.",
    "ed_accent": "Akcentna boja",
    "ed_accent_helper": "Koristi se za oznaku pozitivne odluke i ispunu mjerača rezultata.",
    "ed_bad": "Negativna boja",
    "ed_bad_helper": "Koristi se za oznaku negativne odluke i dane prognoze koji blokiraju.",
    "ed_sections": "Odjeljci",
    "ed_show_score_gauge": "Prikaži mjerač rezultata",
    "ed_show_score_gauge_helper": "Prikazuje rezultat od 0 do 100 kao vodoravnu traku.",
    "ed_show_reason": "Prikaži razlog",
    "ed_show_reason_helper": "Prikazuje razumljiv razlog trenutne odluke.",
    "ed_show_last_washed": "Prikaži zadnje pranje",
    "ed_show_last_washed_helper": "Prikazuje koliko je prošlo otkako je površina zadnji put označena kao oprana (npr. „prije 3 dana”), ispod razloga. Skriveno dok se ne zabilježi prvo pranje.",
    "ed_show_forecast_strip": "Prikaži traku prognoze",
    "ed_show_forecast_strip_helper": "Prikazuje pločice prognoze po danima ispod odluke.",
    "ed_show_diagnostics": "Prikaži dijagnostiku",
    "ed_show_diagnostics_helper": "Dodaje blok dijagnostike (davatelj, ukupne vrijednosti, temperature itd.).",
    "ed_diagnostics_open": "Dijagnostika otvorena prema zadanim postavkama",
    "ed_diagnostics_open_helper": "Kada je uključeno, odjeljak dijagnostike je na početku proširen. Inače je sažet.",
    "ed_compact_mode": "Kompaktni način",
    "ed_compact_mode_helper": "Smanjuje razmake i tipografiju radi prilagodbe gušćim nadzornim pločama.",
    "ed_show_actions": "Prikaži gumbe radnji",
    "ed_show_actions_helper": "Dodaje gumbe Označi kao oprano / Odgodi / Poništi odgodu povezane s WashWise uslugama.",
    "reason_clear": "Vedro",
    "reason_rain": "Kiša",
    "reason_freeze": "Smrzavanje",
    "reason_snow": "Snijeg",
    "reason_wind": "Vjetar",
    "reason_bad_condition": "Loše vrijeme",
    "reason_bad_current_condition": "Loši trenutni vremenski uvjeti",
    "reason_raining_now": "Trenutno pada kiša — prirodno čišćenje",
    "reason_no_data": "Nema podataka prognoze",
    "reason_snoozed": "Odgođeno",
    "reason_unavailable": "Nedostupno",
    "entity_can_wash": "Može se prati",
  },
  "hu": {
    "card_not_configured": "A kártya nincs beállítva.",
    "entity_not_found": "A(z) {entity} entitás nem található.",
    "unknown": "Ismeretlen",
    "badge_ok": "OK",
    "badge_no": "Nem",
    "badge_irrigate": "Öntözz",
    "badge_skip": "Kihagy",
    "badge_snoozed": "Szüneteltetve",
    "badge_wash_now": "Mosd le most",
    "badge_not_yet": "Még ne",
    "lbl_reason": "Ok:",
    "lbl_resumes": "Folytatás:",
    "lbl_last_washed": "Utoljára mosva:",
    "lbl_measured_rain": "Mért csapadék:",
    "lbl_irrigation": "Öntözés:",
    "washed_too_recently": "Túl nemrég mosva",
    "weather_washed_recently": "{weather} · nemrég mosva",
    "rain_threshold_suffix": "/ {value} küszöb",
    "suppressed": "Letiltva",
    "irr_clear": "Nincs eső az előrejelzésben — öntözz",
    "irr_rain": "Eső az előrejelzésben — kihagy",
    "irr_freeze": "Fagyásveszély — kihagy",
    "irr_snow": "Hó az előrejelzésben — kihagy",
    "irr_bad_condition": "Rossz időjárás — kihagy",
    "irr_bad_current_condition": "Rossz jelenlegi időjárás — kihagy",
    "irr_raining_now": "Most esik az eső — kihagy",
    "irr_wind": "Erős szél — kihagy",
    "irr_gauge": "Mért csapadék a küszöb felett — kihagy",
    "diagnostics": "Diagnosztika",
    "diag_reason": "Ok",
    "diag_score": "Pontszám",
    "diag_days_until": "Napok a mosásig",
    "today": "Ma",
    "diag_days_analyzed": "Elemzett napok",
    "diag_hours_analyzed": "Elemzett órák",
    "diag_blocking_days": "Blokkoló napok",
    "diag_min_days": "Min. napok két mosás között",
    "diag_days_since": "Napok az utolsó mosás óta",
    "diag_total_precip": "Összes csapadék",
    "diag_max_wind": "Max. szél",
    "diag_freeze_risk": "Fagyásveszély",
    "yes": "Igen",
    "no": "Nem",
    "diag_worst_condition": "Legsúlyosabb állapot",
    "diag_temperature": "Hőmérséklet",
    "diag_weather_source": "Időjárási forrás",
    "show_entity_details": "Entitás részleteinek megjelenítése",
    "mark_washed": "Megmosottnak jelöl",
    "clear_snooze": "Szünet törlése",
    "snooze": "Szünet",
    "confirm_mark_washed_named": "Megjelölöd most megmosottként: {name}?",
    "confirm_mark_washed": "Megjelölöd most megmosottként?",
    "ed_source": "Forrás",
    "ed_entity": "WashWise konfiguráció (kötelező)",
    "ed_no_entities": "Nem található WashWise entitás. Először add hozzá a WashWise integrációt (Beállítások → Eszközök és szolgáltatások → Integráció hozzáadása → WashWise).",
    "ed_pick_entity": "— válassz WashWise konfigurációt —",
    "ed_entity_helper": "Válaszd ki a megjelenítendő WashWise konfigurációt. Minden konfigurációs bejegyzés külön lehetőségként jelenik meg.",
    "ed_title": "Cím (opcionális)",
    "ed_title_placeholder": "Alapértelmezés: az entitás megjelenített neve",
    "ed_title_helper": "A kártya fejléc-címének opcionális felülírása.",
    "ed_appearance": "Megjelenés",
    "ed_mode": "Kártya módja",
    "ed_mode_wash": "Mosási tanácsadó",
    "ed_mode_irrigation": "Kerti öntözés",
    "ed_mode_helper": "Az öntözési mód átnevezi a verdikt-jelvényt, és ha elérhető, megjeleníti az esőmérő adatait.",
    "ed_verdict_source": "Verdikt forrása",
    "ed_vs_can_wash": "Lehet mosni (csak időjárás)",
    "ed_vs_should_wash": "Érdemes mosni (időjárás + időzítés)",
    "ed_verdict_source_helper": "Az „Érdemes mosni” háromállapotú jelvényt mutat: Mosd le most, Még ne (nemrég mosva) vagy Nem (az időjárás megakadályozza). Öntözési módban figyelmen kívül marad.",
    "ed_theme": "Téma",
    "ed_theme_auto": "Automatikus (Home Assistant követése)",
    "ed_theme_light": "Világos",
    "ed_theme_dark": "Sötét",
    "ed_theme_helper": "Az automatikus az aktív HA-témát követi; válassz világosat vagy sötétet a kártya rögzítéséhez.",
    "ed_accent": "Kiemelő szín",
    "ed_accent_helper": "A pozitív verdikt-jelvényhez és a pontszámmérő kitöltéséhez használatos.",
    "ed_bad": "Negatív szín",
    "ed_bad_helper": "A negatív verdikt-jelvényhez és a blokkoló előrejelzési napokhoz használatos.",
    "ed_sections": "Szakaszok",
    "ed_show_score_gauge": "Pontszámmérő megjelenítése",
    "ed_show_score_gauge_helper": "A 0–100 pontszámot vízszintes sávként jeleníti meg.",
    "ed_show_reason": "Ok megjelenítése",
    "ed_show_reason_helper": "Megjeleníti az aktuális verdikt közérthető okát.",
    "ed_show_last_washed": "Utolsó mosás megjelenítése",
    "ed_show_last_washed_helper": "Az ok alatt megmutatja, mennyi ideje jelölték utoljára megmosottnak a felületet (pl. „3 napja”). Az első mosás rögzítéséig rejtett.",
    "ed_show_forecast_strip": "Előrejelzési sáv megjelenítése",
    "ed_show_forecast_strip_helper": "A verdikt alatt napi előrejelzési csempéket jelenít meg.",
    "ed_show_diagnostics": "Diagnosztika megjelenítése",
    "ed_show_diagnostics_helper": "Diagnosztikai blokkot ad hozzá (szolgáltató, összesítések, hőmérsékletek stb.).",
    "ed_diagnostics_open": "Diagnosztika alapértelmezetten nyitva",
    "ed_diagnostics_open_helper": "Bekapcsolva a diagnosztikai szakasz kinyitva indul. Egyébként összecsukva.",
    "ed_compact_mode": "Kompakt mód",
    "ed_compact_mode_helper": "Szűkíti a térközöket és a tipográfiát, hogy sűrűbb irányítópultokra is elférjen.",
    "ed_show_actions": "Műveleti gombok megjelenítése",
    "ed_show_actions_helper": "Megérinthető Megmosottnak jelöl / Szünet / Szünet törlése gombokat ad hozzá, amelyek a WashWise-szolgáltatásokhoz kapcsolódnak.",
    "reason_clear": "Tiszta",
    "reason_rain": "Eső",
    "reason_freeze": "Fagyás",
    "reason_snow": "Hó",
    "reason_wind": "Szél",
    "reason_bad_condition": "Rossz időjárás",
    "reason_bad_current_condition": "Rossz jelenlegi időjárás",
    "reason_raining_now": "Most esik az eső — természetes tisztulás",
    "reason_no_data": "Nincs előrejelzési adat",
    "reason_snoozed": "Szüneteltetve",
    "reason_unavailable": "Nem elérhető",
    "entity_can_wash": "Lehet mosni",
  },
  "it": {
    "card_not_configured": "Scheda non configurata.",
    "entity_not_found": "Entità {entity} non trovata.",
    "unknown": "Sconosciuto",
    "badge_ok": "OK",
    "badge_no": "No",
    "badge_irrigate": "Irriga",
    "badge_skip": "Salta",
    "badge_snoozed": "In pausa",
    "badge_wash_now": "Lava ora",
    "badge_not_yet": "Non ancora",
    "lbl_reason": "Motivo:",
    "lbl_resumes": "Riprende:",
    "lbl_last_washed": "Ultimo lavaggio:",
    "lbl_measured_rain": "Pioggia misurata:",
    "lbl_irrigation": "Irrigazione:",
    "washed_too_recently": "Lavato da troppo poco",
    "weather_washed_recently": "{weather} · lavato di recente",
    "rain_threshold_suffix": "/ soglia {value}",
    "suppressed": "Soppressa",
    "irr_clear": "Nessuna pioggia prevista — irriga",
    "irr_rain": "Pioggia prevista — salta",
    "irr_freeze": "Rischio gelo — salta",
    "irr_snow": "Neve prevista — salta",
    "irr_bad_condition": "Maltempo — salta",
    "irr_bad_current_condition": "Maltempo attuale — salta",
    "irr_raining_now": "Piove ora — salta",
    "irr_wind": "Vento forte — salta",
    "irr_gauge": "Pioggia misurata sopra la soglia — salta",
    "diagnostics": "Diagnostica",
    "diag_reason": "Motivo",
    "diag_score": "Punteggio",
    "diag_days_until": "Giorni al lavaggio",
    "today": "Oggi",
    "diag_days_analyzed": "Giorni analizzati",
    "diag_hours_analyzed": "Ore analizzate",
    "diag_blocking_days": "Giorni bloccanti",
    "diag_min_days": "Giorni min. tra i lavaggi",
    "diag_days_since": "Giorni dall'ultimo lavaggio",
    "diag_total_precip": "Precipitazioni totali",
    "diag_max_wind": "Vento max",
    "diag_freeze_risk": "Rischio gelo",
    "yes": "Sì",
    "no": "No",
    "diag_worst_condition": "Condizione peggiore",
    "diag_temperature": "Temperatura",
    "diag_weather_source": "Sorgente meteo",
    "show_entity_details": "Mostra dettagli entità",
    "mark_washed": "Segna come lavato",
    "clear_snooze": "Rimuovi sospensione",
    "snooze": "Sospendi",
    "confirm_mark_washed_named": "Segnare {name} come lavato adesso?",
    "confirm_mark_washed": "Segnare come lavato adesso?",
    "ed_source": "Sorgente",
    "ed_entity": "Configurazione WashWise (obbligatoria)",
    "ed_no_entities": "Nessuna entità WashWise trovata. Aggiungi prima l'integrazione WashWise (Impostazioni → Dispositivi e servizi → Aggiungi integrazione → WashWise).",
    "ed_pick_entity": "— scegli una configurazione WashWise —",
    "ed_entity_helper": "Seleziona la configurazione WashWise da mostrare. Ogni voce di configurazione compare come opzione a sé.",
    "ed_title": "Titolo (facoltativo)",
    "ed_title_placeholder": "Predefinito: nome descrittivo dell'entità",
    "ed_title_helper": "Sostituzione facoltativa del titolo nell'intestazione della scheda.",
    "ed_appearance": "Aspetto",
    "ed_mode": "Modalità della scheda",
    "ed_mode_wash": "Consulente di lavaggio",
    "ed_mode_irrigation": "Irrigazione giardino",
    "ed_mode_helper": "La modalità irrigazione rinomina il badge del verdetto e mostra i dati del pluviometro, se disponibili.",
    "ed_verdict_source": "Sorgente del verdetto",
    "ed_vs_can_wash": "Si può lavare (solo meteo)",
    "ed_vs_should_wash": "Da lavare (meteo + tempistica)",
    "ed_verdict_source_helper": "«Da lavare» mostra un badge a tre stati: Lava ora, Non ancora (lavato di recente) o No (il meteo lo impedisce). Ignorato in modalità irrigazione.",
    "ed_theme": "Tema",
    "ed_theme_auto": "Automatico (segue Home Assistant)",
    "ed_theme_light": "Chiaro",
    "ed_theme_dark": "Scuro",
    "ed_theme_helper": "Automatico segue il tema HA attivo; scegli chiaro o scuro per bloccare la scheda.",
    "ed_accent": "Colore di accento",
    "ed_accent_helper": "Usato per il badge del verdetto positivo e il riempimento dell'indicatore del punteggio.",
    "ed_bad": "Colore negativo",
    "ed_bad_helper": "Usato per il badge del verdetto negativo e per i giorni di previsione bloccanti.",
    "ed_sections": "Sezioni",
    "ed_show_score_gauge": "Mostra indicatore del punteggio",
    "ed_show_score_gauge_helper": "Mostra il punteggio da 0 a 100 come barra orizzontale.",
    "ed_show_reason": "Mostra il motivo",
    "ed_show_reason_helper": "Mostra il motivo leggibile del verdetto attuale.",
    "ed_show_last_washed": "Mostra ultimo lavaggio",
    "ed_show_last_washed_helper": "Mostra da quanto tempo la superficie è stata segnata come lavata (es. «3 giorni fa»), sotto il motivo. Nascosto finché non viene registrato il primo lavaggio.",
    "ed_show_forecast_strip": "Mostra striscia delle previsioni",
    "ed_show_forecast_strip_helper": "Mostra i riquadri delle previsioni giornaliere sotto il verdetto.",
    "ed_show_diagnostics": "Mostra diagnostica",
    "ed_show_diagnostics_helper": "Aggiunge un blocco di diagnostica (provider, totali, temperature, ecc.).",
    "ed_diagnostics_open": "Diagnostica aperta per impostazione predefinita",
    "ed_diagnostics_open_helper": "Se attivo, la sezione diagnostica parte espansa. Altrimenti parte compressa.",
    "ed_compact_mode": "Modalità compatta",
    "ed_compact_mode_helper": "Riduce margini e tipografia per adattarsi a dashboard più dense.",
    "ed_show_actions": "Mostra i pulsanti di azione",
    "ed_show_actions_helper": "Aggiunge i pulsanti Segna come lavato / Sospendi / Rimuovi sospensione collegati ai servizi WashWise.",
    "reason_clear": "Sereno",
    "reason_rain": "Pioggia",
    "reason_freeze": "Gelo",
    "reason_snow": "Neve",
    "reason_wind": "Vento",
    "reason_bad_condition": "Maltempo",
    "reason_bad_current_condition": "Maltempo attuale",
    "reason_raining_now": "Piove ora — pulizia naturale",
    "reason_no_data": "Nessun dato di previsione",
    "reason_snoozed": "In pausa",
    "reason_unavailable": "Non disponibile",
    "entity_can_wash": "Si può lavare",
  },
  "ja": {
    "card_not_configured": "カードが設定されていません。",
    "entity_not_found": "エンティティ {entity} が見つかりません。",
    "unknown": "不明",
    "badge_ok": "OK",
    "badge_no": "不可",
    "badge_irrigate": "灌漑",
    "badge_skip": "スキップ",
    "badge_snoozed": "スヌーズ中",
    "badge_wash_now": "今すぐ洗浄",
    "badge_not_yet": "まだ不要",
    "lbl_reason": "理由：",
    "lbl_resumes": "再開：",
    "lbl_last_washed": "最終洗浄：",
    "lbl_measured_rain": "実測降水量：",
    "lbl_irrigation": "灌漑：",
    "washed_too_recently": "最近洗浄済み",
    "weather_washed_recently": "{weather} · 最近洗浄済み",
    "rain_threshold_suffix": "/ しきい値 {value}",
    "suppressed": "抑制中",
    "irr_clear": "降雨予報なし — 灌漑",
    "irr_rain": "降雨予報あり — スキップ",
    "irr_freeze": "凍結リスク — スキップ",
    "irr_snow": "降雪予報あり — スキップ",
    "irr_bad_condition": "悪天候 — スキップ",
    "irr_bad_current_condition": "現在悪天候 — スキップ",
    "irr_raining_now": "現在降雨中 — スキップ",
    "irr_wind": "強風 — スキップ",
    "irr_gauge": "実測降水量がしきい値以上 — スキップ",
    "diagnostics": "診断",
    "diag_reason": "理由",
    "diag_score": "スコア",
    "diag_days_until": "洗浄可能日までの日数",
    "today": "今日",
    "diag_days_analyzed": "分析日数",
    "diag_hours_analyzed": "分析時間数",
    "diag_blocking_days": "ブロック日数",
    "diag_min_days": "洗浄間隔の最小日数",
    "diag_days_since": "最後の洗浄からの日数",
    "diag_total_precip": "総降水量",
    "diag_max_wind": "最大風速",
    "diag_freeze_risk": "凍結リスク",
    "yes": "はい",
    "no": "いいえ",
    "diag_worst_condition": "最も深刻な予報状況",
    "diag_temperature": "気温",
    "diag_weather_source": "天気ソース",
    "show_entity_details": "エンティティの詳細を表示",
    "mark_washed": "洗浄済みとしてマーク",
    "clear_snooze": "スヌーズを解除",
    "snooze": "スヌーズ",
    "confirm_mark_washed_named": "{name} を今洗浄済みとしてマークしますか？",
    "confirm_mark_washed": "今洗浄済みとしてマークしますか？",
    "ed_source": "ソース",
    "ed_entity": "WashWise設定（必須）",
    "ed_no_entities": "WashWiseエンティティが見つかりません。先にWashWiseインテグレーションを追加してください（設定 → デバイスとサービス → 統合を追加 → WashWise）。",
    "ed_pick_entity": "— WashWise設定を選択 —",
    "ed_entity_helper": "表示するWashWise設定を選択してください。各設定エントリが個別のオプションとして表示されます。",
    "ed_title": "タイトル（任意）",
    "ed_title_placeholder": "デフォルトはエンティティのフレンドリー名",
    "ed_title_helper": "カードヘッダーのタイトルを任意で上書きします。",
    "ed_appearance": "外観",
    "ed_mode": "カードモード",
    "ed_mode_wash": "洗浄アドバイザー",
    "ed_mode_irrigation": "庭の灌漑",
    "ed_mode_helper": "灌漑モードでは判定バッジのラベルが変わり、利用可能な場合は雨量計のデータが表示されます。",
    "ed_verdict_source": "判定ソース",
    "ed_vs_can_wash": "洗浄可能（天気のみ）",
    "ed_vs_should_wash": "洗浄推奨（天気＋タイミング）",
    "ed_verdict_source_helper": "「洗浄推奨」では3種類のバッジが表示されます：今すぐ洗浄、まだ不要（最近洗浄済み）、不可（天気によるブロック）。灌漑モードでは無視されます。",
    "ed_theme": "テーマ",
    "ed_theme_auto": "自動（Home Assistantに従う）",
    "ed_theme_light": "ライト",
    "ed_theme_dark": "ダーク",
    "ed_theme_helper": "「自動」は現在のHAテーマに合わせます。ライトまたはダークを選ぶとカードの表示を固定できます。",
    "ed_accent": "アクセントカラー",
    "ed_accent_helper": "肯定的な判定バッジとスコアゲージの塗りつぶしに使用します。",
    "ed_bad": "ネガティブカラー",
    "ed_bad_helper": "否定的な判定バッジとブロックされる予報日に使用します。",
    "ed_sections": "セクション",
    "ed_show_score_gauge": "スコアゲージを表示",
    "ed_show_score_gauge_helper": "0〜100のスコアを横棒で表示します。",
    "ed_show_reason": "理由を表示",
    "ed_show_reason_helper": "現在の判定の理由を分かりやすく表示します。",
    "ed_show_last_washed": "最終洗浄を表示",
    "ed_show_last_washed_helper": "表面が最後に洗浄済みとしてマークされてからの経過時間（例：\"3日前\"）を理由の下に表示します。最初の洗浄が記録されるまでは非表示です。",
    "ed_show_forecast_strip": "予報ストリップを表示",
    "ed_show_forecast_strip_helper": "判定の下に日ごとの予報タイルを表示します。",
    "ed_show_diagnostics": "診断を表示",
    "ed_show_diagnostics_helper": "診断ブロック（プロバイダー、合計、気温など）を追加します。",
    "ed_diagnostics_open": "診断を最初から開く",
    "ed_diagnostics_open_helper": "有効にすると、診断セクションが展開された状態で始まります。無効の場合は折りたたまれた状態で始まります。",
    "ed_compact_mode": "コンパクトモード",
    "ed_compact_mode_helper": "余白と文字サイズを詰めて、より密なダッシュボードに収まるようにします。",
    "ed_show_actions": "アクションボタンを表示",
    "ed_show_actions_helper": "WashWiseサービスに接続された、タップ可能な「洗浄済みとしてマーク」/「スヌーズ」/「スヌーズを解除」ボタンを追加します。",
    "reason_clear": "晴れ",
    "reason_rain": "雨",
    "reason_freeze": "凍結",
    "reason_snow": "雪",
    "reason_wind": "風",
    "reason_bad_condition": "悪天候",
    "reason_bad_current_condition": "現在の悪天候",
    "reason_raining_now": "現在降雨中 — 自然洗浄",
    "reason_no_data": "予報データなし",
    "reason_snoozed": "スヌーズ中",
    "reason_unavailable": "利用不可",
    "entity_can_wash": "洗浄可能",
  },
  "ko": {
    "card_not_configured": "카드가 구성되지 않았습니다.",
    "entity_not_found": "{entity} 엔티티를 찾을 수 없습니다.",
    "unknown": "알 수 없음",
    "badge_ok": "OK",
    "badge_no": "불가",
    "badge_irrigate": "관개",
    "badge_skip": "건너뛰기",
    "badge_snoozed": "일시 중지됨",
    "badge_wash_now": "지금 세척",
    "badge_not_yet": "아직 아님",
    "lbl_reason": "이유:",
    "lbl_resumes": "재개:",
    "lbl_last_washed": "마지막 세척:",
    "lbl_measured_rain": "측정 강수량:",
    "lbl_irrigation": "관개:",
    "washed_too_recently": "최근에 세척함",
    "weather_washed_recently": "{weather} · 최근에 세척함",
    "rain_threshold_suffix": "/ 임계값 {value}",
    "suppressed": "억제됨",
    "irr_clear": "예보에 비 없음 — 관개",
    "irr_rain": "예보에 비 있음 — 건너뛰기",
    "irr_freeze": "동결 위험 — 건너뛰기",
    "irr_snow": "예보에 눈 있음 — 건너뛰기",
    "irr_bad_condition": "나쁜 날씨 — 건너뛰기",
    "irr_bad_current_condition": "현재 나쁜 날씨 — 건너뛰기",
    "irr_raining_now": "현재 비 내리는 중 — 건너뛰기",
    "irr_wind": "강풍 — 건너뛰기",
    "irr_gauge": "측정 강수량이 임계값 이상 — 건너뛰기",
    "diagnostics": "진단",
    "diag_reason": "이유",
    "diag_score": "점수",
    "diag_days_until": "세척 가능까지 남은 일수",
    "today": "오늘",
    "diag_days_analyzed": "분석한 일수",
    "diag_hours_analyzed": "분석한 시간 수",
    "diag_blocking_days": "차단 일수",
    "diag_min_days": "세척 간 최소 일수",
    "diag_days_since": "마지막 세척 후 경과 일수",
    "diag_total_precip": "총 강수량",
    "diag_max_wind": "최대 풍속",
    "diag_freeze_risk": "동결 위험",
    "yes": "예",
    "no": "아니요",
    "diag_worst_condition": "최악의 날씨 조건",
    "diag_temperature": "기온",
    "diag_weather_source": "날씨 소스",
    "show_entity_details": "엔티티 세부 정보 표시",
    "mark_washed": "세척 완료 표시",
    "clear_snooze": "일시 중지 해제",
    "snooze": "일시 중지",
    "confirm_mark_washed_named": "{name}을(를) 지금 세척 완료로 표시할까요?",
    "confirm_mark_washed": "지금 세척 완료로 표시할까요?",
    "ed_source": "소스",
    "ed_entity": "WashWise 설정(필수)",
    "ed_no_entities": "WashWise 엔티티를 찾을 수 없습니다. 먼저 WashWise 통합 구성요소를 추가하세요(설정 → 기기 및 서비스 → 통합 구성요소 추가 → WashWise).",
    "ed_pick_entity": "— WashWise 설정 선택 —",
    "ed_entity_helper": "표시할 WashWise 설정을 선택하세요. 각 설정 항목이 개별 옵션으로 나타납니다.",
    "ed_title": "제목(선택)",
    "ed_title_placeholder": "기본값은 엔티티 이름",
    "ed_title_helper": "카드 헤더 제목을 선택적으로 재정의합니다.",
    "ed_appearance": "모양",
    "ed_mode": "카드 모드",
    "ed_mode_wash": "세척 어드바이저",
    "ed_mode_irrigation": "정원 관개",
    "ed_mode_helper": "관개 모드에서는 판정 배지의 라벨이 바뀌고, 사용 가능한 경우 우량계 데이터가 표시됩니다.",
    "ed_verdict_source": "판정 소스",
    "ed_vs_can_wash": "세척 가능(날씨만)",
    "ed_vs_should_wash": "세척 권장(날씨 + 시기)",
    "ed_verdict_source_helper": "세척 권장은 3단계 배지를 표시합니다: 지금 세척, 아직 아님(최근에 세척함), 불가(날씨로 인해 차단). 관개 모드에서는 무시됩니다.",
    "ed_theme": "테마",
    "ed_theme_auto": "자동(Home Assistant 따름)",
    "ed_theme_light": "라이트",
    "ed_theme_dark": "다크",
    "ed_theme_helper": "자동은 현재 HA 테마에 맞춥니다. 라이트 또는 다크를 선택하면 카드 테마가 고정됩니다.",
    "ed_accent": "강조 색상",
    "ed_accent_helper": "긍정 판정 배지와 점수 게이지 채우기에 사용됩니다.",
    "ed_bad": "부정 색상",
    "ed_bad_helper": "부정 판정 배지와 차단된 예보일에 사용됩니다.",
    "ed_sections": "섹션",
    "ed_show_score_gauge": "점수 게이지 표시",
    "ed_show_score_gauge_helper": "0–100 점수를 가로 막대로 표시합니다.",
    "ed_show_reason": "이유 표시",
    "ed_show_reason_helper": "현재 판정의 이유를 알기 쉽게 표시합니다.",
    "ed_show_last_washed": "마지막 세척 표시",
    "ed_show_last_washed_helper": "표면이 마지막으로 세척 완료로 표시된 후 경과 시간(예: \"3일 전\")을 이유 아래에 표시합니다. 첫 세척이 기록될 때까지 숨겨집니다.",
    "ed_show_forecast_strip": "예보 스트립 표시",
    "ed_show_forecast_strip_helper": "판정 아래에 일별 예보 타일을 표시합니다.",
    "ed_show_diagnostics": "진단 표시",
    "ed_show_diagnostics_helper": "진단 블록(제공자, 합계, 기온 등)을 추가합니다.",
    "ed_diagnostics_open": "진단 기본으로 펼치기",
    "ed_diagnostics_open_helper": "활성화하면 진단 섹션이 펼쳐진 상태로 시작합니다. 비활성화하면 접힌 상태로 시작합니다.",
    "ed_compact_mode": "간소 모드",
    "ed_compact_mode_helper": "여백과 글꼴 크기를 줄여 더 빽빽한 대시보드에 맞춥니다.",
    "ed_show_actions": "동작 버튼 표시",
    "ed_show_actions_helper": "WashWise 서비스에 연결된 탭 가능한 세척 완료 표시 / 일시 중지 / 일시 중지 해제 버튼을 추가합니다.",
    "reason_clear": "맑음",
    "reason_rain": "비",
    "reason_freeze": "동결",
    "reason_snow": "눈",
    "reason_wind": "바람",
    "reason_bad_condition": "나쁜 날씨",
    "reason_bad_current_condition": "현재 날씨 불량",
    "reason_raining_now": "현재 비 내리는 중 — 자연 세척",
    "reason_no_data": "예보 데이터 없음",
    "reason_snoozed": "일시 중지됨",
    "reason_unavailable": "사용 불가",
    "entity_can_wash": "세척 가능",
  },
  "lt": {
    "card_not_configured": "Kortelė nesukonfigūruota.",
    "entity_not_found": "Objektas {entity} nerastas.",
    "unknown": "Nežinoma",
    "badge_ok": "OK",
    "badge_no": "Ne",
    "badge_irrigate": "Laistyti",
    "badge_skip": "Praleisti",
    "badge_snoozed": "Atidėta",
    "badge_wash_now": "Plaukite dabar",
    "badge_not_yet": "Dar ne",
    "lbl_reason": "Priežastis:",
    "lbl_resumes": "Tęsis:",
    "lbl_last_washed": "Paskutinį kartą plauta:",
    "lbl_measured_rain": "Išmatuotas lietus:",
    "lbl_irrigation": "Drėkinimas:",
    "washed_too_recently": "Plauta per neseniai",
    "weather_washed_recently": "{weather} · neseniai plauta",
    "rain_threshold_suffix": "/ riba {value}",
    "suppressed": "Slopinama",
    "irr_clear": "Lietaus neprognozuojama — laistyti",
    "irr_rain": "Prognozuojamas lietus — praleisti",
    "irr_freeze": "Šalnų pavojus — praleisti",
    "irr_snow": "Prognozuojamas sniegas — praleisti",
    "irr_bad_condition": "Blogas oras — praleisti",
    "irr_bad_current_condition": "Dabar blogas oras — praleisti",
    "irr_raining_now": "Dabar lyja — praleisti",
    "irr_wind": "Stiprus vėjas — praleisti",
    "irr_gauge": "Išmatuotas lietaus kiekis pasiekė ribą — praleisti",
    "diagnostics": "Diagnostika",
    "diag_reason": "Priežastis",
    "diag_score": "Balas",
    "diag_days_until": "Dienos iki galimo plovimo",
    "today": "Šiandien",
    "diag_days_analyzed": "Išanalizuota dienų",
    "diag_hours_analyzed": "Išanalizuota valandų",
    "diag_blocking_days": "Blokuojančios dienos",
    "diag_min_days": "Mažiausias dienų skaičius tarp plovimų",
    "diag_days_since": "Dienos nuo paskutinio plovimo",
    "diag_total_precip": "Bendri krituliai",
    "diag_max_wind": "Didžiausias vėjo greitis",
    "diag_freeze_risk": "Šalnų pavojus",
    "yes": "Taip",
    "no": "Ne",
    "diag_worst_condition": "Blogiausia sąlyga",
    "diag_temperature": "Temperatūra",
    "diag_weather_source": "Orų šaltinis",
    "show_entity_details": "Rodyti objekto informaciją",
    "mark_washed": "Pažymėti kaip išplautą",
    "clear_snooze": "Atšaukti atidėjimą",
    "snooze": "Atidėti",
    "confirm_mark_washed_named": "Pažymėti {name} kaip išplautą dabar?",
    "confirm_mark_washed": "Pažymėti kaip išplautą dabar?",
    "ed_source": "Šaltinis",
    "ed_entity": "WashWise konfigūracija (privaloma)",
    "ed_no_entities": "Nerasta WashWise objektų. Pirmiausia pridėkite WashWise integraciją (Nustatymai → Įrenginiai ir paslaugos → Pridėti integraciją → WashWise).",
    "ed_pick_entity": "— pasirinkite WashWise konfigūraciją —",
    "ed_entity_helper": "Pasirinkite rodytiną WashWise konfigūraciją. Kiekvienas konfigūracijos įrašas rodomas kaip atskira parinktis.",
    "ed_title": "Pavadinimas (neprivaloma)",
    "ed_title_placeholder": "Numatytasis – objekto pavadinimas",
    "ed_title_helper": "Neprivalomas kortelės antraštės pavadinimo pakeitimas.",
    "ed_appearance": "Išvaizda",
    "ed_mode": "Kortelės režimas",
    "ed_mode_wash": "Plovimo patarėjas",
    "ed_mode_irrigation": "Sodo drėkinimas",
    "ed_mode_helper": "Drėkinimo režime pakeičiamas sprendimo ženklelio tekstas ir, jei yra, rodomi lietaus matuoklio duomenys.",
    "ed_verdict_source": "Sprendimo šaltinis",
    "ed_vs_can_wash": "Galima plauti (tik oras)",
    "ed_vs_should_wash": "Reikia plauti (oras + laikas)",
    "ed_verdict_source_helper": "„Reikia plauti“ rodo trijų būsenų ženklelį: Plaukite dabar, Dar ne (neseniai plauta) arba Ne (oras neleidžia). Drėkinimo režime ignoruojama.",
    "ed_theme": "Tema",
    "ed_theme_auto": "Automatinė (pagal Home Assistant)",
    "ed_theme_light": "Šviesi",
    "ed_theme_dark": "Tamsi",
    "ed_theme_helper": "Automatinė atitinka aktyvią HA temą; pasirinkite šviesią arba tamsią, kad užfiksuotumėte kortelės išvaizdą.",
    "ed_accent": "Akcento spalva",
    "ed_accent_helper": "Naudojama teigiamam sprendimo ženkleliui ir balų juostos užpildui.",
    "ed_bad": "Blogos būsenos spalva",
    "ed_bad_helper": "Naudojama neigiamam sprendimo ženkleliui ir blokuojančioms prognozės dienoms.",
    "ed_sections": "Skiltys",
    "ed_show_score_gauge": "Rodyti balų juostą",
    "ed_show_score_gauge_helper": "Rodyti 0–100 balų įvertinimą kaip horizontalią juostą.",
    "ed_show_reason": "Rodyti priežastį",
    "ed_show_reason_helper": "Rodyti žmogui suprantamą dabartinio sprendimo priežastį.",
    "ed_show_last_washed": "Rodyti paskutinį plovimą",
    "ed_show_last_washed_helper": "Po priežastimi rodyti, kiek laiko praėjo nuo paskutinio paviršiaus pažymėjimo kaip išplauto (pvz., \"prieš 3 dienas\"). Paslėpta, kol užfiksuotas pirmasis plovimas.",
    "ed_show_forecast_strip": "Rodyti prognozės juostą",
    "ed_show_forecast_strip_helper": "Po sprendimu rodyti kiekvienos dienos prognozės plyteles.",
    "ed_show_diagnostics": "Rodyti diagnostiką",
    "ed_show_diagnostics_helper": "Pridėti diagnostikos bloką (teikėjas, sumos, temperatūros ir kt.).",
    "ed_diagnostics_open": "Diagnostika pagal numatytuosius nustatymus atidaryta",
    "ed_diagnostics_open_helper": "Įjungus, diagnostikos skiltis iš pradžių būna išskleista. Kitu atveju – sutraukta.",
    "ed_compact_mode": "Kompaktiškas režimas",
    "ed_compact_mode_helper": "Sumažinti tarpus ir šriftą, kad tilptų į tankesnius skydelius.",
    "ed_show_actions": "Rodyti veiksmų mygtukus",
    "ed_show_actions_helper": "Pridėti paspaudžiamus mygtukus „Pažymėti kaip išplautą“ / „Atidėti“ / „Atšaukti atidėjimą“, susietus su WashWise paslaugomis.",
    "reason_clear": "Aišku",
    "reason_rain": "Lietus",
    "reason_freeze": "Šalna",
    "reason_snow": "Sniegas",
    "reason_wind": "Vėjas",
    "reason_bad_condition": "Blogas oras",
    "reason_bad_current_condition": "Bloga dabartinė orų sąlyga",
    "reason_raining_now": "Dabar lyja — natūralus valymas",
    "reason_no_data": "Nėra prognozės duomenų",
    "reason_snoozed": "Atidėta",
    "reason_unavailable": "Nepasiekiama",
    "entity_can_wash": "Galima plauti",
  },
  "lv": {
    "card_not_configured": "Kartīte nav konfigurēta.",
    "entity_not_found": "Objekts {entity} nav atrasts.",
    "unknown": "Nezināms",
    "badge_ok": "OK",
    "badge_no": "Nē",
    "badge_irrigate": "Apūdeņot",
    "badge_skip": "Izlaist",
    "badge_snoozed": "Atlikts",
    "badge_wash_now": "Mazgājiet tagad",
    "badge_not_yet": "Vēl nē",
    "lbl_reason": "Iemesls:",
    "lbl_resumes": "Atsāksies:",
    "lbl_last_washed": "Pēdējo reizi mazgāts:",
    "lbl_measured_rain": "Izmērītais lietus:",
    "lbl_irrigation": "Apūdeņošana:",
    "washed_too_recently": "Mazgāts pārāk nesen",
    "weather_washed_recently": "{weather} · nesen mazgāts",
    "rain_threshold_suffix": "/ slieksnis {value}",
    "suppressed": "Apturēts",
    "irr_clear": "Lietus nav prognozēts — apūdeņot",
    "irr_rain": "Prognozēts lietus — izlaist",
    "irr_freeze": "Sasalšanas risks — izlaist",
    "irr_snow": "Prognozēts sniegs — izlaist",
    "irr_bad_condition": "Slikti laika apstākļi — izlaist",
    "irr_bad_current_condition": "Pašlaik slikti laika apstākļi — izlaist",
    "irr_raining_now": "Pašlaik līst — izlaist",
    "irr_wind": "Spēcīgs vējš — izlaist",
    "irr_gauge": "Izmērītais lietus ir sasniedzis slieksni — izlaist",
    "diagnostics": "Diagnostika",
    "diag_reason": "Iemesls",
    "diag_score": "Punktu skaits",
    "diag_days_until": "Dienas līdz iespējamai mazgāšanai",
    "today": "Šodien",
    "diag_days_analyzed": "Analizētās dienas",
    "diag_hours_analyzed": "Analizētās stundas",
    "diag_blocking_days": "Bloķējošās dienas",
    "diag_min_days": "Minimālais dienu skaits starp mazgāšanām",
    "diag_days_since": "Dienas kopš pēdējās mazgāšanas",
    "diag_total_precip": "Kopējie nokrišņi",
    "diag_max_wind": "Maksimālais vēja ātrums",
    "diag_freeze_risk": "Sasalšanas risks",
    "yes": "Jā",
    "no": "Nē",
    "diag_worst_condition": "Sliktākie apstākļi",
    "diag_temperature": "Temperatūra",
    "diag_weather_source": "Laika avots",
    "show_entity_details": "Rādīt objekta informāciju",
    "mark_washed": "Atzīmēt kā mazgātu",
    "clear_snooze": "Atcelt atlikšanu",
    "snooze": "Atlikt",
    "confirm_mark_washed_named": "Vai atzīmēt {name} kā mazgātu tagad?",
    "confirm_mark_washed": "Vai atzīmēt kā mazgātu tagad?",
    "ed_source": "Avots",
    "ed_entity": "WashWise konfigurācija (obligāta)",
    "ed_no_entities": "Nav atrasts neviens WashWise objekts. Vispirms pievienojiet WashWise integrāciju (Iestatījumi → Ierīces un pakalpojumi → Pievienot integrāciju → WashWise).",
    "ed_pick_entity": "— izvēlieties WashWise konfigurāciju —",
    "ed_entity_helper": "Izvēlieties rādāmo WashWise konfigurāciju. Katrs konfigurācijas ieraksts parādās kā atsevišķa opcija.",
    "ed_title": "Nosaukums (neobligāts)",
    "ed_title_placeholder": "Pēc noklusējuma objekta nosaukums",
    "ed_title_helper": "Neobligāta kartītes galvenes nosaukuma aizstāšana.",
    "ed_appearance": "Izskats",
    "ed_mode": "Kartītes režīms",
    "ed_mode_wash": "Mazgāšanas padomnieks",
    "ed_mode_irrigation": "Dārza apūdeņošana",
    "ed_mode_helper": "Apūdeņošanas režīms maina sprieduma nozīmītes tekstu un, ja pieejami, rāda lietus mērītāja datus.",
    "ed_verdict_source": "Sprieduma avots",
    "ed_vs_can_wash": "Var mazgāt (tikai laika apstākļi)",
    "ed_vs_should_wash": "Vajadzētu mazgāt (laika apstākļi + intervāls)",
    "ed_verdict_source_helper": "„Vajadzētu mazgāt“ rāda trīs stāvokļu nozīmīti: Mazgājiet tagad, Vēl nē (nesen mazgāts) vai Nē (laika apstākļi liedz). Apūdeņošanas režīmā tiek ignorēts.",
    "ed_theme": "Tēma",
    "ed_theme_auto": "Automātiska (atbilst Home Assistant)",
    "ed_theme_light": "Gaiša",
    "ed_theme_dark": "Tumša",
    "ed_theme_helper": "Automātiska atbilst aktīvajai HA tēmai; izvēlieties gaišu vai tumšu, lai fiksētu kartītes izskatu.",
    "ed_accent": "Akcenta krāsa",
    "ed_accent_helper": "Tiek izmantota pozitīvajai sprieduma nozīmītei un punktu mērītāja aizpildījumam.",
    "ed_bad": "Negatīvā krāsa",
    "ed_bad_helper": "Tiek izmantota negatīvajai sprieduma nozīmītei un bloķējošām prognozes dienām.",
    "ed_sections": "Sadaļas",
    "ed_show_score_gauge": "Rādīt punktu mērītāju",
    "ed_show_score_gauge_helper": "Rādīt 0–100 punktus kā horizontālu joslu.",
    "ed_show_reason": "Rādīt iemeslu",
    "ed_show_reason_helper": "Rādīt cilvēkam saprotamu pašreizējā sprieduma iemeslu.",
    "ed_show_last_washed": "Rādīt pēdējo mazgāšanu",
    "ed_show_last_washed_helper": "Zem iemesla rādīt, cik sen virsma pēdējo reizi atzīmēta kā mazgāta (piem., \"pirms 3 dienām\"). Paslēpts, līdz tiek reģistrēta pirmā mazgāšana.",
    "ed_show_forecast_strip": "Rādīt prognozes joslu",
    "ed_show_forecast_strip_helper": "Zem sprieduma rādīt katras dienas prognozes lauciņus.",
    "ed_show_diagnostics": "Rādīt diagnostiku",
    "ed_show_diagnostics_helper": "Pievienot diagnostikas bloku (nodrošinātājs, kopsummas, temperatūras u.c.).",
    "ed_diagnostics_open": "Diagnostika pēc noklusējuma atvērta",
    "ed_diagnostics_open_helper": "Ja ieslēgts, diagnostikas sadaļa sākas izvērsta. Pretējā gadījumā tā sākas sakļauta.",
    "ed_compact_mode": "Kompakts režīms",
    "ed_compact_mode_helper": "Samazināt atstarpes un burtu izmēru, lai ietilptu blīvākos informācijas paneļos.",
    "ed_show_actions": "Rādīt darbību pogas",
    "ed_show_actions_helper": "Pievienot pieskaramas pogas „Atzīmēt kā mazgātu“ / „Atlikt“ / „Atcelt atlikšanu“, kas savienotas ar WashWise pakalpojumiem.",
    "reason_clear": "Skaidrs",
    "reason_rain": "Lietus",
    "reason_freeze": "Sasalšana",
    "reason_snow": "Sniegs",
    "reason_wind": "Vējš",
    "reason_bad_condition": "Slikti laika apstākļi",
    "reason_bad_current_condition": "Slikti pašreizējie laika apstākļi",
    "reason_raining_now": "Pašlaik līst — dabiska tīrīšana",
    "reason_no_data": "Nav prognozes datu",
    "reason_snoozed": "Atlikts",
    "reason_unavailable": "Nav pieejams",
    "entity_can_wash": "Var mazgāt",
  },
  "nb": {
    "card_not_configured": "Kortet er ikke konfigurert.",
    "entity_not_found": "Fant ikke entiteten {entity}.",
    "unknown": "Ukjent",
    "badge_ok": "OK",
    "badge_no": "Nei",
    "badge_irrigate": "Vanne",
    "badge_skip": "Hopp over",
    "badge_snoozed": "Slumret",
    "badge_wash_now": "Vask nå",
    "badge_not_yet": "Ikke ennå",
    "lbl_reason": "Årsak:",
    "lbl_resumes": "Gjenopptas:",
    "lbl_last_washed": "Sist vasket:",
    "lbl_measured_rain": "Målt regn:",
    "lbl_irrigation": "Vanning:",
    "washed_too_recently": "Vasket for nylig",
    "weather_washed_recently": "{weather} · nylig vasket",
    "rain_threshold_suffix": "/ terskel {value}",
    "suppressed": "Undertrykt",
    "irr_clear": "Ingen regn i værvarselet — vanne",
    "irr_rain": "Regn i værvarselet — hopp over",
    "irr_freeze": "Frostrisiko — hopp over",
    "irr_snow": "Snø i værvarselet — hopp over",
    "irr_bad_condition": "Dårlig vær — hopp over",
    "irr_bad_current_condition": "Dårlig vær akkurat nå — hopp over",
    "irr_raining_now": "Regner nå — hopp over",
    "irr_wind": "Sterk vind — hopp over",
    "irr_gauge": "Målt regn over terskelen — hopp over",
    "diagnostics": "Diagnostikk",
    "diag_reason": "Årsak",
    "diag_score": "Poengsum",
    "diag_days_until": "Dager til vask",
    "today": "I dag",
    "diag_days_analyzed": "Analyserte dager",
    "diag_hours_analyzed": "Analyserte timer",
    "diag_blocking_days": "Blokkerende dager",
    "diag_min_days": "Minimum dager mellom vask",
    "diag_days_since": "Dager siden siste vask",
    "diag_total_precip": "Total nedbør",
    "diag_max_wind": "Maks vind",
    "diag_freeze_risk": "Frostrisiko",
    "yes": "Ja",
    "no": "Nei",
    "diag_worst_condition": "Verste værforhold",
    "diag_temperature": "Temperatur",
    "diag_weather_source": "Værkilde",
    "show_entity_details": "Vis entitetsdetaljer",
    "mark_washed": "Merk som vasket",
    "clear_snooze": "Fjern slumring",
    "snooze": "Slumre",
    "confirm_mark_washed_named": "Merke {name} som vasket nå?",
    "confirm_mark_washed": "Merke som vasket nå?",
    "ed_source": "Kilde",
    "ed_entity": "WashWise-konfigurasjon (påkrevd)",
    "ed_no_entities": "Fant ingen WashWise-entiteter. Legg først til WashWise-integrasjonen (Innstillinger → Enheter og tjenester → Legg til integrasjon → WashWise).",
    "ed_pick_entity": "— velg en WashWise-konfigurasjon —",
    "ed_entity_helper": "Velg WashWise-konfigurasjonen som skal vises. Hver konfigurasjonsoppføring vises som et eget valg.",
    "ed_title": "Tittel (valgfritt)",
    "ed_title_placeholder": "Bruker som standard entitetens visningsnavn",
    "ed_title_helper": "Valgfri overstyring av kortets tittel.",
    "ed_appearance": "Utseende",
    "ed_mode": "Kortmodus",
    "ed_mode_wash": "Vaskerådgiver",
    "ed_mode_irrigation": "Havevanning",
    "ed_mode_helper": "Vanningsmodus endrer etikettene på avgjørelsesmerket og viser data fra regnmåleren når de er tilgjengelige.",
    "ed_verdict_source": "Kilde for avgjørelse",
    "ed_vs_can_wash": "Kan vaske (kun vær)",
    "ed_vs_should_wash": "Bør vaske (vær + tidspunkt)",
    "ed_verdict_source_helper": "«Bør vaske» viser et merke med tre tilstander: Vask nå, Ikke ennå (nylig vasket) eller Nei (været hindrer det). Ignoreres i vanningsmodus.",
    "ed_theme": "Tema",
    "ed_theme_auto": "Auto (følg Home Assistant)",
    "ed_theme_light": "Lys",
    "ed_theme_dark": "Mørk",
    "ed_theme_helper": "Auto følger det aktive HA-temaet; velg lys eller mørk for å låse kortet.",
    "ed_accent": "Aksentfarge",
    "ed_accent_helper": "Brukes til merket for positiv avgjørelse og fyllet i poengmåleren.",
    "ed_bad": "Farge for negativt",
    "ed_bad_helper": "Brukes til merket for negativ avgjørelse og blokkerende værvarseldager.",
    "ed_sections": "Seksjoner",
    "ed_show_score_gauge": "Vis poengmåler",
    "ed_show_score_gauge_helper": "Viser poengsummen 0–100 som en horisontal linje.",
    "ed_show_reason": "Vis årsak",
    "ed_show_reason_helper": "Viser den lesbare årsaken bak gjeldende avgjørelse.",
    "ed_show_last_washed": "Vis sist vasket",
    "ed_show_last_washed_helper": "Viser hvor lenge det er siden overflaten sist ble markert som vasket (f.eks. \"for 3 dager siden\"), under årsaken. Skjules til første vask er registrert.",
    "ed_show_forecast_strip": "Vis værvarselstripe",
    "ed_show_forecast_strip_helper": "Viser værvarselfliser per dag under avgjørelsen.",
    "ed_show_diagnostics": "Vis diagnostikk",
    "ed_show_diagnostics_helper": "Legger til en diagnostikkblokk (leverandør, summer, temperaturer osv.).",
    "ed_diagnostics_open": "Diagnostikk åpen som standard",
    "ed_diagnostics_open_helper": "Når dette er på, vises diagnostikkseksjonen utvidet. Ellers vises den sammenfoldet.",
    "ed_compact_mode": "Kompakt modus",
    "ed_compact_mode_helper": "Reduserer marger og tekststørrelse for tettere dashbord.",
    "ed_show_actions": "Vis handlingsknapper",
    "ed_show_actions_helper": "Legger til trykkbare knapper for Merk som vasket / Slumre / Fjern slumring, koblet til WashWise-tjenestene.",
    "reason_clear": "Klart",
    "reason_rain": "Regn",
    "reason_freeze": "Frost",
    "reason_snow": "Snø",
    "reason_wind": "Vind",
    "reason_bad_condition": "Dårlig vær",
    "reason_bad_current_condition": "Dårlig vær akkurat nå",
    "reason_raining_now": "Regner nå — naturlig rengjøring",
    "reason_no_data": "Ingen værvarseldata",
    "reason_snoozed": "Slumret",
    "reason_unavailable": "Utilgjengelig",
    "entity_can_wash": "Kan vaske",
  },
  "nl": {
    "card_not_configured": "Kaart niet geconfigureerd.",
    "entity_not_found": "Entiteit {entity} niet gevonden.",
    "unknown": "Onbekend",
    "badge_ok": "OK",
    "badge_no": "Nee",
    "badge_irrigate": "Irrigeren",
    "badge_skip": "Overslaan",
    "badge_snoozed": "Uitgesteld",
    "badge_wash_now": "Nu wassen",
    "badge_not_yet": "Nog niet",
    "lbl_reason": "Reden:",
    "lbl_resumes": "Hervat:",
    "lbl_last_washed": "Laatst gewassen:",
    "lbl_measured_rain": "Gemeten regen:",
    "lbl_irrigation": "Irrigatie:",
    "washed_too_recently": "Te recent gewassen",
    "weather_washed_recently": "{weather} · recent gewassen",
    "rain_threshold_suffix": "/ drempel {value}",
    "suppressed": "Onderdrukt",
    "irr_clear": "Geen regen voorspeld — irrigeren",
    "irr_rain": "Regen voorspeld — overslaan",
    "irr_freeze": "Vriesrisico — overslaan",
    "irr_snow": "Sneeuw voorspeld — overslaan",
    "irr_bad_condition": "Slecht weer — overslaan",
    "irr_bad_current_condition": "Slecht actueel weer — overslaan",
    "irr_raining_now": "Het regent nu — overslaan",
    "irr_wind": "Harde wind — overslaan",
    "irr_gauge": "Gemeten regen boven de drempel — overslaan",
    "diagnostics": "Diagnostiek",
    "diag_reason": "Reden",
    "diag_score": "Score",
    "diag_days_until": "Dagen tot wasbeurt",
    "today": "Vandaag",
    "diag_days_analyzed": "Geanalyseerde dagen",
    "diag_hours_analyzed": "Geanalyseerde uren",
    "diag_blocking_days": "Blokkerende dagen",
    "diag_min_days": "Min. dagen tussen wasbeurten",
    "diag_days_since": "Dagen sinds laatste wasbeurt",
    "diag_total_precip": "Totale neerslag",
    "diag_max_wind": "Max. wind",
    "diag_freeze_risk": "Vriesrisico",
    "yes": "Ja",
    "no": "Nee",
    "diag_worst_condition": "Slechtste weersomstandigheid",
    "diag_temperature": "Temperatuur",
    "diag_weather_source": "Weerbron",
    "show_entity_details": "Entiteitsdetails tonen",
    "mark_washed": "Markeer als gewassen",
    "clear_snooze": "Uitstel annuleren",
    "snooze": "Uitstellen",
    "confirm_mark_washed_named": "{name} nu als gewassen markeren?",
    "confirm_mark_washed": "Nu als gewassen markeren?",
    "ed_source": "Bron",
    "ed_entity": "WashWise-configuratie (verplicht)",
    "ed_no_entities": "Geen WashWise-entiteiten gevonden. Voeg eerst de WashWise-integratie toe (Instellingen → Apparaten & services → Integratie toevoegen → WashWise).",
    "ed_pick_entity": "— kies een WashWise-configuratie —",
    "ed_entity_helper": "Selecteer de WashWise-configuratie die moet worden weergegeven. Elke configuratie-invoer verschijnt als aparte optie.",
    "ed_title": "Titel (optioneel)",
    "ed_title_placeholder": "Standaard de vriendelijke naam van de entiteit",
    "ed_title_helper": "Optionele vervanging van de titel in de kaartkop.",
    "ed_appearance": "Uiterlijk",
    "ed_mode": "Kaartmodus",
    "ed_mode_wash": "Wasadviseur",
    "ed_mode_irrigation": "Tuinirrigatie",
    "ed_mode_helper": "De irrigatiemodus geeft de oordeelbadge andere labels en toont gegevens van de regenmeter wanneer beschikbaar.",
    "ed_verdict_source": "Oordeelbron",
    "ed_vs_can_wash": "Kan wassen (alleen weer)",
    "ed_vs_should_wash": "Moet wassen (weer + timing)",
    "ed_verdict_source_helper": "Moet wassen toont een badge met drie standen: Nu wassen, Nog niet (recent gewassen) of Nee (weer blokkeert het). Genegeerd in irrigatiemodus.",
    "ed_theme": "Thema",
    "ed_theme_auto": "Auto (volg Home Assistant)",
    "ed_theme_light": "Licht",
    "ed_theme_dark": "Donker",
    "ed_theme_helper": "Auto volgt het actieve HA-thema; kies licht of donker om de kaart vast te zetten.",
    "ed_accent": "Accentkleur",
    "ed_accent_helper": "Wordt gebruikt voor de positieve oordeelbadge en de vulling van de scoremeter.",
    "ed_bad": "Kleur voor negatief",
    "ed_bad_helper": "Wordt gebruikt voor de negatieve oordeelbadge en blokkerende voorspellingsdagen.",
    "ed_sections": "Secties",
    "ed_show_score_gauge": "Scoremeter tonen",
    "ed_show_score_gauge_helper": "Toont de score van 0–100 als horizontale balk.",
    "ed_show_reason": "Reden tonen",
    "ed_show_reason_helper": "Toont de leesbare reden achter het huidige oordeel.",
    "ed_show_last_washed": "Laatst gewassen tonen",
    "ed_show_last_washed_helper": "Toont hoe lang geleden het oppervlak voor het laatst als gewassen is gemarkeerd (bijv. \"3 dagen geleden\"), onder de reden. Verborgen tot de eerste wasbeurt is vastgelegd.",
    "ed_show_forecast_strip": "Voorspellingsstrook tonen",
    "ed_show_forecast_strip_helper": "Toont voorspellingstegels per dag onder het oordeel.",
    "ed_show_diagnostics": "Diagnostiek tonen",
    "ed_show_diagnostics_helper": "Voegt een diagnostiekblok toe (provider, totalen, temperaturen, enz.).",
    "ed_diagnostics_open": "Diagnostiek standaard geopend",
    "ed_diagnostics_open_helper": "Indien ingeschakeld, wordt de diagnostieksectie uitgeklapt weergegeven. Anders is deze standaard ingeklapt.",
    "ed_compact_mode": "Compacte modus",
    "ed_compact_mode_helper": "Verkleint marges en tekstgrootte voor compactere dashboards.",
    "ed_show_actions": "Actieknoppen tonen",
    "ed_show_actions_helper": "Voegt tikbare knoppen toe voor Markeer als gewassen / Uitstellen / Uitstel annuleren, gekoppeld aan de WashWise-services.",
    "reason_clear": "Geen belemmering",
    "reason_rain": "Regen",
    "reason_freeze": "Vorst",
    "reason_snow": "Sneeuw",
    "reason_wind": "Wind",
    "reason_bad_condition": "Slecht weer",
    "reason_bad_current_condition": "Slecht actueel weer",
    "reason_raining_now": "Het regent nu — natuurlijke reiniging",
    "reason_no_data": "Geen voorspellingsgegevens",
    "reason_snoozed": "Uitgesteld",
    "reason_unavailable": "Niet beschikbaar",
    "entity_can_wash": "Kan wassen",
  },
  "pl": {
    "card_not_configured": "Karta nie jest skonfigurowana.",
    "entity_not_found": "Nie znaleziono encji {entity}.",
    "unknown": "Nieznane",
    "badge_ok": "OK",
    "badge_no": "Nie",
    "badge_irrigate": "Nawadniaj",
    "badge_skip": "Pomiń",
    "badge_snoozed": "Drzemka",
    "badge_wash_now": "Myj teraz",
    "badge_not_yet": "Jeszcze nie",
    "lbl_reason": "Przyczyna:",
    "lbl_resumes": "Wznowienie:",
    "lbl_last_washed": "Ostatnie mycie:",
    "lbl_measured_rain": "Zmierzony deszcz:",
    "lbl_irrigation": "Nawadnianie:",
    "washed_too_recently": "Zbyt niedawno myte",
    "weather_washed_recently": "{weather} · niedawno myte",
    "rain_threshold_suffix": "/ próg {value}",
    "suppressed": "Wstrzymane",
    "irr_clear": "Brak deszczu w prognozie — nawadniaj",
    "irr_rain": "Deszcz w prognozie — pomiń",
    "irr_freeze": "Ryzyko mrozu — pomiń",
    "irr_snow": "Śnieg w prognozie — pomiń",
    "irr_bad_condition": "Zła pogoda — pomiń",
    "irr_bad_current_condition": "Zła bieżąca pogoda — pomiń",
    "irr_raining_now": "Teraz pada deszcz — pomiń",
    "irr_wind": "Silny wiatr — pomiń",
    "irr_gauge": "Zmierzony deszcz powyżej progu — pomiń",
    "diagnostics": "Diagnostyka",
    "diag_reason": "Przyczyna",
    "diag_score": "Wynik",
    "diag_days_until": "Dni do mycia",
    "today": "Dzisiaj",
    "diag_days_analyzed": "Przeanalizowane dni",
    "diag_hours_analyzed": "Przeanalizowane godziny",
    "diag_blocking_days": "Dni blokujące",
    "diag_min_days": "Min. liczba dni między myciami",
    "diag_days_since": "Dni od ostatniego mycia",
    "diag_total_precip": "Suma opadów",
    "diag_max_wind": "Maks. wiatr",
    "diag_freeze_risk": "Ryzyko mrozu",
    "yes": "Tak",
    "no": "Nie",
    "diag_worst_condition": "Najgorsze warunki",
    "diag_temperature": "Temperatura",
    "diag_weather_source": "Źródło pogody",
    "show_entity_details": "Pokaż szczegóły encji",
    "mark_washed": "Oznacz jako umyte",
    "clear_snooze": "Anuluj drzemkę",
    "snooze": "Włącz drzemkę",
    "confirm_mark_washed_named": "Oznaczyć {name} jako umyte teraz?",
    "confirm_mark_washed": "Oznaczyć jako umyte teraz?",
    "ed_source": "Źródło",
    "ed_entity": "Konfiguracja WashWise (wymagane)",
    "ed_no_entities": "Nie znaleziono encji WashWise. Najpierw dodaj integrację WashWise (Ustawienia → Urządzenia i usługi → Dodaj integrację → WashWise).",
    "ed_pick_entity": "— wybierz konfigurację WashWise —",
    "ed_entity_helper": "Wybierz konfigurację WashWise do wyświetlenia. Każdy wpis konfiguracji pojawia się jako osobna opcja.",
    "ed_title": "Tytuł (opcjonalnie)",
    "ed_title_placeholder": "Domyślnie nazwa przyjazna encji",
    "ed_title_helper": "Opcjonalne zastąpienie tytułu w nagłówku karty.",
    "ed_appearance": "Wygląd",
    "ed_mode": "Tryb karty",
    "ed_mode_wash": "Doradca mycia",
    "ed_mode_irrigation": "Nawadnianie ogrodu",
    "ed_mode_helper": "Tryb nawadniania zmienia etykiety znaczka werdyktu i pokazuje dane z deszczomierza, gdy są dostępne.",
    "ed_verdict_source": "Źródło werdyktu",
    "ed_vs_can_wash": "Można myć (tylko pogoda)",
    "ed_vs_should_wash": "Warto myć (pogoda + termin)",
    "ed_verdict_source_helper": "„Warto myć” pokazuje znaczek z trzema stanami: Myj teraz, Jeszcze nie (niedawno myte) lub Nie (pogoda blokuje). Ignorowane w trybie nawadniania.",
    "ed_theme": "Motyw",
    "ed_theme_auto": "Auto (zgodnie z Home Assistant)",
    "ed_theme_light": "Jasny",
    "ed_theme_dark": "Ciemny",
    "ed_theme_helper": "Auto dopasowuje się do aktywnego motywu HA; wybierz jasny lub ciemny, aby zablokować wygląd karty.",
    "ed_accent": "Kolor akcentu",
    "ed_accent_helper": "Używany dla pozytywnego znaczka werdyktu i wypełnienia wskaźnika wyniku.",
    "ed_bad": "Kolor negatywny",
    "ed_bad_helper": "Używany dla negatywnego znaczka werdyktu i dni prognozy blokujących mycie.",
    "ed_sections": "Sekcje",
    "ed_show_score_gauge": "Pokaż wskaźnik wyniku",
    "ed_show_score_gauge_helper": "Wyświetla wynik 0–100 jako poziomy pasek.",
    "ed_show_reason": "Pokaż przyczynę",
    "ed_show_reason_helper": "Wyświetla zrozumiałą przyczynę obecnego werdyktu.",
    "ed_show_last_washed": "Pokaż ostatnie mycie",
    "ed_show_last_washed_helper": "Pokazuje, ile czasu minęło od ostatniego oznaczenia powierzchni jako umytej (np. „3 dni temu”), pod przyczyną. Ukryte do zapisania pierwszego mycia.",
    "ed_show_forecast_strip": "Pokaż pasek prognozy",
    "ed_show_forecast_strip_helper": "Wyświetla kafelki prognozy dla poszczególnych dni pod werdyktem.",
    "ed_show_diagnostics": "Pokaż diagnostykę",
    "ed_show_diagnostics_helper": "Dodaje blok diagnostyczny (dostawca, sumy, temperatury itd.).",
    "ed_diagnostics_open": "Diagnostyka domyślnie rozwinięta",
    "ed_diagnostics_open_helper": "Po włączeniu sekcja diagnostyki jest domyślnie rozwinięta. W przeciwnym razie jest zwinięta.",
    "ed_compact_mode": "Tryb kompaktowy",
    "ed_compact_mode_helper": "Zmniejsza odstępy i rozmiar czcionek, aby pasować do bardziej zwartych pulpitów.",
    "ed_show_actions": "Pokaż przyciski akcji",
    "ed_show_actions_helper": "Dodaje przyciski Oznacz jako umyte / Włącz drzemkę / Anuluj drzemkę połączone z usługami WashWise.",
    "reason_clear": "Brak przeszkód",
    "reason_rain": "Deszcz",
    "reason_freeze": "Mróz",
    "reason_snow": "Śnieg",
    "reason_wind": "Wiatr",
    "reason_bad_condition": "Zła pogoda",
    "reason_bad_current_condition": "Zła bieżąca pogoda",
    "reason_raining_now": "Teraz pada deszcz — naturalne czyszczenie",
    "reason_no_data": "Brak danych prognozy",
    "reason_snoozed": "Drzemka",
    "reason_unavailable": "Niedostępne",
    "entity_can_wash": "Można myć",
  },
  "pt": {
    "card_not_configured": "Cartão não configurado.",
    "entity_not_found": "Entidade {entity} não encontrada.",
    "unknown": "Desconhecido",
    "badge_ok": "OK",
    "badge_no": "Não",
    "badge_irrigate": "Irrigar",
    "badge_skip": "Pular",
    "badge_snoozed": "Adiado",
    "badge_wash_now": "Lavar agora",
    "badge_not_yet": "Ainda não",
    "lbl_reason": "Motivo:",
    "lbl_resumes": "Retomada:",
    "lbl_last_washed": "Última lavagem:",
    "lbl_measured_rain": "Chuva medida:",
    "lbl_irrigation": "Irrigação:",
    "washed_too_recently": "Lavado muito recentemente",
    "weather_washed_recently": "{weather} · lavado recentemente",
    "rain_threshold_suffix": "/ limite de {value}",
    "suppressed": "Suprimido",
    "irr_clear": "Sem chuva na previsão — irrigar",
    "irr_rain": "Chuva na previsão — pular",
    "irr_freeze": "Risco de congelamento — pular",
    "irr_snow": "Neve na previsão — pular",
    "irr_bad_condition": "Tempo ruim — pular",
    "irr_bad_current_condition": "Tempo ruim atual — pular",
    "irr_raining_now": "Chovendo agora — pular",
    "irr_wind": "Vento forte — pular",
    "irr_gauge": "Chuva medida acima do limite — pular",
    "diagnostics": "Diagnóstico",
    "diag_reason": "Motivo",
    "diag_score": "Pontuação",
    "diag_days_until": "Dias até a lavagem",
    "today": "Hoje",
    "diag_days_analyzed": "Dias analisados",
    "diag_hours_analyzed": "Horas analisadas",
    "diag_blocking_days": "Dias de bloqueio",
    "diag_min_days": "Mín. de dias entre lavagens",
    "diag_days_since": "Dias desde a última lavagem",
    "diag_total_precip": "Precipitação total",
    "diag_max_wind": "Vento máx.",
    "diag_freeze_risk": "Risco de congelamento",
    "yes": "Sim",
    "no": "Não",
    "diag_worst_condition": "Pior condição",
    "diag_temperature": "Temperatura",
    "diag_weather_source": "Fonte meteorológica",
    "show_entity_details": "Mostrar detalhes da entidade",
    "mark_washed": "Marcar como lavado",
    "clear_snooze": "Cancelar adiamento",
    "snooze": "Adiar",
    "confirm_mark_washed_named": "Marcar {name} como lavado agora?",
    "confirm_mark_washed": "Marcar como lavado agora?",
    "ed_source": "Fonte",
    "ed_entity": "Configuração do WashWise (obrigatório)",
    "ed_no_entities": "Nenhuma entidade WashWise encontrada. Adicione primeiro a integração WashWise (Configurações → Dispositivos e serviços → Adicionar integração → WashWise).",
    "ed_pick_entity": "— escolha uma configuração do WashWise —",
    "ed_entity_helper": "Selecione a configuração do WashWise a exibir. Cada entrada de configuração aparece como uma opção própria.",
    "ed_title": "Título (opcional)",
    "ed_title_placeholder": "Por padrão, o nome amigável da entidade",
    "ed_title_helper": "Substituição opcional do título do cabeçalho do cartão.",
    "ed_appearance": "Aparência",
    "ed_mode": "Modo do cartão",
    "ed_mode_wash": "Assistente de lavagem",
    "ed_mode_irrigation": "Irrigação de jardim",
    "ed_mode_helper": "O modo de irrigação altera os rótulos do selo do veredito e mostra os dados do pluviômetro quando disponíveis.",
    "ed_verdict_source": "Fonte do veredito",
    "ed_vs_can_wash": "Pode lavar (apenas o tempo)",
    "ed_vs_should_wash": "Deve lavar (tempo + intervalo)",
    "ed_verdict_source_helper": "\"Deve lavar\" mostra um selo de três estados: Lavar agora, Ainda não (lavado recentemente) ou Não (o tempo bloqueia). Ignorado no modo de irrigação.",
    "ed_theme": "Tema",
    "ed_theme_auto": "Auto (seguir o Home Assistant)",
    "ed_theme_light": "Claro",
    "ed_theme_dark": "Escuro",
    "ed_theme_helper": "Auto acompanha o tema ativo do HA; escolha claro ou escuro para fixar o cartão.",
    "ed_accent": "Cor de destaque",
    "ed_accent_helper": "Usada no selo de veredito positivo e no preenchimento do indicador de pontuação.",
    "ed_bad": "Cor negativa",
    "ed_bad_helper": "Usada no selo de veredito negativo e nos dias de previsão que bloqueiam.",
    "ed_sections": "Seções",
    "ed_show_score_gauge": "Mostrar indicador de pontuação",
    "ed_show_score_gauge_helper": "Exibe a pontuação de 0–100 como uma barra horizontal.",
    "ed_show_reason": "Mostrar motivo",
    "ed_show_reason_helper": "Exibe o motivo legível por trás do veredito atual.",
    "ed_show_last_washed": "Mostrar última lavagem",
    "ed_show_last_washed_helper": "Mostra há quanto tempo a superfície foi marcada como lavada pela última vez (p. ex. \"há 3 dias\"), abaixo do motivo. Oculto até a primeira lavagem ser registrada.",
    "ed_show_forecast_strip": "Mostrar faixa de previsão",
    "ed_show_forecast_strip_helper": "Exibe blocos de previsão por dia abaixo do veredito.",
    "ed_show_diagnostics": "Mostrar diagnóstico",
    "ed_show_diagnostics_helper": "Acrescenta um bloco de diagnóstico (provedor, totais, temperaturas etc.).",
    "ed_diagnostics_open": "Diagnóstico aberto por padrão",
    "ed_diagnostics_open_helper": "Quando ativado, a seção de diagnóstico começa expandida. Caso contrário, começa recolhida.",
    "ed_compact_mode": "Modo compacto",
    "ed_compact_mode_helper": "Reduz espaçamentos e fontes para caber em painéis mais compactos.",
    "ed_show_actions": "Mostrar botões de ação",
    "ed_show_actions_helper": "Acrescenta botões Marcar como lavado / Adiar / Cancelar adiamento ligados aos serviços do WashWise.",
    "reason_clear": "Limpo",
    "reason_rain": "Chuva",
    "reason_freeze": "Congelamento",
    "reason_snow": "Neve",
    "reason_wind": "Vento",
    "reason_bad_condition": "Tempo ruim",
    "reason_bad_current_condition": "Tempo ruim atual",
    "reason_raining_now": "Chovendo agora — limpeza natural",
    "reason_no_data": "Sem dados de previsão",
    "reason_snoozed": "Adiado",
    "reason_unavailable": "Indisponível",
    "entity_can_wash": "Pode lavar",
  },
  "ro": {
    "card_not_configured": "Cardul nu este configurat.",
    "entity_not_found": "Entitatea {entity} nu a fost găsită.",
    "unknown": "Necunoscut",
    "badge_ok": "OK",
    "badge_no": "Nu",
    "badge_irrigate": "Irigați",
    "badge_skip": "Omiteți",
    "badge_snoozed": "Amânat",
    "badge_wash_now": "Spălați acum",
    "badge_not_yet": "Încă nu",
    "lbl_reason": "Motiv:",
    "lbl_resumes": "Reluare:",
    "lbl_last_washed": "Ultima spălare:",
    "lbl_measured_rain": "Precipitații măsurate:",
    "lbl_irrigation": "Irigare:",
    "washed_too_recently": "Spălat prea recent",
    "weather_washed_recently": "{weather} · spălat recent",
    "rain_threshold_suffix": "/ prag {value}",
    "suppressed": "Suprimat",
    "irr_clear": "Fără ploaie în prognoză — irigați",
    "irr_rain": "Ploaie în prognoză — omiteți",
    "irr_freeze": "Risc de îngheț — omiteți",
    "irr_snow": "Ninsoare în prognoză — omiteți",
    "irr_bad_condition": "Vreme nefavorabilă — omiteți",
    "irr_bad_current_condition": "Vreme curentă nefavorabilă — omiteți",
    "irr_raining_now": "Plouă acum — omiteți",
    "irr_wind": "Vânt puternic — omiteți",
    "irr_gauge": "Precipitații măsurate peste prag — omiteți",
    "diagnostics": "Diagnosticare",
    "diag_reason": "Motiv",
    "diag_score": "Scor",
    "diag_days_until": "Zile până la spălare",
    "today": "Astăzi",
    "diag_days_analyzed": "Zile analizate",
    "diag_hours_analyzed": "Ore analizate",
    "diag_blocking_days": "Zile blocante",
    "diag_min_days": "Zile min. între spălări",
    "diag_days_since": "Zile de la ultima spălare",
    "diag_total_precip": "Total precipitații",
    "diag_max_wind": "Vânt maxim",
    "diag_freeze_risk": "Risc de îngheț",
    "yes": "Da",
    "no": "Nu",
    "diag_worst_condition": "Cea mai severă condiție",
    "diag_temperature": "Temperatură",
    "diag_weather_source": "Sursă meteo",
    "show_entity_details": "Afișează detaliile entității",
    "mark_washed": "Marchează ca spălat",
    "clear_snooze": "Anulare amânare",
    "snooze": "Amânare",
    "confirm_mark_washed_named": "Marcați {name} ca spălat acum?",
    "confirm_mark_washed": "Marcați ca spălat acum?",
    "ed_source": "Sursă",
    "ed_entity": "Configurare WashWise (obligatoriu)",
    "ed_no_entities": "Nu s-au găsit entități WashWise. Adăugați mai întâi integrarea WashWise (Configurare → Dispozitive și servicii → Adaugă integrare → WashWise).",
    "ed_pick_entity": "— alegeți o configurare WashWise —",
    "ed_entity_helper": "Selectați configurarea WashWise de afișat. Fiecare intrare de configurare apare ca opțiune separată.",
    "ed_title": "Titlu (opțional)",
    "ed_title_placeholder": "Implicit: numele afișat al entității",
    "ed_title_helper": "Înlocuire opțională a titlului din antetul cardului.",
    "ed_appearance": "Aspect",
    "ed_mode": "Mod card",
    "ed_mode_wash": "Consultant de spălare",
    "ed_mode_irrigation": "Irigare grădină",
    "ed_mode_helper": "Modul irigare redenumește insigna verdictului și afișează datele pluviometrului, când sunt disponibile.",
    "ed_verdict_source": "Sursa verdictului",
    "ed_vs_can_wash": "Poate spăla (doar vremea)",
    "ed_vs_should_wash": "Ar trebui spălat (vreme + moment)",
    "ed_verdict_source_helper": "„Ar trebui spălat” afișează o insignă cu trei stări: Spălați acum, Încă nu (spălat recent) sau Nu (vremea o blochează). Ignorat în modul irigare.",
    "ed_theme": "Temă",
    "ed_theme_auto": "Automat (urmează Home Assistant)",
    "ed_theme_light": "Luminat",
    "ed_theme_dark": "Întunecat",
    "ed_theme_helper": "Automat se potrivește temei active din HA; alegeți Luminat sau Întunecat pentru a fixa aspectul cardului.",
    "ed_accent": "Culoare de accent",
    "ed_accent_helper": "Folosită pentru insigna verdictului pozitiv și umplerea indicatorului de scor.",
    "ed_bad": "Culoare negativă",
    "ed_bad_helper": "Folosită pentru insigna verdictului negativ și pentru zilele de prognoză blocante.",
    "ed_sections": "Secțiuni",
    "ed_show_score_gauge": "Afișează indicatorul de scor",
    "ed_show_score_gauge_helper": "Afișează scorul 0–100 ca bară orizontală.",
    "ed_show_reason": "Afișează motivul",
    "ed_show_reason_helper": "Afișează motivul, pe înțelesul utilizatorului, din spatele verdictului curent.",
    "ed_show_last_washed": "Afișează ultima spălare",
    "ed_show_last_washed_helper": "Afișează cât timp a trecut de când suprafața a fost marcată ultima dată ca spălată (de ex. „acum 3 zile”), sub motiv. Ascuns până la înregistrarea primei spălări.",
    "ed_show_forecast_strip": "Afișează banda de prognoză",
    "ed_show_forecast_strip_helper": "Afișează casete de prognoză pe zile sub verdict.",
    "ed_show_diagnostics": "Afișează diagnosticarea",
    "ed_show_diagnostics_helper": "Adaugă un bloc de diagnosticare (furnizor, totaluri, temperaturi etc.).",
    "ed_diagnostics_open": "Diagnosticare deschisă implicit",
    "ed_diagnostics_open_helper": "Când este activat, secțiunea de diagnosticare începe extinsă. Altfel începe restrânsă.",
    "ed_compact_mode": "Mod compact",
    "ed_compact_mode_helper": "Reduce spațierile și tipografia pentru tablouri de bord mai dense.",
    "ed_show_actions": "Afișează butoanele de acțiune",
    "ed_show_actions_helper": "Adaugă butoane tactile Marchează ca spălat / Amânare / Anulare amânare, conectate la serviciile WashWise.",
    "reason_clear": "Senin",
    "reason_rain": "Ploaie",
    "reason_freeze": "Îngheț",
    "reason_snow": "Ninsoare",
    "reason_wind": "Vânt",
    "reason_bad_condition": "Condiții meteo nefavorabile",
    "reason_bad_current_condition": "Condiții meteo curente nefavorabile",
    "reason_raining_now": "Plouă acum — curățare naturală",
    "reason_no_data": "Lipsă date din prognoză",
    "reason_snoozed": "Amânat",
    "reason_unavailable": "Indisponibil",
    "entity_can_wash": "Poate spăla",
  },
  "ru": {
    "card_not_configured": "Карточка не настроена.",
    "entity_not_found": "Объект {entity} не найден.",
    "unknown": "Неизвестно",
    "badge_ok": "ОК",
    "badge_no": "Нет",
    "badge_irrigate": "Поливайте",
    "badge_skip": "Пропустите",
    "badge_snoozed": "Отложено",
    "badge_wash_now": "Мойте сейчас",
    "badge_not_yet": "Пока нет",
    "lbl_reason": "Причина:",
    "lbl_resumes": "Возобновление:",
    "lbl_last_washed": "Последнее мытьё:",
    "lbl_measured_rain": "Измеренные осадки:",
    "lbl_irrigation": "Полив:",
    "washed_too_recently": "Мыли слишком недавно",
    "weather_washed_recently": "{weather} · недавно мыли",
    "rain_threshold_suffix": "/ порог {value}",
    "suppressed": "Подавлено",
    "irr_clear": "Дождя в прогнозе нет — поливайте",
    "irr_rain": "Дождь в прогнозе — пропустите",
    "irr_freeze": "Риск заморозков — пропустите",
    "irr_snow": "Снег в прогнозе — пропустите",
    "irr_bad_condition": "Плохая погода — пропустите",
    "irr_bad_current_condition": "Плохая текущая погода — пропустите",
    "irr_raining_now": "Сейчас идёт дождь — пропустите",
    "irr_wind": "Сильный ветер — пропустите",
    "irr_gauge": "Измеренные осадки выше порога — пропустите",
    "diagnostics": "Диагностика",
    "diag_reason": "Причина",
    "diag_score": "Оценка",
    "diag_days_until": "Дней до мытья",
    "today": "Сегодня",
    "diag_days_analyzed": "Проанализировано дней",
    "diag_hours_analyzed": "Проанализировано часов",
    "diag_blocking_days": "Блокирующие дни",
    "diag_min_days": "Мин. дней между мойками",
    "diag_days_since": "Дней с последнего мытья",
    "diag_total_precip": "Всего осадков",
    "diag_max_wind": "Макс. ветер",
    "diag_freeze_risk": "Риск заморозков",
    "yes": "Да",
    "no": "Нет",
    "diag_worst_condition": "Худшее погодное условие",
    "diag_temperature": "Температура",
    "diag_weather_source": "Источник погоды",
    "show_entity_details": "Показать сведения об объекте",
    "mark_washed": "Отметить вымытым",
    "clear_snooze": "Отменить откладывание",
    "snooze": "Отложить",
    "confirm_mark_washed_named": "Отметить «{name}» как вымытое сейчас?",
    "confirm_mark_washed": "Отметить как вымытое сейчас?",
    "ed_source": "Источник",
    "ed_entity": "Конфигурация WashWise (обязательно)",
    "ed_no_entities": "Объекты WashWise не найдены. Сначала добавьте интеграцию WashWise (Настройки → Устройства и службы → Добавить интеграцию → WashWise).",
    "ed_pick_entity": "— выберите конфигурацию WashWise —",
    "ed_entity_helper": "Выберите конфигурацию WashWise для отображения. Каждая запись конфигурации отображается как отдельный вариант.",
    "ed_title": "Заголовок (необязательно)",
    "ed_title_placeholder": "По умолчанию — отображаемое имя объекта",
    "ed_title_helper": "Необязательная замена заголовка карточки.",
    "ed_appearance": "Внешний вид",
    "ed_mode": "Режим карточки",
    "ed_mode_wash": "Советник по мытью",
    "ed_mode_irrigation": "Садовый полив",
    "ed_mode_helper": "Режим полива меняет подписи на значке вердикта и показывает данные дождемера, если они доступны.",
    "ed_verdict_source": "Источник вердикта",
    "ed_vs_can_wash": "Можно мыть (только погода)",
    "ed_vs_should_wash": "Стоит мыть (погода + сроки)",
    "ed_verdict_source_helper": "«Стоит мыть» показывает значок с тремя вариантами: «Мойте сейчас», «Пока нет» (недавно мыли) или «Нет» (мешает погода). В режиме полива игнорируется.",
    "ed_theme": "Тема",
    "ed_theme_auto": "Авто (как в Home Assistant)",
    "ed_theme_light": "Светлая",
    "ed_theme_dark": "Тёмная",
    "ed_theme_helper": "«Авто» использует активную тему HA; выберите светлую или тёмную, чтобы зафиксировать вид карточки.",
    "ed_accent": "Акцентный цвет",
    "ed_accent_helper": "Используется для значка положительного вердикта и заливки шкалы оценки.",
    "ed_bad": "Цвет «плохо»",
    "ed_bad_helper": "Используется для значка отрицательного вердикта и блокирующих дней прогноза.",
    "ed_sections": "Разделы",
    "ed_show_score_gauge": "Показывать шкалу оценки",
    "ed_show_score_gauge_helper": "Отображать оценку 0–100 в виде горизонтальной шкалы.",
    "ed_show_reason": "Показывать причину",
    "ed_show_reason_helper": "Отображать понятную причину текущего вердикта.",
    "ed_show_last_washed": "Показывать последнее мытьё",
    "ed_show_last_washed_helper": "Показывать под причиной, как давно поверхность была отмечена вымытой в последний раз (например, «3 дня назад»). Скрыто, пока не записано первое мытьё.",
    "ed_show_forecast_strip": "Показывать полосу прогноза",
    "ed_show_forecast_strip_helper": "Отображать плитки прогноза по дням под вердиктом.",
    "ed_show_diagnostics": "Показывать диагностику",
    "ed_show_diagnostics_helper": "Добавить блок диагностики (источник, суммы, температуры и т. д.).",
    "ed_diagnostics_open": "Диагностика развёрнута по умолчанию",
    "ed_diagnostics_open_helper": "Если включено, раздел диагностики изначально развёрнут. Иначе он свёрнут.",
    "ed_compact_mode": "Компактный режим",
    "ed_compact_mode_helper": "Уменьшить отступы и шрифты для более плотных панелей.",
    "ed_show_actions": "Показывать кнопки действий",
    "ed_show_actions_helper": "Добавить кнопки «Отметить вымытым» / «Отложить» / «Отменить откладывание», связанные со службами WashWise.",
    "reason_clear": "Ясно",
    "reason_rain": "Дождь",
    "reason_freeze": "Заморозки",
    "reason_snow": "Снег",
    "reason_wind": "Ветер",
    "reason_bad_condition": "Плохая погода",
    "reason_bad_current_condition": "Плохая текущая погода",
    "reason_raining_now": "Сейчас идёт дождь — естественная очистка",
    "reason_no_data": "Нет данных прогноза",
    "reason_snoozed": "Отложено",
    "reason_unavailable": "Недоступно",
    "entity_can_wash": "Можно мыть",
  },
  "sk": {
    "card_not_configured": "Karta nie je nakonfigurovaná.",
    "entity_not_found": "Entita {entity} sa nenašla.",
    "unknown": "Neznámy",
    "badge_ok": "OK",
    "badge_no": "Nie",
    "badge_irrigate": "Zavlažujte",
    "badge_skip": "Vynechajte",
    "badge_snoozed": "Odložené",
    "badge_wash_now": "Umyte teraz",
    "badge_not_yet": "Ešte nie",
    "lbl_reason": "Dôvod:",
    "lbl_resumes": "Obnovenie:",
    "lbl_last_washed": "Naposledy umyté:",
    "lbl_measured_rain": "Namerané zrážky:",
    "lbl_irrigation": "Zavlažovanie:",
    "washed_too_recently": "Umyté príliš nedávno",
    "weather_washed_recently": "{weather} · nedávno umyté",
    "rain_threshold_suffix": "/ prah {value}",
    "suppressed": "Potlačené",
    "irr_clear": "Bez dažďa v predpovedi — zavlažujte",
    "irr_rain": "Dážď v predpovedi — vynechajte",
    "irr_freeze": "Riziko mrazu — vynechajte",
    "irr_snow": "Sneh v predpovedi — vynechajte",
    "irr_bad_condition": "Zlé počasie — vynechajte",
    "irr_bad_current_condition": "Zlé aktuálne počasie — vynechajte",
    "irr_raining_now": "Práve prší — vynechajte",
    "irr_wind": "Silný vietor — vynechajte",
    "irr_gauge": "Namerané zrážky nad prahom — vynechajte",
    "diagnostics": "Diagnostika",
    "diag_reason": "Dôvod",
    "diag_score": "Skóre",
    "diag_days_until": "Dni do umytia",
    "today": "Dnes",
    "diag_days_analyzed": "Analyzované dni",
    "diag_hours_analyzed": "Analyzované hodiny",
    "diag_blocking_days": "Blokujúce dni",
    "diag_min_days": "Min. dní medzi umytiami",
    "diag_days_since": "Dni od posledného umytia",
    "diag_total_precip": "Zrážky celkom",
    "diag_max_wind": "Max. vietor",
    "diag_freeze_risk": "Riziko mrazu",
    "yes": "Áno",
    "no": "Nie",
    "diag_worst_condition": "Najhoršie počasie",
    "diag_temperature": "Teplota",
    "diag_weather_source": "Zdroj počasia",
    "show_entity_details": "Zobraziť podrobnosti entity",
    "mark_washed": "Označiť ako umyté",
    "clear_snooze": "Zrušiť odloženie",
    "snooze": "Odložiť",
    "confirm_mark_washed_named": "Označiť {name} ako umyté teraz?",
    "confirm_mark_washed": "Označiť ako umyté teraz?",
    "ed_source": "Zdroj",
    "ed_entity": "Konfigurácia WashWise (povinné)",
    "ed_no_entities": "Nenašli sa žiadne entity WashWise. Najprv pridajte integráciu WashWise (Nastavenia → Zariadenia a služby → Pridať integráciu → WashWise).",
    "ed_pick_entity": "— vyberte konfiguráciu WashWise —",
    "ed_entity_helper": "Vyberte konfiguráciu WashWise, ktorá sa má zobraziť. Každý záznam konfigurácie sa zobrazí ako samostatná možnosť.",
    "ed_title": "Názov (voliteľné)",
    "ed_title_placeholder": "Predvolene sa použije zobrazovaný názov entity",
    "ed_title_helper": "Voliteľné prepísanie názvu v hlavičke karty.",
    "ed_appearance": "Vzhľad",
    "ed_mode": "Režim karty",
    "ed_mode_wash": "Poradca pre umývanie",
    "ed_mode_irrigation": "Záhradné zavlažovanie",
    "ed_mode_helper": "Režim zavlažovania premenuje odznak verdiktu a zobrazí údaje z dažďomera, ak sú k dispozícii.",
    "ed_verdict_source": "Zdroj verdiktu",
    "ed_vs_can_wash": "Možno umyť (iba počasie)",
    "ed_vs_should_wash": "Treba umyť (počasie + načasovanie)",
    "ed_verdict_source_helper": "„Treba umyť“ zobrazí odznak s tromi stavmi: Umyte teraz, Ešte nie (nedávno umyté) alebo Nie (počasie bráni umytiu). V režime zavlažovania sa ignoruje.",
    "ed_theme": "Téma",
    "ed_theme_auto": "Automaticky (podľa Home Assistant)",
    "ed_theme_light": "Svetlá",
    "ed_theme_dark": "Tmavá",
    "ed_theme_helper": "Automaticky sa riadi aktívnou témou HA; vyberte svetlú alebo tmavú, aby ste vzhľad karty zafixovali.",
    "ed_accent": "Farba zvýraznenia",
    "ed_accent_helper": "Používa sa pre odznak pozitívneho verdiktu a výplň ukazovateľa skóre.",
    "ed_bad": "Farba negatívneho stavu",
    "ed_bad_helper": "Používa sa pre odznak negatívneho verdiktu a blokujúce dni predpovede.",
    "ed_sections": "Sekcie",
    "ed_show_score_gauge": "Zobraziť ukazovateľ skóre",
    "ed_show_score_gauge_helper": "Zobrazí skóre 0–100 ako vodorovný pruh.",
    "ed_show_reason": "Zobraziť dôvod",
    "ed_show_reason_helper": "Zobrazí zrozumiteľný dôvod aktuálneho verdiktu.",
    "ed_show_last_washed": "Zobraziť posledné umytie",
    "ed_show_last_washed_helper": "Pod dôvodom zobrazí, ako dávno bol povrch naposledy označený ako umytý (napr. „pred 3 dňami“). Skryté, kým sa nezaznamená prvé umytie.",
    "ed_show_forecast_strip": "Zobraziť pás predpovede",
    "ed_show_forecast_strip_helper": "Zobrazí dlaždice predpovede po dňoch pod verdiktom.",
    "ed_show_diagnostics": "Zobraziť diagnostiku",
    "ed_show_diagnostics_helper": "Pridá blok diagnostiky (poskytovateľ, súčty, teploty atď.).",
    "ed_diagnostics_open": "Diagnostika predvolene otvorená",
    "ed_diagnostics_open_helper": "Ak je zapnuté, sekcia diagnostiky sa zobrazí rozbalená. Inak sa zobrazí zbalená.",
    "ed_compact_mode": "Kompaktný režim",
    "ed_compact_mode_helper": "Zmenší odsadenia a typografiu pre hustejšie panely.",
    "ed_show_actions": "Zobraziť tlačidlá akcií",
    "ed_show_actions_helper": "Pridá tlačidlá Označiť ako umyté / Odložiť / Zrušiť odloženie napojené na služby WashWise.",
    "reason_clear": "Bez prekážok",
    "reason_rain": "Dážď",
    "reason_freeze": "Mráz",
    "reason_snow": "Sneh",
    "reason_wind": "Vietor",
    "reason_bad_condition": "Zlé počasie",
    "reason_bad_current_condition": "Zlé aktuálne počasie",
    "reason_raining_now": "Práve prší — prirodzené čistenie",
    "reason_no_data": "Žiadne dáta predpovede",
    "reason_snoozed": "Odložené",
    "reason_unavailable": "Nedostupné",
    "entity_can_wash": "Možno umyť",
  },
  "sv": {
    "card_not_configured": "Kortet har inte konfigurerats.",
    "entity_not_found": "Entiteten {entity} hittades inte.",
    "unknown": "Okänd",
    "badge_ok": "OK",
    "badge_no": "Nej",
    "badge_irrigate": "Bevattna",
    "badge_skip": "Hoppa över",
    "badge_snoozed": "Pausad",
    "badge_wash_now": "Tvätta nu",
    "badge_not_yet": "Inte än",
    "lbl_reason": "Orsak:",
    "lbl_resumes": "Återupptas:",
    "lbl_last_washed": "Senast tvättad:",
    "lbl_measured_rain": "Uppmätt regn:",
    "lbl_irrigation": "Bevattning:",
    "washed_too_recently": "Tvättad för kort tid sedan",
    "weather_washed_recently": "{weather} · nyligen tvättad",
    "rain_threshold_suffix": "/ tröskel {value}",
    "suppressed": "Undertryckt",
    "irr_clear": "Inget regn i prognosen — bevattna",
    "irr_rain": "Regn i prognosen — hoppa över",
    "irr_freeze": "Frostrisk — hoppa över",
    "irr_snow": "Snö i prognosen — hoppa över",
    "irr_bad_condition": "Dåligt väder — hoppa över",
    "irr_bad_current_condition": "Dåligt väder just nu — hoppa över",
    "irr_raining_now": "Regnar nu — hoppa över",
    "irr_wind": "Hård vind — hoppa över",
    "irr_gauge": "Uppmätt regn över tröskeln — hoppa över",
    "diagnostics": "Diagnostik",
    "diag_reason": "Orsak",
    "diag_score": "Poäng",
    "diag_days_until": "Dagar till tvätt",
    "today": "Idag",
    "diag_days_analyzed": "Analyserade dagar",
    "diag_hours_analyzed": "Analyserade timmar",
    "diag_blocking_days": "Blockerande dagar",
    "diag_min_days": "Min. dagar mellan tvättar",
    "diag_days_since": "Dagar sedan senaste tvätt",
    "diag_total_precip": "Total nederbörd",
    "diag_max_wind": "Max vind",
    "diag_freeze_risk": "Frostrisk",
    "yes": "Ja",
    "no": "Nej",
    "diag_worst_condition": "Värsta väderförhållande",
    "diag_temperature": "Temperatur",
    "diag_weather_source": "Väderkälla",
    "show_entity_details": "Visa entitetsdetaljer",
    "mark_washed": "Markera som tvättad",
    "clear_snooze": "Avbryt paus",
    "snooze": "Pausa",
    "confirm_mark_washed_named": "Markera {name} som tvättad nu?",
    "confirm_mark_washed": "Markera som tvättad nu?",
    "ed_source": "Källa",
    "ed_entity": "WashWise-konfiguration (obligatoriskt)",
    "ed_no_entities": "Inga WashWise-entiteter hittades. Lägg först till WashWise-integrationen (Inställningar → Enheter och tjänster → Lägg till integration → WashWise).",
    "ed_pick_entity": "— välj en WashWise-konfiguration —",
    "ed_entity_helper": "Välj vilken WashWise-konfiguration som ska visas. Varje konfigurationspost visas som ett eget alternativ.",
    "ed_title": "Titel (valfritt)",
    "ed_title_placeholder": "Standard är entitetens visningsnamn",
    "ed_title_helper": "Valfri åsidosättning av kortets rubrik.",
    "ed_appearance": "Utseende",
    "ed_mode": "Kortläge",
    "ed_mode_wash": "Tvättrådgivare",
    "ed_mode_irrigation": "Trädgårdsbevattning",
    "ed_mode_helper": "Bevattningsläget byter namn på bedömningsmärket och visar data från regnmätaren när sådan finns.",
    "ed_verdict_source": "Bedömningskälla",
    "ed_vs_can_wash": "Kan tvätta (endast väder)",
    "ed_vs_should_wash": "Bör tvätta (väder + tidpunkt)",
    "ed_verdict_source_helper": "”Bör tvätta” visar ett märke med tre lägen: Tvätta nu, Inte än (nyligen tvättad) eller Nej (vädret hindrar). Ignoreras i bevattningsläge.",
    "ed_theme": "Tema",
    "ed_theme_auto": "Auto (följ Home Assistant)",
    "ed_theme_light": "Ljust",
    "ed_theme_dark": "Mörkt",
    "ed_theme_helper": "Auto följer det aktiva HA-temat; välj ljust eller mörkt för att låsa kortets utseende.",
    "ed_accent": "Accentfärg",
    "ed_accent_helper": "Används för märket vid positiv bedömning och fyllningen i poängmätaren.",
    "ed_bad": "Negativ färg",
    "ed_bad_helper": "Används för märket vid negativ bedömning och för blockerande prognosdagar.",
    "ed_sections": "Avsnitt",
    "ed_show_score_gauge": "Visa poängmätare",
    "ed_show_score_gauge_helper": "Visar poängen 0–100 som en horisontell stapel.",
    "ed_show_reason": "Visa orsak",
    "ed_show_reason_helper": "Visar den lättförståeliga orsaken bakom den aktuella bedömningen.",
    "ed_show_last_washed": "Visa senast tvättad",
    "ed_show_last_washed_helper": "Visar under orsaken hur länge sedan ytan senast markerades som tvättad (t.ex. ”för 3 dagar sedan”). Dold tills den första tvätten har registrerats.",
    "ed_show_forecast_strip": "Visa prognosremsa",
    "ed_show_forecast_strip_helper": "Visar prognosrutor per dag under bedömningen.",
    "ed_show_diagnostics": "Visa diagnostik",
    "ed_show_diagnostics_helper": "Lägger till ett diagnostikblock (leverantör, summor, temperaturer m.m.).",
    "ed_diagnostics_open": "Diagnostik öppen som standard",
    "ed_diagnostics_open_helper": "När detta är aktiverat visas diagnostikavsnittet expanderat. Annars visas det hopfällt.",
    "ed_compact_mode": "Kompakt läge",
    "ed_compact_mode_helper": "Minskar marginaler och typografi för tätare instrumentpaneler.",
    "ed_show_actions": "Visa åtgärdsknappar",
    "ed_show_actions_helper": "Lägger till tryckbara knappar för Markera som tvättad / Pausa / Avbryt paus, kopplade till WashWise-tjänsterna.",
    "reason_clear": "Klart",
    "reason_rain": "Regn",
    "reason_freeze": "Frost",
    "reason_snow": "Snö",
    "reason_wind": "Vind",
    "reason_bad_condition": "Dåligt väder",
    "reason_bad_current_condition": "Dåligt väder just nu",
    "reason_raining_now": "Regnar nu — naturlig rengöring",
    "reason_no_data": "Inga prognosdata",
    "reason_snoozed": "Pausad",
    "reason_unavailable": "Otillgänglig",
    "entity_can_wash": "Kan tvätta",
  },
  "tr": {
    "card_not_configured": "Kart yapılandırılmadı.",
    "entity_not_found": "{entity} varlığı bulunamadı.",
    "unknown": "Bilinmiyor",
    "badge_ok": "Evet",
    "badge_no": "Hayır",
    "badge_irrigate": "Sulayın",
    "badge_skip": "Atlayın",
    "badge_snoozed": "Ertelendi",
    "badge_wash_now": "Şimdi yıkayın",
    "badge_not_yet": "Henüz değil",
    "lbl_reason": "Neden:",
    "lbl_resumes": "Devam edecek:",
    "lbl_last_washed": "Son yıkama:",
    "lbl_measured_rain": "Ölçülen yağmur:",
    "lbl_irrigation": "Sulama:",
    "washed_too_recently": "Çok yakın zamanda yıkandı",
    "weather_washed_recently": "{weather} · yakın zamanda yıkandı",
    "rain_threshold_suffix": "/ {value} eşik",
    "suppressed": "Bastırıldı",
    "irr_clear": "Tahminde yağmur yok — sulayın",
    "irr_rain": "Tahminde yağmur var — atlayın",
    "irr_freeze": "Donma riski — atlayın",
    "irr_snow": "Tahminde kar var — atlayın",
    "irr_bad_condition": "Kötü hava — atlayın",
    "irr_bad_current_condition": "Mevcut hava kötü — atlayın",
    "irr_raining_now": "Şu anda yağmur yağıyor — atlayın",
    "irr_wind": "Güçlü rüzgar — atlayın",
    "irr_gauge": "Ölçülen yağmur eşiğin üzerinde — atlayın",
    "diagnostics": "Tanılama",
    "diag_reason": "Neden",
    "diag_score": "Puan",
    "diag_days_until": "Olası yıkamaya kalan gün",
    "today": "Bugün",
    "diag_days_analyzed": "Analiz edilen gün",
    "diag_hours_analyzed": "Analiz edilen saat",
    "diag_blocking_days": "Engelleyen günler",
    "diag_min_days": "Yıkamalar arası en az gün",
    "diag_days_since": "Son yıkamadan bu yana geçen gün",
    "diag_total_precip": "Toplam yağış",
    "diag_max_wind": "Maks. rüzgar",
    "diag_freeze_risk": "Donma riski",
    "yes": "Evet",
    "no": "Hayır",
    "diag_worst_condition": "En kötü koşul",
    "diag_temperature": "Sıcaklık",
    "diag_weather_source": "Hava durumu kaynağı",
    "show_entity_details": "Varlık ayrıntılarını göster",
    "mark_washed": "Yıkandı olarak işaretle",
    "clear_snooze": "Ertelemeyi temizle",
    "snooze": "Ertele",
    "confirm_mark_washed_named": "{name} şimdi yıkandı olarak işaretlensin mi?",
    "confirm_mark_washed": "Şimdi yıkandı olarak işaretlensin mi?",
    "ed_source": "Kaynak",
    "ed_entity": "WashWise yapılandırması (zorunlu)",
    "ed_no_entities": "WashWise varlığı bulunamadı. Önce WashWise entegrasyonunu ekleyin (Ayarlar → Cihazlar ve Hizmetler → Entegrasyon Ekle → WashWise).",
    "ed_pick_entity": "— bir WashWise yapılandırması seçin —",
    "ed_entity_helper": "Görüntülenecek WashWise yapılandırmasını seçin. Her yapılandırma girişi ayrı bir seçenek olarak görünür.",
    "ed_title": "Başlık (isteğe bağlı)",
    "ed_title_placeholder": "Varsayılan olarak varlığın kolay adı kullanılır",
    "ed_title_helper": "Kart başlığını isteğe bağlı olarak geçersiz kılar.",
    "ed_appearance": "Görünüm",
    "ed_mode": "Kart modu",
    "ed_mode_wash": "Yıkama danışmanı",
    "ed_mode_irrigation": "Bahçe sulaması",
    "ed_mode_helper": "Sulama modu karar rozetinin etiketini değiştirir ve varsa yağmur ölçer verilerini gösterir.",
    "ed_verdict_source": "Karar kaynağı",
    "ed_vs_can_wash": "Yıkanabilir (yalnızca hava durumu)",
    "ed_vs_should_wash": "Yıkanmalı (hava durumu + zamanlama)",
    "ed_verdict_source_helper": "Yıkanmalı seçeneği üç yönlü bir rozet gösterir: Şimdi yıkayın, Henüz değil (yakın zamanda yıkandı) veya Hayır (hava durumu engelliyor). Sulama modunda yok sayılır.",
    "ed_theme": "Tema",
    "ed_theme_auto": "Otomatik (Home Assistant'ı izle)",
    "ed_theme_light": "Açık",
    "ed_theme_dark": "Koyu",
    "ed_theme_helper": "Otomatik, etkin HA temasıyla eşleşir; kartı sabitlemek için açık veya koyu seçin.",
    "ed_accent": "Vurgu rengi",
    "ed_accent_helper": "Olumlu karar rozeti ve puan göstergesi dolgusu için kullanılır.",
    "ed_bad": "Olumsuz renk",
    "ed_bad_helper": "Olumsuz karar rozeti ve engelleyen tahmin günleri için kullanılır.",
    "ed_sections": "Bölümler",
    "ed_show_score_gauge": "Puan göstergesini göster",
    "ed_show_score_gauge_helper": "0–100 puanını yatay çubuk olarak gösterir.",
    "ed_show_reason": "Nedeni göster",
    "ed_show_reason_helper": "Mevcut kararın insanlar tarafından okunabilir nedenini gösterir.",
    "ed_show_last_washed": "Son yıkamayı göster",
    "ed_show_last_washed_helper": "Yüzeyin en son ne kadar önce yıkandı olarak işaretlendiğini nedenin altında gösterir (ör. \"3 gün önce\"). İlk yıkama kaydedilene kadar gizlidir.",
    "ed_show_forecast_strip": "Tahmin şeridini göster",
    "ed_show_forecast_strip_helper": "Kararın altında günlük tahmin kutucuklarını gösterir.",
    "ed_show_diagnostics": "Tanılamayı göster",
    "ed_show_diagnostics_helper": "Bir tanılama bloğu ekler (sağlayıcı, toplamlar, sıcaklıklar vb.).",
    "ed_diagnostics_open": "Tanılama varsayılan olarak açık",
    "ed_diagnostics_open_helper": "Etkinleştirildiğinde tanılama bölümü genişletilmiş başlar. Aksi halde daraltılmış başlar.",
    "ed_compact_mode": "Kompakt mod",
    "ed_compact_mode_helper": "Daha yoğun panolara sığması için dolguları ve yazı tipini küçültür.",
    "ed_show_actions": "Eylem düğmelerini göster",
    "ed_show_actions_helper": "WashWise hizmetlerine bağlı, dokunulabilir Yıkandı olarak işaretle / Ertele / Ertelemeyi temizle düğmeleri ekler.",
    "reason_clear": "Açık",
    "reason_rain": "Yağmur",
    "reason_freeze": "Donma",
    "reason_snow": "Kar",
    "reason_wind": "Rüzgar",
    "reason_bad_condition": "Kötü hava",
    "reason_bad_current_condition": "Kötü mevcut hava",
    "reason_raining_now": "Şu anda yağmur yağıyor — doğal temizlik",
    "reason_no_data": "Tahmin verisi yok",
    "reason_snoozed": "Ertelendi",
    "reason_unavailable": "Kullanılamıyor",
    "entity_can_wash": "Yıkayabilir",
  },
  "uk": {
    "card_not_configured": "Картку не налаштовано.",
    "entity_not_found": "Сутність {entity} не знайдено.",
    "unknown": "Невідомо",
    "badge_ok": "ОК",
    "badge_no": "Ні",
    "badge_irrigate": "Поливайте",
    "badge_skip": "Пропустіть",
    "badge_snoozed": "Відкладено",
    "badge_wash_now": "Мийте зараз",
    "badge_not_yet": "Ще ні",
    "lbl_reason": "Причина:",
    "lbl_resumes": "Відновиться:",
    "lbl_last_washed": "Останнє миття:",
    "lbl_measured_rain": "Виміряний дощ:",
    "lbl_irrigation": "Полив:",
    "washed_too_recently": "Вимито надто нещодавно",
    "weather_washed_recently": "{weather} · нещодавно вимито",
    "rain_threshold_suffix": "/ поріг {value}",
    "suppressed": "Призупинено",
    "irr_clear": "Дощу в прогнозі немає — поливайте",
    "irr_rain": "Дощ у прогнозі — пропустіть",
    "irr_freeze": "Ризик замерзання — пропустіть",
    "irr_snow": "Сніг у прогнозі — пропустіть",
    "irr_bad_condition": "Несприятлива погода — пропустіть",
    "irr_bad_current_condition": "Несприятлива поточна погода — пропустіть",
    "irr_raining_now": "Зараз іде дощ — пропустіть",
    "irr_wind": "Сильний вітер — пропустіть",
    "irr_gauge": "Виміряний дощ вище порогу — пропустіть",
    "diagnostics": "Діагностика",
    "diag_reason": "Причина",
    "diag_score": "Оцінка",
    "diag_days_until": "Днів до можливого миття",
    "today": "Сьогодні",
    "diag_days_analyzed": "Проаналізовано днів",
    "diag_hours_analyzed": "Проаналізовано годин",
    "diag_blocking_days": "Блокуючі дні",
    "diag_min_days": "Мінімум днів між миттями",
    "diag_days_since": "Днів з останнього миття",
    "diag_total_precip": "Усього опадів",
    "diag_max_wind": "Макс. вітер",
    "diag_freeze_risk": "Ризик замерзання",
    "yes": "Так",
    "no": "Ні",
    "diag_worst_condition": "Найгірші умови",
    "diag_temperature": "Температура",
    "diag_weather_source": "Джерело погоди",
    "show_entity_details": "Показати деталі сутності",
    "mark_washed": "Позначити як вимите",
    "clear_snooze": "Скасувати відкладення",
    "snooze": "Відкласти",
    "confirm_mark_washed_named": "Позначити {name} як вимите зараз?",
    "confirm_mark_washed": "Позначити як вимите зараз?",
    "ed_source": "Джерело",
    "ed_entity": "Конфігурація WashWise (обов'язково)",
    "ed_no_entities": "Сутностей WashWise не знайдено. Спершу додайте інтеграцію WashWise (Налаштування → Пристрої та служби → Додати інтеграцію → WashWise).",
    "ed_pick_entity": "— оберіть конфігурацію WashWise —",
    "ed_entity_helper": "Оберіть конфігурацію WashWise для відображення. Кожен запис конфігурації відображається як окремий варіант.",
    "ed_title": "Заголовок (необов'язково)",
    "ed_title_placeholder": "За замовчуванням — зрозуміла назва сутності",
    "ed_title_helper": "Необов'язкова заміна заголовка картки.",
    "ed_appearance": "Вигляд",
    "ed_mode": "Режим картки",
    "ed_mode_wash": "Порадник з миття",
    "ed_mode_irrigation": "Садовий полив",
    "ed_mode_helper": "Режим поливу змінює підпис бейджа вердикту та показує дані дощоміра, якщо вони доступні.",
    "ed_verdict_source": "Джерело вердикту",
    "ed_vs_can_wash": "Можна мити (лише погода)",
    "ed_vs_should_wash": "Варто мити (погода + час)",
    "ed_verdict_source_helper": "«Варто мити» показує триваріантний бейдж: Мийте зараз, Ще ні (нещодавно вимито) або Ні (погода блокує). Ігнорується в режимі поливу.",
    "ed_theme": "Тема",
    "ed_theme_auto": "Авто (як у Home Assistant)",
    "ed_theme_light": "Світла",
    "ed_theme_dark": "Темна",
    "ed_theme_helper": "Авто відповідає активній темі HA; оберіть світлу або темну, щоб зафіксувати вигляд картки.",
    "ed_accent": "Акцентний колір",
    "ed_accent_helper": "Використовується для позитивного бейджа вердикту та заповнення шкали оцінки.",
    "ed_bad": "Колір негативу",
    "ed_bad_helper": "Використовується для негативного бейджа вердикту та днів прогнозу, що блокують.",
    "ed_sections": "Розділи",
    "ed_show_score_gauge": "Показувати шкалу оцінки",
    "ed_show_score_gauge_helper": "Показує оцінку 0–100 у вигляді горизонтальної смуги.",
    "ed_show_reason": "Показувати причину",
    "ed_show_reason_helper": "Показує зрозумілу людині причину поточного вердикту.",
    "ed_show_last_washed": "Показувати останнє миття",
    "ed_show_last_washed_helper": "Показує під причиною, скільки часу минуло відтоді, як поверхню востаннє позначили вимитою (напр. \"3 дні тому\"). Приховано, доки не записано перше миття.",
    "ed_show_forecast_strip": "Показувати смугу прогнозу",
    "ed_show_forecast_strip_helper": "Показує плитки прогнозу по днях під вердиктом.",
    "ed_show_diagnostics": "Показувати діагностику",
    "ed_show_diagnostics_helper": "Додає блок діагностики (постачальник, підсумки, температури тощо).",
    "ed_diagnostics_open": "Діагностика розгорнута за замовчуванням",
    "ed_diagnostics_open_helper": "Якщо ввімкнено, розділ діагностики спочатку розгорнуто. Інакше — згорнуто.",
    "ed_compact_mode": "Компактний режим",
    "ed_compact_mode_helper": "Зменшує відступи й шрифти для щільніших дашбордів.",
    "ed_show_actions": "Показувати кнопки дій",
    "ed_show_actions_helper": "Додає кнопки «Позначити як вимите» / «Відкласти» / «Скасувати відкладення», пов'язані зі службами WashWise.",
    "reason_clear": "Ясно",
    "reason_rain": "Дощ",
    "reason_freeze": "Заморозки",
    "reason_snow": "Сніг",
    "reason_wind": "Вітер",
    "reason_bad_condition": "Несприятлива погода",
    "reason_bad_current_condition": "Несприятлива поточна погода",
    "reason_raining_now": "Зараз іде дощ — природне очищення",
    "reason_no_data": "Немає даних прогнозу",
    "reason_snoozed": "Відкладено",
    "reason_unavailable": "Недоступно",
    "entity_can_wash": "Можна мити",
  },
  "zh-Hans": {
    "card_not_configured": "卡片未配置。",
    "entity_not_found": "未找到实体 {entity}。",
    "unknown": "未知",
    "badge_ok": "可以",
    "badge_no": "不行",
    "badge_irrigate": "灌溉",
    "badge_skip": "跳过",
    "badge_snoozed": "已暂停",
    "badge_wash_now": "立即清洗",
    "badge_not_yet": "暂不需要",
    "lbl_reason": "原因：",
    "lbl_resumes": "恢复时间：",
    "lbl_last_washed": "上次清洗：",
    "lbl_measured_rain": "实测降雨：",
    "lbl_irrigation": "灌溉：",
    "washed_too_recently": "最近刚清洗过",
    "weather_washed_recently": "{weather} · 最近已清洗",
    "rain_threshold_suffix": "/ 阈值 {value}",
    "suppressed": "已抑制",
    "irr_clear": "预报无降雨——可灌溉",
    "irr_rain": "预报有雨——跳过",
    "irr_freeze": "有结冰风险——跳过",
    "irr_snow": "预报有雪——跳过",
    "irr_bad_condition": "天气恶劣——跳过",
    "irr_bad_current_condition": "当前天气恶劣——跳过",
    "irr_raining_now": "正在下雨——跳过",
    "irr_wind": "大风——跳过",
    "irr_gauge": "实测降雨超过阈值——跳过",
    "diagnostics": "诊断",
    "diag_reason": "原因",
    "diag_score": "评分",
    "diag_days_until": "距可清洗天数",
    "today": "今天",
    "diag_days_analyzed": "已分析天数",
    "diag_hours_analyzed": "已分析小时数",
    "diag_blocking_days": "阻止清洗的天数",
    "diag_min_days": "两次清洗最少间隔天数",
    "diag_days_since": "距上次清洗天数",
    "diag_total_precip": "总降水量",
    "diag_max_wind": "最大风速",
    "diag_freeze_risk": "结冰风险",
    "yes": "是",
    "no": "否",
    "diag_worst_condition": "最恶劣天气状况",
    "diag_temperature": "温度",
    "diag_weather_source": "天气来源",
    "show_entity_details": "显示实体详情",
    "mark_washed": "标记为已清洗",
    "clear_snooze": "取消暂停",
    "snooze": "暂停",
    "confirm_mark_washed_named": "现在将 {name} 标记为已清洗？",
    "confirm_mark_washed": "现在标记为已清洗？",
    "ed_source": "来源",
    "ed_entity": "WashWise 配置（必填）",
    "ed_no_entities": "未找到 WashWise 实体。请先添加 WashWise 集成（设置 → 设备与服务 → 添加集成 → WashWise）。",
    "ed_pick_entity": "— 选择一个 WashWise 配置 —",
    "ed_entity_helper": "选择要显示的 WashWise 配置。每个配置条目都会作为单独的选项出现。",
    "ed_title": "标题（可选）",
    "ed_title_placeholder": "默认使用实体的友好名称",
    "ed_title_helper": "可选，用于覆盖卡片标题。",
    "ed_appearance": "外观",
    "ed_mode": "卡片模式",
    "ed_mode_wash": "清洗顾问",
    "ed_mode_irrigation": "花园灌溉",
    "ed_mode_helper": "灌溉模式会改变判断徽章的文字，并在可用时显示雨量计数据。",
    "ed_verdict_source": "判断来源",
    "ed_vs_can_wash": "可以清洗（仅天气）",
    "ed_vs_should_wash": "应当清洗（天气 + 时机）",
    "ed_verdict_source_helper": "“应当清洗”会显示三态徽章：立即清洗、暂不需要（最近已清洗）或不行（天气阻止）。灌溉模式下将被忽略。",
    "ed_theme": "主题",
    "ed_theme_auto": "自动（跟随 Home Assistant）",
    "ed_theme_light": "浅色",
    "ed_theme_dark": "深色",
    "ed_theme_helper": "自动模式匹配当前 HA 主题；选择浅色或深色可锁定卡片外观。",
    "ed_accent": "强调色",
    "ed_accent_helper": "用于肯定判断的徽章和评分仪表填充。",
    "ed_bad": "警示色",
    "ed_bad_helper": "用于否定判断的徽章和阻止清洗的预报日。",
    "ed_sections": "区块",
    "ed_show_score_gauge": "显示评分仪表",
    "ed_show_score_gauge_helper": "以水平条显示 0–100 的评分。",
    "ed_show_reason": "显示原因",
    "ed_show_reason_helper": "显示当前判断背后便于阅读的原因。",
    "ed_show_last_washed": "显示上次清洗",
    "ed_show_last_washed_helper": "在原因下方显示表面上次被标记为已清洗距今多久（例如“3 天前”）。在记录首次清洗之前隐藏。",
    "ed_show_forecast_strip": "显示预报条",
    "ed_show_forecast_strip_helper": "在判断下方显示每日预报图块。",
    "ed_show_diagnostics": "显示诊断信息",
    "ed_show_diagnostics_helper": "追加诊断信息块（来源、总计、温度等）。",
    "ed_diagnostics_open": "诊断信息默认展开",
    "ed_diagnostics_open_helper": "启用后，诊断部分默认展开；否则默认折叠。",
    "ed_compact_mode": "紧凑模式",
    "ed_compact_mode_helper": "收紧内边距和字体，以适应更密集的仪表板。",
    "ed_show_actions": "显示操作按钮",
    "ed_show_actions_helper": "追加可点按的“标记为已清洗”/“暂停”/“取消暂停”按钮，已连接到 WashWise 服务。",
    "reason_clear": "晴好",
    "reason_rain": "降雨",
    "reason_freeze": "结冰",
    "reason_snow": "降雪",
    "reason_wind": "大风",
    "reason_bad_condition": "恶劣天气",
    "reason_bad_current_condition": "当前天气恶劣",
    "reason_raining_now": "正在下雨——自然清洁",
    "reason_no_data": "无预报数据",
    "reason_snoozed": "已暂停",
    "reason_unavailable": "不可用",
    "entity_can_wash": "可以清洗",
  },
  "zh-Hant": {
    "card_not_configured": "卡片尚未設定。",
    "entity_not_found": "找不到實體 {entity}。",
    "unknown": "未知",
    "badge_ok": "可以",
    "badge_no": "不行",
    "badge_irrigate": "灌溉",
    "badge_skip": "跳過",
    "badge_snoozed": "已暫停",
    "badge_wash_now": "立即清洗",
    "badge_not_yet": "暫不需要",
    "lbl_reason": "原因：",
    "lbl_resumes": "恢復時間：",
    "lbl_last_washed": "上次清洗：",
    "lbl_measured_rain": "實測降雨：",
    "lbl_irrigation": "灌溉：",
    "washed_too_recently": "最近剛清洗過",
    "weather_washed_recently": "{weather} · 最近已清洗",
    "rain_threshold_suffix": "/ 臨界值 {value}",
    "suppressed": "已抑制",
    "irr_clear": "預報無降雨——可灌溉",
    "irr_rain": "預報有雨——跳過",
    "irr_freeze": "有結凍風險——跳過",
    "irr_snow": "預報有雪——跳過",
    "irr_bad_condition": "天氣惡劣——跳過",
    "irr_bad_current_condition": "目前天氣惡劣——跳過",
    "irr_raining_now": "正在下雨——跳過",
    "irr_wind": "強風——跳過",
    "irr_gauge": "實測降雨超過臨界值——跳過",
    "diagnostics": "診斷",
    "diag_reason": "原因",
    "diag_score": "分數",
    "diag_days_until": "距可清洗天數",
    "today": "今天",
    "diag_days_analyzed": "已分析天數",
    "diag_hours_analyzed": "已分析小時數",
    "diag_blocking_days": "封鎖清洗的天數",
    "diag_min_days": "兩次清洗最少間隔天數",
    "diag_days_since": "距上次清洗天數",
    "diag_total_precip": "總降水量",
    "diag_max_wind": "最大風速",
    "diag_freeze_risk": "結凍風險",
    "yes": "是",
    "no": "否",
    "diag_worst_condition": "最嚴重天氣狀況",
    "diag_temperature": "溫度",
    "diag_weather_source": "天氣來源",
    "show_entity_details": "顯示實體詳細資料",
    "mark_washed": "標記為已清洗",
    "clear_snooze": "取消暫停",
    "snooze": "暫停",
    "confirm_mark_washed_named": "要現在將 {name} 標記為已清洗嗎？",
    "confirm_mark_washed": "要現在標記為已清洗嗎？",
    "ed_source": "來源",
    "ed_entity": "WashWise 設定（必填）",
    "ed_no_entities": "找不到 WashWise 實體。請先新增 WashWise 整合（設定 → 裝置與服務 → 新增整合 → WashWise）。",
    "ed_pick_entity": "— 選擇一個 WashWise 設定 —",
    "ed_entity_helper": "選擇要顯示的 WashWise 設定。每個設定項目都會顯示為獨立選項。",
    "ed_title": "標題（選填）",
    "ed_title_placeholder": "預設使用實體的易記名稱",
    "ed_title_helper": "選填，用於覆寫卡片標題。",
    "ed_appearance": "外觀",
    "ed_mode": "卡片模式",
    "ed_mode_wash": "清洗顧問",
    "ed_mode_irrigation": "庭園灌溉",
    "ed_mode_helper": "灌溉模式會變更判斷徽章的文字，並在可用時顯示雨量計資料。",
    "ed_verdict_source": "判斷來源",
    "ed_vs_can_wash": "可以清洗（僅天氣）",
    "ed_vs_should_wash": "建議清洗（天氣 + 時機）",
    "ed_verdict_source_helper": "「建議清洗」會顯示三態徽章：立即清洗、暫不需要（最近已清洗）或不行（天氣封鎖）。灌溉模式下會被忽略。",
    "ed_theme": "主題",
    "ed_theme_auto": "自動（跟隨 Home Assistant）",
    "ed_theme_light": "淺色",
    "ed_theme_dark": "深色",
    "ed_theme_helper": "自動會符合目前的 HA 主題；選擇淺色或深色可鎖定卡片外觀。",
    "ed_accent": "強調色",
    "ed_accent_helper": "用於肯定判斷徽章與分數量表填色。",
    "ed_bad": "警示色",
    "ed_bad_helper": "用於否定判斷徽章與封鎖清洗的預報日。",
    "ed_sections": "區塊",
    "ed_show_score_gauge": "顯示分數量表",
    "ed_show_score_gauge_helper": "以水平長條顯示 0–100 的分數。",
    "ed_show_reason": "顯示原因",
    "ed_show_reason_helper": "顯示目前判斷背後易讀的原因。",
    "ed_show_last_washed": "顯示上次清洗",
    "ed_show_last_washed_helper": "在原因下方顯示表面上次標記為已清洗距今多久（例如「3 天前」）。記錄首次清洗前會隱藏。",
    "ed_show_forecast_strip": "顯示預報列",
    "ed_show_forecast_strip_helper": "在判斷下方顯示每日預報圖塊。",
    "ed_show_diagnostics": "顯示診斷資訊",
    "ed_show_diagnostics_helper": "附加診斷資訊區塊（來源、總計、溫度等）。",
    "ed_diagnostics_open": "診斷資訊預設展開",
    "ed_diagnostics_open_helper": "啟用後，診斷區段預設為展開；否則預設為收合。",
    "ed_compact_mode": "精簡模式",
    "ed_compact_mode_helper": "縮小內距與字體，以適應較密集的儀表板。",
    "ed_show_actions": "顯示操作按鈕",
    "ed_show_actions_helper": "附加可點選的「標記為已清洗」/「暫停」/「取消暫停」按鈕，連結至 WashWise 服務。",
    "reason_clear": "晴朗",
    "reason_rain": "降雨",
    "reason_freeze": "結凍",
    "reason_snow": "降雪",
    "reason_wind": "強風",
    "reason_bad_condition": "惡劣天氣",
    "reason_bad_current_condition": "目前天氣惡劣",
    "reason_raining_now": "正在下雨——自然清潔",
    "reason_no_data": "無預報資料",
    "reason_snoozed": "已暫停",
    "reason_unavailable": "無法使用",
    "entity_can_wash": "可以清洗",
  },
};
// <i18n:end>

function langOf(hass) {
  return hass?.locale?.language ?? hass?.language ?? "en";
}

// Map an HA language tag onto a bundled dictionary ("pt-BR" → "pt",
// "zh-CN" → "zh-Hans", "zh-TW" → "zh-Hant", "no" → "nb"); unknown → "en".
function resolveLocale(lang) {
  if (I18N[lang]) return lang;
  const l = String(lang).toLowerCase();
  if (/^zh-(tw|hk|mo|hant)/.test(l)) return "zh-Hant";
  if (l.startsWith("zh")) return "zh-Hans";
  if (l === "no" || l.startsWith("nb") || l.startsWith("nn")) return "nb";
  const base = l.split("-")[0];
  return I18N[base] ? base : "en";
}

// Translate a card label, filling {placeholders} from vars.
function tr(hass, key, vars) {
  let s = I18N[resolveLocale(langOf(hass))][key] ?? I18N.en[key] ?? key;
  if (vars) s = s.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m));
  return s;
}

// Backend translation for this integration, or null while not loaded.
function backendText(hass, path) {
  return hass?.localize?.(`component.washwise.${path}`) || null;
}

function prettyReason(hass, key) {
  if (!key) return "—";
  return (
    backendText(hass, `entity.sensor.reason.state.${key}`) ??
    (I18N.en[`reason_${key}`] !== undefined ? tr(hass, `reason_${key}`) : key)
  );
}

// ── Units (follow hass.config.unit_system) ──────────────────────────────────

function unitsOf(hass) {
  const us = hass?.config?.unit_system ?? {};
  return {
    temp: us.temperature === "°F" ? "°F" : "°C",
    precip: us.accumulated_precipitation === "in" ? "in" : "mm",
    wind: us.wind_speed === "mph" ? "mph" : "km/h",
  };
}

// minDigits pads (rain amounts keep a fixed width: 5.0 mm, 0.50 in).
function fmtNum(hass, n, digits = 1, minDigits = 0) {
  return new Intl.NumberFormat(resolveLocale(langOf(hass)), {
    minimumFractionDigits: minDigits,
    maximumFractionDigits: digits,
  }).format(n);
}

// The backend exposes °C / mm / km/h; convert to the user's unit system.
function fmtTemp(hass, c) {
  const { temp } = unitsOf(hass);
  return `${fmtNum(hass, temp === "°F" ? (c * 9) / 5 + 32 : c)} ${temp}`;
}

function fmtPrecip(hass, mm, tight = false) {
  const { precip } = unitsOf(hass);
  const v = precip === "in" ? mm / 25.4 : mm;
  const digits = precip === "in" ? 2 : 1;
  return `${fmtNum(hass, v, digits, digits)}${tight ? "" : " "}${precip}`;
}

// A rain-gauge reading in mm, given the unit HA reports it in (mm / cm / in).
function toMm(value, unit) {
  if (unit === "in") return value * 25.4;
  if (unit === "cm") return value * 10;
  return value;
}

function fmtWind(hass, kmh) {
  const { wind } = unitsOf(hass);
  return `${fmtNum(hass, wind === "mph" ? kmh * 0.621371 : kmh)} ${wind}`;
}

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

function parseLocalDate(iso) {
  // A date-only ISO ("2026-01-15") parses as UTC midnight; toLocaleDateString
  // then shifts it to the previous day for negative-UTC-offset users. Build a
  // LOCAL date from the Y/M/D parts so the weekday label matches the forecast
  // day regardless of timezone.
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : new Date(iso);
}

function shortDay(hass, iso) {
  const d = parseLocalDate(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(5, 10);
  return d.toLocaleDateString(resolveLocale(langOf(hass)), { weekday: "short" });
}

// Hour label for an hourly slot, honouring the user's 12/24h preference.
function hourLabel(hass, isoDatetime) {
  const d = new Date(isoDatetime);
  if (Number.isNaN(d.getTime())) return null;
  const fmt = hass?.locale?.time_format;
  // Slot times are HA-local; show them in HA's timezone, not the browser's.
  const opts = { hour: "numeric", timeZone: hass?.config?.time_zone };
  if (fmt === "12") opts.hour12 = true;
  else if (fmt === "24") opts.hour12 = false;
  return d.toLocaleTimeString(resolveLocale(langOf(hass)), opts);
}

// Weather-condition name: HA's own translation, else the backend's, else a
// humanised key ("lightning-rainy" → "Lightning rainy").
function prettyCondition(hass, key) {
  if (!key) return "—";
  return (
    hass?.localize?.(`component.weather.entity_component._.state.${key}`) ||
    backendText(hass, `entity.sensor.worst_condition.state.${key}`) ||
    String(key).replace(/[-_]+/g, " ").replace(/^\w/, (c) => c.toUpperCase())
  );
}

// Severe weather conditions (backend BAD_CONDITION_SEVERITY ≥ 0.9) → red tone
// in diagnostics; milder bad conditions stay amber. Kept as a small local set
// to avoid coupling the no-build card to the Python const.
const SEVERE_CONDITIONS = new Set(["pouring", "hail", "lightning-rainy", "exceptional"]);

// Diagnostics tone for a worst-condition value: red when severe, else amber.
function conditionTone(key) {
  return SEVERE_CONDITIONS.has(key) ? "bad" : "warn";
}

// Humanise a past ISO timestamp into a coarse "… ago" string via
// Intl.RelativeTimeFormat (localised by the browser). Returns null for a
// missing/unparseable/future value so the caller can hide the row. Buckets:
// weeks, days, hours, minutes.
function timeAgo(hass, iso) {
  if (!iso) return null;
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return null;
  const secs = (Date.now() - then) / 1000;
  if (secs < 0) return null;
  const locale = resolveLocale(langOf(hass));
  if (secs < 60) {
    return new Intl.RelativeTimeFormat(locale, { numeric: "auto" }).format(0, "second");
  }
  const rtf = new Intl.RelativeTimeFormat(locale, { numeric: "always" });
  const mins = Math.floor(secs / 60);
  if (mins < 60) return rtf.format(-mins, "minute");
  const hours = Math.floor(mins / 60);
  if (hours < 24) return rtf.format(-hours, "hour");
  const days = Math.floor(hours / 24);
  if (days < 7) return rtf.format(-days, "day");
  return rtf.format(-Math.floor(days / 7), "week");
}

// Title for the card: the device (config) name. HA builds the entity's
// friendly_name as "<device name> <entity name>", so prefer the registry's
// device name; failing that, strip the *localized* entity name (and the
// English one while translations are loading) from the friendly name.
function cardTitle(hass, entityId) {
  const stateObj = hass?.states?.[entityId];
  const deviceId = hass?.entities?.[entityId]?.device_id;
  const device = deviceId ? hass?.devices?.[deviceId] : null;
  const deviceName = device?.name_by_user || device?.name;
  if (deviceName) return deviceName;
  const friendly = stateObj?.attributes?.friendly_name;
  if (!friendly) return undefined;
  const suffixes = [
    backendText(hass, "entity.binary_sensor.can_wash.name"),
    tr(hass, "entity_can_wash"),
    I18N.en.entity_can_wash,
  ].filter(Boolean);
  for (const suffix of suffixes) {
    const escaped = suffix.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const stripped = friendly.replace(new RegExp(`\\s+${escaped}$`, "i"), "").trim();
    if (stripped && stripped !== friendly) return stripped;
  }
  return friendly;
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
    this._i18nLoadedFor = null;
  }

  // Backend (entity) translations are fetched lazily by the HA frontend; ask for
  // ours once per language so hass.localize can serve the reason and
  // weather-condition names. The frontend then swaps in a new hass object.
  _loadBackendTranslations() {
    const hass = this.hass;
    const lang = langOf(hass);
    if (!hass?.loadBackendTranslation || this._i18nLoadedFor === lang) return;
    this._i18nLoadedFor = lang;
    for (const [category, integration] of [
      ["entity", "washwise"],
      ["entity_component", "weather"],
    ]) {
      Promise.resolve(hass.loadBackendTranslation(category, integration)).catch(() => {});
    }
  }

  updated(changedProps) {
    super.updated?.(changedProps);
    if (changedProps.has("hass")) this._loadBackendTranslations();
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
    // Language, unit system or backend translations changed: relabel.
    if (
      oldHass.localize !== this.hass.localize ||
      oldHass.locale !== this.hass.locale ||
      oldHass.config?.unit_system !== this.hass.config?.unit_system
    ) {
      return true;
    }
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
      return html`<ha-card><div class="ww-card"><div class="ww-error">${tr(this.hass, "card_not_configured")}</div></div></ha-card>`;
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
            <div class="ww-error">${tr(this.hass, "entity_not_found", { entity: cfg.entity })}</div>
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
    // Irrigation: the real outcome is irrigation_suppressed (forecast OR rain
    // gauge), not can_wash (forecast only). Fall back to can_wash when the
    // suppressed sensor is missing.
    const suppressedObj = isIrrigation ? this._irrigationSuppressedObj(cfg) : null;
    const verdict = useShould
      ? this._shouldWashVerdict(gateObj)
      : suppressedObj
        ? (suppressedObj.state === "on" ? "bad" : "ok")
        : this._verdict(stateObj, isIrrigation);
    // Suppressed while the forecast is clear (can_wash off) = the gauge did it.
    const gaugeSuppressed = suppressedObj?.state === "on" && stateObj.state === "off";
    const score = this._score(stateObj);
    const friendly = cfg.name ?? cardTitle(this.hass, cfg.entity) ?? cfg.entity;
    const snoozed = stateObj.attributes.reason === "snoozed";
    // A snooze is a paused state, not a weather verdict — show a dedicated
    // Snoozed badge (both modes) instead of the misleading "No".
    const headerVerdict = snoozed ? "snoozed" : verdict;

    return html`
      <ha-card style=${hostStyle}>
        <div class="ww-card">
          ${this._renderHeader(friendly, headerVerdict, isIrrigation, useShould)}
          ${cfg.show_score_gauge && !snoozed ? this._renderGauge(score, verdict) : nothing}
          ${cfg.show_reason ? this._renderReason(stateObj, isIrrigation, useShould ? gateObj : null, verdict, gaugeSuppressed) : nothing}
          ${cfg.show_last_washed ? this._renderLastWashed() : nothing}
          ${isIrrigation ? this._renderRainGauge(cfg) : nothing}
          ${cfg.show_forecast_strip
            ? this._renderForecastStrip(stateObj)
            : nothing}
          ${cfg.show_diagnostics ? this._renderDiagnostics(stateObj, cfg.diagnostics_open, isIrrigation, verdict, gaugeSuppressed) : nothing}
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
      [symbol, label] = ["🔕", tr(this.hass, "badge_snoozed")];
    } else if (useShould) {
      // should_wash gate: ok = wash now, warn = weather fine but not due yet,
      // bad = weather blocks it.
      const map = {
        ok: ["✅", tr(this.hass, "badge_wash_now")],
        warn: ["⏸️", tr(this.hass, "badge_not_yet")],
        bad: ["⛔", tr(this.hass, "badge_no")],
      };
      [symbol, label] = map[verdict] ?? ["❓", "—"];
    } else {
      const okLabel = tr(this.hass, isIrrigation ? "badge_irrigate" : "badge_ok");
      const badLabel = tr(this.hass, isIrrigation ? "badge_skip" : "badge_no");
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
        aria-valuetext=${score === null ? tr(this.hass, "unknown") : nothing}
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

  _renderReason(stateObj, isIrrigation = false, gateObj = null, verdict = null, gaugeSuppressed = false) {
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
        <div class="ww-row">
          <span>${tr(this.hass, "lbl_reason")}</span>
          <strong>${prettyReason(this.hass, "snoozed")}</strong>
        </div>
        <div class="ww-row">
          <span>${tr(this.hass, "lbl_resumes")}</span>
          <strong>${remaining}</strong>
        </div>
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
            <span>${tr(this.hass, "lbl_reason")}</span>
            <strong>${tr(this.hass, "washed_too_recently")}</strong>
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
          : prettyReason(this.hass, reason);
        return html`
          <div class="ww-row">
            <span>${tr(this.hass, "lbl_reason")}</span>
            <strong>${tr(this.hass, "weather_washed_recently", { weather })}</strong>
          </div>
        `;
      }
    }
    const reasonLabel = isIrrigation
      ? gaugeSuppressed
        ? tr(this.hass, "irr_gauge")
        : this._irrigationReason(reason)
      : prettyReason(this.hass, reason);
    return html`
      <div class="ww-row">
        <span>${tr(this.hass, "lbl_reason")}</span>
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
    const rel = timeAgo(this.hass, iso);
    if (!rel) return nothing;
    const exact = new Date(iso).toLocaleString(resolveLocale(langOf(this.hass)));
    return html`
      <div class="ww-row ww-last-washed" title=${exact}>
        <span>🧼 ${tr(this.hass, "lbl_last_washed")}</span>
        <strong>${rel}</strong>
      </div>
    `;
  }

  // Irrigation wording: the shared reason keys, phrased for "irrigate or skip".
  _irrigationReason(key) {
    return I18N.en[`irr_${key}`] !== undefined
      ? tr(this.hass, `irr_${key}`)
      : prettyReason(this.hass, key);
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

  // irrigation_suppressed sibling state object, or null when missing/unavailable.
  _irrigationSuppressedObj(cfg) {
    const id = this._irrigationIds(cfg).suppressed;
    const s = id ? this.hass?.states?.[id] : null;
    return s && (s.state === "on" || s.state === "off") ? s : null;
  }

  _renderRainGauge(cfg) {
    const { gauge: gaugeEntityId, suppressed: suppressedEntityId } = this._irrigationIds(cfg);

    // Try reading measured_rain_mm sensor directly if configured.
    const gaugeState = gaugeEntityId ? this.hass?.states[gaugeEntityId] : null;
    // The sensor has the precipitation device class, so HA shows its state in the
    // user's unit (mm / in); read the unit and normalise back to mm.
    const measuredMm = gaugeState
      ? toMm(parseFloat(gaugeState.state), gaugeState.attributes?.unit_of_measurement)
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
        <span>🌧️ ${tr(this.hass, "lbl_measured_rain")}</span>
        <strong>
          ${displayMm !== null ? fmtPrecip(this.hass, displayMm) : "—"}
          ${displayThreshold !== null ? html`<span style="font-weight:normal;color:var(--ww-fg-muted)"> ${tr(this.hass, "rain_threshold_suffix", { value: fmtPrecip(this.hass, Number(displayThreshold)) })}</span>` : nothing}
        </strong>
      </div>
      ${isSuppressed ? html`
        <div class="ww-row">
          <span>${tr(this.hass, "lbl_irrigation")}</span>
          <strong style="color:var(--ww-bad)">🚫 ${tr(this.hass, "suppressed")}</strong>
        </div>
      ` : nothing}
    `;
  }

  _renderForecastStrip(stateObj) {
    const summary = stateObj.attributes.forecast_summary;
    if (!Array.isArray(summary) || summary.length === 0) return nothing;
    const hourly = stateObj.attributes.forecast_type === "hourly";
    return html`
      <div class="ww-forecast">
        ${summary.map((day, idx) => {
          const blocked = day.blocked ?? null;
          const cls = blocked === false ? "ok" : blocked === true ? "bad" : "";
          // Hourly slots share a date: label them by hour (plus the weekday on
          // the first tile of each day) instead of repeating one weekday.
          const hour = hourly && day.datetime ? hourLabel(this.hass, day.datetime) : null;
          let dayLabel = day.date ? shortDay(this.hass, day.date) : `D${idx + 1}`;
          if (hour !== null) {
            dayLabel = idx === 0 || day.date !== summary[idx - 1].date
              ? `${dayLabel} ${hour}`
              : hour;
          }
          const precip = day.precipitation_mm ?? day.precipitation;
          return html`
            <div class="ww-day ${cls}" title=${day.condition ? prettyCondition(this.hass, day.condition) : ""}>
              <span class="label">${dayLabel}</span>
              <span class="icon">${forecastIcon(day.condition)}</span>
              <span class="meta">
                ${typeof precip === "number" ? fmtPrecip(this.hass, precip, true) : "—"}
              </span>
            </div>
          `;
        })}
      </div>
    `;
  }

  _renderDiagnostics(stateObj, open, isIrrigation = false, verdict = null, gaugeSuppressed = false) {
    const a = stateObj.attributes;
    const details = a.decision_details ?? {};
    const daysUntil = a.days_until_wash ?? details.days_until_wash;
    const blockingCount = Array.isArray(details.blocking_days)
      ? details.blocking_days.length
      : null;

    const h = this.hass;
    const hourly = a.forecast_type === "hourly";
    // Score tone: green when confident, amber mid, red low. In irrigation mode a
    // high score means "rain expected → skip", so colour by the verdict the
    // badge shows instead of the raw (inverted) score.
    const scoreTone = isIrrigation
      ? verdict === "ok" ? "ok" : verdict === "bad" ? "bad" : ""
      : typeof a.score !== "number" ? "" : a.score >= 67 ? "ok" : a.score >= 34 ? "warn" : "bad";
    // Merge min/max into a single temperature range row.
    const temp =
      typeof a.min_temp === "number" && typeof a.max_temp === "number"
        ? `${fmtTemp(h, a.min_temp).replace(/ \S+$/, "")} – ${fmtTemp(h, a.max_temp)}`
        : typeof a.min_temp === "number"
          ? fmtTemp(h, a.min_temp)
          : typeof a.max_temp === "number"
            ? fmtTemp(h, a.max_temp)
            : null;

    // [icon, label, value, tone] — tone ∈ "" | "ok" | "warn" | "bad" | "muted".
    // null value → row omitted. A `null` ROW entry renders a group divider.
    const rows = [
      [
        "🌦️",
        tr(h, "diag_reason"),
        // Same text as the headline reason, so a gauge-driven skip never
        // reads "irrigate" in the diagnostics.
        a.reason
          ? isIrrigation
            ? gaugeSuppressed
              ? tr(h, "irr_gauge")
              : this._irrigationReason(a.reason)
            : prettyReason(h, a.reason)
          : null,
        "",
      ],
      ["💯", tr(h, "diag_score"), typeof a.score === "number" ? `${a.score} / 100` : null, scoreTone],
      [
        "📅",
        tr(h, "diag_days_until"),
        daysUntil === 0
          ? tr(h, "today")
          : typeof daysUntil === "number" ? `${daysUntil}` : null,
        "",
      ],
      [
        "🔎",
        tr(h, hourly ? "diag_hours_analyzed" : "diag_days_analyzed"),
        a.days_analyzed != null ? `${a.days_analyzed}` : null,
        "",
      ],
      ["⛔", tr(h, "diag_blocking_days"), typeof blockingCount === "number" ? `${blockingCount}` : null, ""],
      [
        "📆",
        tr(h, "diag_min_days"),
        typeof a.min_days === "number" && a.min_days > 0 ? `${a.min_days}` : null,
        "",
      ],
      [
        "🧼",
        tr(h, "diag_days_since"),
        typeof a.min_days === "number" && a.min_days > 0 && a.days_since_last_wash != null
          ? `${a.days_since_last_wash}`
          : null,
        "",
      ],
      null, // divider: verdict ↑ / forecast ↓
      [
        "🌧️",
        tr(h, "diag_total_precip"),
        typeof a.precip_total_mm === "number" ? fmtPrecip(h, a.precip_total_mm) : null,
        "",
      ],
      [
        "💨",
        tr(h, "diag_max_wind"),
        typeof a.max_wind_kmh === "number" ? fmtWind(h, a.max_wind_kmh) : null,
        "",
      ],
      [
        "❄️",
        tr(h, "diag_freeze_risk"),
        typeof a.freeze_risk === "boolean" ? tr(h, a.freeze_risk ? "yes" : "no") : null,
        a.freeze_risk === true ? "bad" : a.freeze_risk === false ? "muted" : "",
      ],
      [
        "🌩️",
        tr(h, "diag_worst_condition"),
        a.worst_condition ? prettyCondition(h, a.worst_condition) : null,
        a.worst_condition ? conditionTone(a.worst_condition) : "",
      ],
      ["🌡️", tr(h, "diag_temperature"), temp, ""],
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
        <summary>${tr(h, "diagnostics")}</summary>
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
                  <span class="ww-diag-label">${tr(h, "diag_weather_source")}</span>
                  <button
                    type="button"
                    class="ww-diag-value ww-link"
                    title=${tr(h, "show_entity_details")}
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
        >🧺<span>${tr(this.hass, "mark_washed")}</span></button>
        ${snoozed
          ? html`<button
              class="ww-action"
              type="button"
              ?disabled=${unavailable}
              @click=${() => this._onClearSnooze()}
            >▶️<span>${tr(this.hass, "clear_snooze")}</span></button>`
          : html`<button
              class="ww-action"
              type="button"
              ?disabled=${unavailable}
              @click=${() => this._onSnooze()}
            >⏸️<span>${tr(this.hass, "snooze")}</span></button>`}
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
    const name = this._config?.name ?? cardTitle(this.hass, entity);
    const prompt = name
      ? tr(this.hass, "confirm_mark_washed_named", { name })
      : tr(this.hass, "confirm_mark_washed");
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
    const h = this.hass;
    const instances = this._washWiseInstances();
    const currentEntity = cfg.entity || "";
    const currentInList = instances.some((i) => i.entity === currentEntity);

    return html`
      <div class="form">
        <div class="group-title">${tr(h, "ed_source")}</div>

        <div class="field">
          <label for="ww-entity">${tr(h, "ed_entity")}</label>
          ${instances.length === 0
            ? html`<div class="empty">${tr(h, "ed_no_entities")}</div>`
            : html`<select
                id="ww-entity"
                .value=${currentEntity}
                @change=${(e) => this._set("entity", e.target.value)}
              >
                <option value="" ?selected=${!currentEntity}>${tr(h, "ed_pick_entity")}</option>
                ${instances.map(
                  (i) => html`<option value=${i.entity} ?selected=${currentEntity === i.entity}>
                    ${i.label}
                  </option>`
                )}
                ${currentEntity && !currentInList
                  ? html`<option value=${currentEntity} selected>${currentEntity}</option>`
                  : nothing}
              </select>`}
          <span class="helper">${tr(h, "ed_entity_helper")}</span>
        </div>

        <div class="field">
          <label for="ww-title">${tr(h, "ed_title")}</label>
          <input
            id="ww-title"
            type="text"
            .value=${cfg.name ?? ""}
            placeholder=${tr(h, "ed_title_placeholder")}
            @input=${(e) => this._set("name", e.target.value || undefined)}
          />
          <span class="helper">${tr(h, "ed_title_helper")}</span>
        </div>

        <div class="group-title">${tr(h, "ed_appearance")}</div>

        <div class="field">
          <label for="ww-mode">${tr(h, "ed_mode")}</label>
          <select
            id="ww-mode"
            .value=${cfg.mode ?? "wash"}
            @change=${(e) => this._set("mode", e.target.value)}
          >
            <option value="wash" ?selected=${(cfg.mode ?? "wash") === "wash"}>${tr(h, "ed_mode_wash")}</option>
            <option value="irrigation" ?selected=${(cfg.mode ?? "wash") === "irrigation"}>${tr(h, "ed_mode_irrigation")}</option>
          </select>
          <span class="helper">${tr(h, "ed_mode_helper")}</span>
        </div>

        <div class="field">
          <label for="ww-verdict-source">${tr(h, "ed_verdict_source")}</label>
          <select
            id="ww-verdict-source"
            .value=${cfg.verdict_source ?? "can_wash"}
            @change=${(e) => this._set("verdict_source", e.target.value)}
          >
            <option value="can_wash" ?selected=${(cfg.verdict_source ?? "can_wash") === "can_wash"}>${tr(h, "ed_vs_can_wash")}</option>
            <option value="should_wash" ?selected=${(cfg.verdict_source ?? "can_wash") === "should_wash"}>${tr(h, "ed_vs_should_wash")}</option>
          </select>
          <span class="helper">${tr(h, "ed_verdict_source_helper")}</span>
        </div>

        <div class="field">
          <label for="ww-theme">${tr(h, "ed_theme")}</label>
          <select
            id="ww-theme"
            .value=${cfg.theme ?? "auto"}
            @change=${(e) => this._set("theme", e.target.value)}
          >
            <option value="auto" ?selected=${(cfg.theme ?? "auto") === "auto"}>
              ${tr(h, "ed_theme_auto")}
            </option>
            <option value="light" ?selected=${cfg.theme === "light"}>${tr(h, "ed_theme_light")}</option>
            <option value="dark" ?selected=${cfg.theme === "dark"}>${tr(h, "ed_theme_dark")}</option>
          </select>
          <span class="helper">${tr(h, "ed_theme_helper")}</span>
        </div>

        <div class="field">
          <label for="ww-accent">${tr(h, "ed_accent")}</label>
          <input
            id="ww-accent"
            type="color"
            .value=${cfg.accent_color ?? "#2e7d32"}
            @input=${(e) => this._set("accent_color", e.target.value)}
          />
          <span class="helper">${tr(h, "ed_accent_helper")}</span>
        </div>

        <div class="field">
          <label for="ww-bad">${tr(h, "ed_bad")}</label>
          <input
            id="ww-bad"
            type="color"
            .value=${cfg.bad_color ?? "#c62828"}
            @input=${(e) => this._set("bad_color", e.target.value)}
          />
          <span class="helper">${tr(h, "ed_bad_helper")}</span>
        </div>

        <div class="group-title">${tr(h, "ed_sections")}</div>

        ${this._renderToggle("show_score_gauge", tr(h, "ed_show_score_gauge"),
          tr(h, "ed_show_score_gauge_helper"), true)}
        ${this._renderToggle("show_reason", tr(h, "ed_show_reason"),
          tr(h, "ed_show_reason_helper"), true)}
        ${this._renderToggle("show_last_washed", tr(h, "ed_show_last_washed"),
          tr(h, "ed_show_last_washed_helper"), false)}
        ${this._renderToggle("show_forecast_strip", tr(h, "ed_show_forecast_strip"),
          tr(h, "ed_show_forecast_strip_helper"), true)}
        ${this._renderToggle("show_diagnostics", tr(h, "ed_show_diagnostics"),
          tr(h, "ed_show_diagnostics_helper"), true)}
        ${this._renderToggle("diagnostics_open", tr(h, "ed_diagnostics_open"),
          tr(h, "ed_diagnostics_open_helper"), false)}
        ${this._renderToggle("compact_mode", tr(h, "ed_compact_mode"),
          tr(h, "ed_compact_mode_helper"), false)}
        ${this._renderToggle("show_actions", tr(h, "ed_show_actions"),
          tr(h, "ed_show_actions_helper"), false)}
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
