# Development log

## 2026-04-19 — Production readiness pass
- Tightened extension manifest: dropped unused `webRequest` and `scripting`, set `document_idle` for the content script, added `minimum_chrome_version`.
- Background: debounced `chrome.storage.local` writes, bounded session history, ROI guard for zero initial balance, persisted automation halt on session limits, flush pending saves on service worker suspend, exposed `currentData` in stats for the popup.
- Content: adaptive poll timing (visibility and automation), throttled background messages, cheaper odds/state scans, less frequent full-document text walks, included `odds` on game results, removed noisy logging.
- Popup: single polling loop with `lastError` handling, live game fields from `currentData`, removed duplicate interval and debug `console` usage.

## 2026-04-19 — Side panel UI and responsive layout
- Manifest: `sidePanel` permission, `side_panel.default_path`, toolbar opens side panel (`openPanelOnActionClick`); `minimum_chrome_version` 114; removed `default_popup`.
- New `sidepanel.html` (primary UI) plus `popup.html` kept for direct open / parity; shared `popup.css` and `popup.js`.
- `popup.css`: fluid width, container queries (`@container panel`), responsive grids, larger tap targets, `clamp` typography, reduced-motion handling, disabled button styles.
- `popup.js`: timeout-based polling with visibility-aware delays, `applyAutomationVisual` synced from background, safer game button targets, disabled manual bet when recommendations invalid.
- `background.js`: `initSidePanel` on install/startup.
- `INSTALLATION.md`: side panel usage and file list.

## 2026-04-19 — Stake game URLs
- Game navigation and in-page redirects use `https://stake.com/casino/games/{game}` (was `/games/...`).

## Dev: “hot reload” for this extension
Chrome has no automatic hot reload. After editing files: open `chrome://extensions` → **Reload** on this extension. Then **close and reopen** the side panel (or popup) so UI assets refresh. **Reload the Stake.com tab** after `content.js` changes so the content script reinjects.

## 2026-04-19 — Messaging errors (`catch` on undefined, lastError, invalidated context)
- `chrome.tabs.sendMessage` with a **response callback** returns `undefined`, so chaining `.catch()` threw. Startup `GET_STATE` now uses only a callback and `void chrome.runtime.lastError`.
- Added safe `sendRuntimeMessage` / `sendTabMessage` helpers in `popup.js` (try/catch + promise guard) and matching patterns in `background.js` / `content.js` for `sendMessage` to tabs/runtime.
- Panel polling stops when `Extension context invalidated` appears on `GET_STATS`; `startPolling` / initial fetch wrapped in try/catch for synchronous invalidation after extension reload.

## 2026-04-19 — Currency detection and NGN-aware modelling
- Added `currency.js` (loaded in content script via manifest, `importScripts` in background, and panel HTML): detection (₦/NGN/Naira, USD, EUR, …), `parseMoneyNumber` / `parseBalanceLine`, `clampStake`, `bankrollFloor`, `formatDisplay` via `Intl.NumberFormat`.
- `content.js`: wallet parsing uses currency-aware patterns; sends `currencyCode` / `currencySymbol` with `STAKE_STATE`; bet input uses per-currency decimal places; `GET_STATE` / debug include currency.
- `background.js`: merges currency into `currentData`; Kelly/EV use profile `houseEdgeHint`; minimum stake and bankroll floor scale with currency (NGN: `minStake` 10, `bankrollFloorRatio` 0.002); recommended stake rounded with `StakeCurrency.clampStake`.
- `popup.js` / HTML: `formatMoneyAmount` for balance and recommended bet; `INSTALLATION.md` lists `currency.js`.

## 2026-04-19 — Final verification notes + INSTALLATION currency section
- Verified manifest loads `currency.js` before `content.js`; background uses `importScripts('currency.js')`; panel HTML loads `currency.js` before `popup.js`.
- Confirmed `StakeCurrency` NGN profile (`minStake` 10, `bankrollFloorRatio` 0.002) and USD fallback in `getProfile` for unknown codes.
- `INSTALLATION.md`: added **Currency detection** (wallet text, display vs sizing, fallback, tips); aligned “What You’ll See” / monitoring / debug copy with the side panel; Kelly example notes NGN rounding; troubleshooting row for wrong-currency display.

## 2026-04-19 — Reactive DOM: stale UI refs + observers
- `content.js`: bet input / place button refs were cached once and never cleared after Svelte/React remounts; added `isNodeUsable` (`isConnected`, size, visibility), `clearStaleUIRefs`, pathname change + `popstate`/`hashchange` to drop refs on navigation.
- Debounced `MutationObserver` on `documentElement` (subtree + relevant attribute filters) re-runs `findUIElements` + `sendUpdate` when the page mutates.
- `findUIElements` rescans when refs missing or invalid; broader selectors (`inputmode="decimal"`, `data-testid` / `aria-label`, `main`-scoped fallback). `placeBetAuto` uses native value setter + `InputEvent` for framework-bound inputs and re-resolves controls if detached before act.
- Balance scan prioritizes `[data-testid="balance-toggle"]` / `data-testid*="balance"`.

## 2026-04-19 — Automation “does nothing”: EV gate + wrong tab + odds fallback
- **Root cause (logic):** `evPercent > 1` could never pass with edge-adjusted win probability (EV ≈ −4%), so `shouldAutoPlay` was always false. Recommendations now use edge-adjusted EV for display, fair-implied Kelly for sizing with a small exploratory stake when Kelly clamps to zero, relaxed confidence threshold (≥40), and require `hasUIElements` from the content script.
- **Tab routing:** Store `sender.tab.id` from `STAKE_STATE`; `attemptAutoBet` / `setAutomationEnabled` use `sendToStakeContent` (prefer that tab, else query `stake.com` in the current window). Added `tabs` permission for reliable `tab.url` filtering.
- **Popup:** `getStakeTabId` replaces `active: true` for SET_AUTOMATION, manual bet, navigate game, debug, GET_STATE; navigate opens a new Stake tab if none exists.
- **Content:** `applyFallbackOdds` when the DOM does not expose a multiplier; `pointerdown`/`focusin` debounced refresh for controls after user opens panels.
- **Terminal fetch:** `curl https://stake.com/casino/games/...` returns Cloudflare “Just a moment…” — not usable for static DOM scraping; selectors must be validated in a real logged-in browser session.

## 2026-04-19 — Tabbed UI (Live / Bet log / Risk) + background-only tab routing
- `popup.html` / `sidepanel.html`: tablist **Live** (Kelly + automation + session stats), **Bet log** (last 50 `portfolio.sessions` rows with win/loss, stake, odds, time), **Risk** (game shortcuts, settings, debug + session limit summary line).
- `popup.css`: sticky tab bar, bet log list styling, panel visibility.
- `popup.js`: `setupPanelTabs`, `renderBetLog` (HTML-escaped labels); manual bet / debug / initial state / game nav use **`chrome.runtime.sendMessage`** only (`FORWARD_PLACE_BET`, `FORWARD_DEBUG`, `FORWARD_GET_STATE`, `NAVIGATE_STAKE_GAME`); removed duplicate `SET_AUTOMATION` tab ping (background already `sendToStakeContent`).
- `background.js`: `pickStakeTabId`, `resolveStakeTabId` (refactored from inline `sendToStakeContent`); new message handlers forward to the Stake content script without the panel querying tabs directly.

## 2026-04-19 — Messaging: no `.catch` on raw API returns + safe async `sendResponse`
- **Cause of `Cannot read properties of undefined (reading 'catch')`:** some `chrome.*` calls return a thenable that is not a full `Promise`, so `value.catch` can be missing. Replaced with `Promise.resolve(value).catch(...)` via `sealPromiseLike` in `popup.js`, `content.js`, `background.js`.
- **Content** `PLACE_BET_AUTO`: `Promise.resolve(placeBetAuto(...)).then/catch` with `replyOnce` so `sendResponse` is never double-called; `reply()` wrapped in try/catch for closed port.
- **Background** `FORWARD_DEBUG` / `FORWARD_GET_STATE` / `NAVIGATE_STAKE_GAME`: `safeSendResponse` + `responded` flag to avoid duplicate responses when the port is invalid.
- **Popup** `handleStatsResponse`: treat “Receiving end does not exist” / “Could not establish connection” as benign (no spam); try/catch around one-shot `FORWARD_*` calls.
- **Static fetch of `/casino/games/dice`:** can return the SvelteKit shell (hashed `/_app/immutable/assets/*.css`); real bet controls are client-rendered — class names are not stable; documented in `content.js` above `findUIElements`.

## 2026-04-19 — Console logging + error handling pass
- Prefixes: `[StakePortfolio:worker]`, `[StakePortfolio:content]`, `[StakePortfolio:panel]` via `log*` / `warn*` / `err*` helpers.
- **background:** storage load/save errors; sampled `state:sample` every 45 ticks; `autoBet` / `gameResult` / `automation` / `tabs:send` (PLACE/SET only); `calculateRecommendations` try/catch; `onMessage` outer try/catch; `safeSendResponse` warns on failure; `tabs.*` callbacks log `lastError`.
- **content:** init; `poll:sample` every 80 ticks; `placeBetAuto` errors; `onMessage` (skips noisy DEBUG/GET_STATE); `PLACE_BET_AUTO` completion.
- **panel:** `poll` start; `GET_STATS` warnings (non-benign); `toggleAutomation` / manual bet; startup and forward helpers log `lastError` where relevant.

## 2026-04-19 — Avoid opening Stake `?modal=betSettings`
- **Cause:** The bot matched any control with “bet” in `data-testid` or label — Stake’s **Bet settings** action matched before the real roll/play CTA, opening the bet-settings modal (URL `modal=betSettings`). The extension never appends that query; Stake’s UI does when that control is activated.
- **Fix:** `isBetSettingsChrome()` skips settings/gear/config testids and “bet settings” labels; primary-action matching prefers `\b(roll|play|crash|…)\b` and `\bbet\b` only when the label is not settings-related; `:not([data-testid*="setting" i])` on the bet testid selector; `clearStaleUIRefs` drops a cached settings button.

## 2026-04-19 — Directives pass: turbo, conviction UI, faster live polling
- **background.js:** Merged saved `automationConfig` with defaults so new fields (e.g. `profitTarget`) apply. Added `turbo` risk cap (15% max bet) and Kelly multiplier; `detectWinningStreak`; profit-target stop; hot-streak stake ×1.2 (capped); recommendation fields `conviction`, `hotStreak`, `winningStreak`, `bankrollPct`.
- **popup.html / sidepanel.html:** Automation hero block, balance + delta + bankroll line, next-action strip, conviction meter, streak banner + resume, scoreboard with win streak, bot configuration (turbo, profit target, risk presets), games with avg odds line, connection copy.
- **popup.js:** 500ms poll when automation on (visible), 750ms idle, 2s hidden; keyboard Space / R / M / D; preset buttons; conviction zones; instant session reset; `profitTarget` in `UPDATE_CONFIG`.
- **popup.css:** Popup target ~700×850, massive switch, pulse when live, conviction bar colors, streak banner, risk preset grid, compact metrics.

## 2026-04-19 — Place bet: anchor CTA to stake input
- **content.js:** `findPlaceBetButtonNearStakeInput` scores primary actions (`matchesPrimaryBetAction`) in `main` / game scope by geometry under or inline with the stake field; skips chat-like nodes, mismatched `aria-modal` dialogs, and `data-testid` user/tab noise. Global scan is fallback only. Expanded testid matches for roll/play/submit/cta icon buttons.

## 2026-04-19 — Stats: storage merge, ROI, game avg odds, automation run counters
- **background.js:** `chrome.storage.local` now saves `automationSession` (`totalBets` / `totalLosses` for the current automation run). Load merges `portfolio` and `gameStats` with defaults (fixes race where live ticks overwrote baselines before storage hydrated). `initialBalance` seeds only after `_portfolioHydrated` or via `applyBalanceBaseline`. `recomputePortfolioDerived()` updates ROI and win rate on every balance tick and after each recorded result.
- **Per-game `avgOdds`:** Rolling mean via `oddsSum` / `oddsCount` in `mergeGameStats` / `bumpGameOddsRecord`; unknown game keys merged from storage or created in `ensureGameStatsBucket`.
- **Limits:** Max losses / max bets per session apply to `automationSession`, not lifetime `portfolio` totals — toggling automation on no longer wipes bet log, sessions, ROI history (only resets the automation run counters).
- **popup.js:** Risk line shows run vs caps + lifetime bet count; reset clears `automationSession` too.

## 2026-04-19 — Content script: stop spam after extension reload
- **content.js:** On `Extension context invalidated` (extension reloaded while Stake tab stayed open), `sendRuntimeMessage` stops the bridge once, clears the poll timer, and skips further `STAKE_STATE` / reschedule loops. `startAutomation()` runs after `_automationInstance` is wired so shutdown can run on the first failed send. One `warn` instead of repeated `error` spam.

## 2026-04-19 — Stake game-frame: official Bet button + amount input
- **content.js:** Prefer `input[data-testid="input-game-amount"]` and `button[data-testid="bet-button"]` inside `[data-testid="game-frame"]` before generic scans. Added `isBetCodeOrPromoChrome` and excluded Manual/Auto/Advanced tab controls from primary-action matching so `?modal=addBetCode` and similar promos are not chosen over the blue Bet CTA.

## 2026-04-19 — Auto interval UI, live sizing/cooldown, automation heal
- **background.js:** If automation is on in the worker but the page reports `automationEnabled: false`, re-send `SET_AUTOMATION` at most once every 5s so repeat auto-bets are not blocked by a stale content flag. Skip-round display uses minimum stake only when `clearStake` (field cleared on pass).
- **popup.html / sidepanel.html / popup.js:** Risk tab fields for auto interval (3–10s → `autoBetCooldownMs`), min conviction, pass-on-regression toggle, odds/size optimism; load/save via `UPDATE_CONFIG`. Live strip and conviction hint show sizing boost, cooldown countdown, and bet-button wait state; streak banner for conviction pass + clear.

## 2026-04-19 — Live Kelly sizing (real-time)
- **background.js:** `estimateLiveKellyWinProbability` blends fair implied probability, house-EDGE prior, and recent per-game session outcomes with Beta-style shrinkage; `getSessionsForGame` feeds rolling results each tick. Kelly stake uses that `p~` through `kellyFraction`, then `liveKellyScale` (fractional Kelly, default 0.42, Risk tab 0.08–1). When Kelly is ~0 vs fair, stake stays at floor instead of the old exploratory bump. Conviction nudges from edge vs fair; optimism bump scales slightly when Kelly edge is positive. Recommendations expose `liveKellyWinProb`, `liveKellyScale`, `kellyEdgeVsFairPct`; Kelly % shows three decimals.
- **popup.html / sidepanel.html / popup.js:** Risk setting **Live Kelly scale**; load/save; conviction hint shows Kelly `p~` and edge vs fair when material.

## 2026-04-19 — Portfolio accuracy, adaptive gates, stake sync
- **background.js:** Track `_peakBalanceObserved`, update `portfolio.maxDrawdown`, apply EV + session drawdown + loss penalties to conviction, raise adaptive conviction floor (`convNeed`), trim stake under drawdown, skip on very poor EV / drawdown+loss combo; `shouldAutoPlay` also requires `minConfidenceToBet` (default 41). `GAME_RESULT` / `RECORD_RESULT` accept `balance` and snap `portfolio.currentBalance` + peak; normalize game keys for `gameStats`. `RESET_PORTFOLIO` + `resetPortfolioFromUser()` fixes stale worker state after session reset. `PLACE_BET_AUTO` sends `stakeRevision` to force fresh stake writes.
- **content.js:** Result detection prefers `game-frame` text; debounce `GAME_RESULT` emits (~1.8s); refresh balance before send; `placeBetAuto` uses `isControlPresent` on stake input, `blur` + `requestAnimationFrame` + longer delay before click so React-bound stake updates apply.
- **popup.js:** Session reset uses `RESET_PORTFOLIO` then reload; conviction hint shows drawdown and adaptive conv gate when present.
