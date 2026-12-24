# Focusguard

A Chrome extension (Manifest V3) that shows where your browsing time goes, gives each distracting site a daily limit, and blocks them during your focus hours. Everything stays in your browser: no account, no server, no tracking.

**Try the real pages in your browser:** https://f260516-hub.github.io/focusguard/
**Download:** the `focusguard.zip` file on the [latest release](https://github.com/f260516-hub/focusguard/releases/latest)

## Install

1. Download `focusguard.zip` from the latest release and unzip it (or clone this repository).
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked**, choose the folder, and pin Focusguard to the toolbar.

It also works in Edge, Brave and other Chromium browsers.

## Features

- **Honest time tracking.** Only the tab you are looking at, in a focused window, while you are active, counts. Idle time and sleep do not. If the browser stops the service worker or the laptop sleeps, a single step never credits more than two minutes.
- **Daily limits per site.** A rule for `youtube.com` also covers `m.youtube.com` and `music.youtube.com`, but not `notyoutube.com`. Time is split correctly at midnight, so limits reset at local midnight.
- **Always-block rules** for sites you never want to open.
- **Focus hours** by weekday, including windows that cross midnight (Friday 22:00 to 02:00 blocks early Saturday too).
- **Focus sessions** of 25, 50 or 90 minutes from the popup. They block every rule and cannot be snoozed.
- **Snoozes with friction.** On the block page, typing a sentence (pasting is disabled) buys five minutes, at most three times a day. Both numbers are settings.
- **Popup:** time left on the current site, today's top sites, a seven-day chart against your daily goal, and a streak of days within it.
- **Your data:** export everything as JSON or clear the history from the settings page. History older than 60 days is pruned.

## How it is built

| File | Role |
|---|---|
| `src/core.js` | All rules, time maths and decisions, plus the `Tracker` state machine. No browser APIs, so it runs in Node for the tests. |
| `src/background.js` | The service worker. Listens to tab, window, idle and alarm events, asks the tracker for a decision and redirects blocked tabs. |
| `popup.html`, `options.html`, `blocked.html` | The extension's pages, sharing `style.css` (light and dark). |
| `src/api.js`, `src/demo.js` | Pages send messages through one function. Outside the extension it routes to an in-page demo that runs the real tracker over `localStorage`, which is how the project page can show the real UI. |

A Manifest V3 service worker can be stopped at any moment, so the tracker keeps nothing in memory: every event loads state, credits the elapsed time, decides, and saves. Events are queued so bursts (a tab switch fires several) are handled one at a time.

## Tests

```
npm test
```

13 tests with Node's built-in runner, no dependencies: domain matching (including look-alike domains), midnight splitting, focus windows across midnight, every decision path, statistics and streaks, the tracker's counting rules (focus, idle, the two-minute gap cap, blocked time not counted), snooze limits, focus sessions, settings cleanup, and the real service worker driven by a fake `chrome` object, from tab events to the redirect and the snooze back to the site.

## Release

Pushing a tag like `v1.0.0` runs the tests and attaches `focusguard.zip` to a GitHub release (see `.github/workflows/release.yml`).

## Built with AI

This project was built openly with AI.

- **Aoun** chose the project, set the goals (honest tracking, friction instead of hard walls, private by design) and directs the work.
- **Claude** (Anthropic's AI assistant) wrote the code, the tests and this README.
- Tests run on every push with GitHub Actions.

## License

MIT
