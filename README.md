# Between Tasks

Between Tasks is a small, manual task-switch counter. A tap logs a switch, Undo takes one back, and the optional trendline shows today and the previous six calendar days. A new count starts at local midnight. The web widget clears expired counts when the window moves forward or the widget next opens.

[Open the live demo](https://tejeshdevdas-py.github.io/between-tasks/)

<p>
  <img src="assets/readme/daily-counter.jpg" alt="Desktop widget with the daily count, Log a switch, and Undo" width="414">
  <img src="assets/readme/weekly-trend.jpg" alt="Phone-width widget with Past 7 days expanded to show the trendline" width="214">
</p>

## Embed it on a website or in a web app

Copy `dist/between-tasks.js` into your app’s public assets and load it as a module. The same element responds to its available width on phones, tablets, and computers.

```html
<script type="module" src="/assets/between-tasks.js"></script>
<between-tasks-widget storage-key="my-app"></between-tasks-widget>
```

The component uses a shadow root so its styles stay within the widget. Set `--bt-ink`, `--bt-card`, `--bt-accent`, or `--bt-backdrop` on the element to adapt it to your app. `--bt-backdrop` accepts a CSS image such as a gradient or `url(...)`.

The optional `storage-key` scopes the counts. Widgets on the same origin and with the same key share counts. Use different keys for independent counters. Omitting it uses `between-tasks`, the original widget’s storage key. Browser storage is local to the current browser and origin.

To receive updates when the user taps **Log a switch** or **Undo**, listen for the widget’s `task-switch-change` event. Its `detail` is a snapshot with `date`, `today`, `days`, and `persistent`.

```js
const widget = document.querySelector('between-tasks-widget');
widget.addEventListener('task-switch-change', ({ detail }) => {
  console.log(detail.today);
});
```

`example.html` is a minimal integration page. Serve the project folder over HTTP to try the example. For a self-contained offline page or a mobile WebView, use `dist/index.html`. WebViews should enable JavaScript and provide an origin with local storage if counts need to survive a restart.

## Use your own interface

Use `src/core.js` in a JavaScript app that supplies its own controls, including apps with a JavaScript runtime such as React Native. The core uses no browser APIs and accepts synchronous or asynchronous storage.

```js
import { createCounter } from './core.js';

// Pass your app’s storage adapter. getItem returns a string or null.
// setItem receives a key and a string. Either method can return a Promise.
const counter = createCounter({ storage: appStorage, namespace: 'my-app' });

const initial = await counter.getSnapshot();
const afterLog = await counter.logSwitch();
const afterUndo = await counter.undoSwitch();
```

Each call returns a promise for `{ date, today, days, persistent }`. Dates are local `YYYY-MM-DD` strings. `days` contains seven `{ date, count }` entries, newest first. A day without a saved count shows zero. `persistent` is false when the counter is running in memory, including when its adapter fails.

For automatic expiry in a custom storage adapter, implement `getAllKeys()` to return an array of keys and `removeItem(key)` to delete one key. Both methods can return promises. The counter only removes date keys older than the seven-day window in its own namespace. If a deletion fails, it retries on a later refresh.

Keep one counter instance per namespace in your app. Call `getSnapshot()` when your view opens, when the app returns to the foreground, and after local midnight if the view stays open. If multiple processes write to the same storage, pass a shared `withLock(key, update)` adapter that runs `update` exactly once and waits for it while holding the lock for that key. The web component uses Web Locks where the browser supports them.

From a local package installation, import the core from `between-tasks-widget` or import `between-tasks-widget/widget` to register the web component. The web component import belongs in browser-side code.

## Build and test

From this directory, run `npm test` and `npm run build` with Node.js 20 or newer. The build uses Node’s standard library. The shipped files work without a package install or a server backend.

The widget makes no network requests. It stores only the numeric counts indexed by local date, with an in-memory fallback when the app cannot save them.

## License

[MIT](LICENSE). Keep the copyright and license notice with redistributed copies or substantial portions. The river-stone backdrop is included under the same license.
