import { createCounter } from './core.js';
import { trendGeometry } from './trend.js';

const markup = __WIDGET_HTML__;
const styles = __WIDGET_CSS__;
const template = document.createElement('template');
template.innerHTML = markup;

const storage = {
  getItem: (key) => window.localStorage.getItem(key),
  setItem: (key, value) => window.localStorage.setItem(key, value),
  getAllKeys: () => Object.keys(window.localStorage),
  removeItem: (key) => window.localStorage.removeItem(key)
};
const counters = new Map();
const updates = new EventTarget();
const dateFormat = new Intl.DateTimeFormat('en', { weekday: 'long', month: 'long', day: 'numeric' });
const shortDateFormat = new Intl.DateTimeFormat('en', { weekday: 'short', month: 'short', day: 'numeric' });
const weekdayFormat = new Intl.DateTimeFormat('en', { weekday: 'short' });
const numberFormat = new Intl.NumberFormat('en');

async function withBrowserLock(key, update) {
  if (!navigator.locks) return update();
  let entered = false;
  try {
    return await navigator.locks.request(key, () => {
      entered = true;
      return update();
    });
  } catch (error) {
    if (entered) throw error;
    return update();
  }
}

function renderText(node, value) {
  if (node.textContent !== value) node.textContent = value;
}

class BetweenTasksWidget extends HTMLElement {
  static observedAttributes = ['storage-key'];

  #controls;
  #scope;
  #counter;
  #trendLabels;
  #listeners;
  #timer;

  constructor() {
    super();
    const root = this.attachShadow({ mode: 'open' });
    const style = document.createElement('style');
    style.textContent = styles;
    root.append(style, template.content.cloneNode(true));
    this.#controls = Object.fromEntries([...root.querySelectorAll('[id]')].map(node => [node.id, node]));
    this.#trendLabels = Array.from({ length: 7 }, () => {
      const date = document.createElement('time');
      this.#controls['trend-days'].append(date);
      return date;
    });
    this.#controls.log.addEventListener('click', () => this.#change('logSwitch'));
    this.#controls.undo.addEventListener('click', () => this.#change('undoSwitch'));
  }

  connectedCallback() {
    this.#listeners = new AbortController();
    const options = { signal: this.#listeners.signal };
    const refresh = () => this.#refresh();

    window.addEventListener('focus', refresh, options);
    window.addEventListener('pageshow', refresh, options);
    document.addEventListener('visibilitychange', refresh, options);
    window.addEventListener('storage', (event) => {
      if (event.key === null || event.key.startsWith(`${this.#scope}:day:`)) refresh();
    }, options);
    updates.addEventListener('change', ({ detail }) => {
      if (detail.source !== this && detail.scope === this.#scope) refresh();
    }, options);
    this.#selectCounter();
  }

  disconnectedCallback() {
    this.#listeners?.abort();
    clearTimeout(this.#timer);
  }

  attributeChangedCallback() {
    if (this.#listeners && !this.#listeners.signal.aborted) this.#selectCounter();
  }

  #selectCounter() {
    this.#scope = this.getAttribute('storage-key')?.trim() || 'between-tasks';
    if (!counters.has(this.#scope)) {
      counters.set(this.#scope, createCounter({ storage, namespace: this.#scope, withLock: withBrowserLock }));
    }
    this.#counter = counters.get(this.#scope);
    this.#refresh();
  }

  async #refresh() {
    const counter = this.#counter;
    const snapshot = await counter.getSnapshot();
    if (this.isConnected && this.#counter === counter) this.#render(snapshot);
  }

  async #change(method) {
    const scope = this.#scope;
    const counter = this.#counter;
    const snapshot = await counter[method]();

    if (this.isConnected && counter === this.#counter) {
      this.#render(snapshot);
      this.dispatchEvent(new CustomEvent('task-switch-change', {
        detail: snapshot, bubbles: true, composed: true
      }));
    }
    updates.dispatchEvent(new CustomEvent('change', { detail: { scope, source: this } }));
  }

  #renderTrend(days) {
    const ordered = [...days].reverse();
    const { points, area, end } = trendGeometry(ordered.map(({ count }) => count));
    this.#controls['trend-line'].setAttribute('points', points);
    this.#controls['trend-area'].setAttribute('d', area);
    this.#controls['trend-end'].setAttribute('d', end);
    const descriptions = ordered.map(({ date, count }, index) => {
      const local = new Date(`${date}T12:00:00`);
      const label = this.#trendLabels[index];
      label.dateTime = date;
      renderText(label, index === ordered.length - 1 ? 'Today' : weekdayFormat.format(local));
      return `${shortDateFormat.format(local)}: ${numberFormat.format(count)} ${count === 1 ? 'switch' : 'switches'}`;
    });
    renderText(this.#controls['trend-description'], descriptions.join('. ') + '.');
  }

  #render({ date, today, days, persistent }) {
    const { date: day, count, log, undo } = this.#controls;
    const label = numberFormat.format(today);
    day.dateTime = date;
    renderText(day, dateFormat.format(new Date(`${date}T12:00:00`)));
    renderText(count, label);
    renderText(this.#controls['count-label'], today === 1 ? 'switch today' : 'switches today');
    count.dataset.size = label.length > 9 ? 'wide' : label.length > 3 ? 'long' : 'short';
    undo.disabled = today === 0;
    log.disabled = today === Number.MAX_SAFE_INTEGER;

    this.#renderTrend(days);
    this.#controls['save-note'].hidden = persistent;

    const now = new Date();
    const midnight = new Date(now.getTime());
    midnight.setHours(24, 0, 0, 0);
    clearTimeout(this.#timer);
    this.#timer = setTimeout(() => this.#refresh(), Math.max(1, Math.min(30_000, midnight - now)));
  }
}

if (!customElements.get('between-tasks-widget')) {
  customElements.define('between-tasks-widget', BetweenTasksWidget);
}
