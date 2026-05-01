// Content script for Stake.com — throttled polling and minimal DOM work for production use

(function() {
  if (window.__stakeAutomationLoaded) return;
  window.__stakeAutomationLoaded = true;

  const LOG = '[StakePortfolio:content]';

  function logC(area, ...args) {
    console.log(LOG, area, ...args);
  }

  function warnC(area, ...args) {
    console.warn(LOG, area, ...args);
  }

  function errC(area, ...args) {
    console.error(LOG, area, ...args);
  }

  /** Set after construction so the first poll can stop timers if the extension was reloaded. */
  let _automationInstance = null;
  let _extensionMessagingDead = false;

  function isExtensionContextInvalidated(err) {
    const msg = err && (err.message || String(err));
    return (
      !!msg &&
      (msg.indexOf('Extension context invalidated') !== -1 ||
        msg.indexOf('Could not establish connection') !== -1 ||
        msg.indexOf('message port closed') !== -1)
    );
  }

  function shutdownExtensionMessaging(reason) {
    if (_extensionMessagingDead) {
      return;
    }
    _extensionMessagingDead = true;
    warnC(
      'runtime',
      'Extension context disconnected (' +
        (reason || '') +
        '). Reload this Stake tab after reloading/updating the extension.'
    );
    if (_automationInstance && typeof _automationInstance.stopPollingDueToInvalidExtension === 'function') {
      _automationInstance.stopPollingDueToInvalidExtension();
    }
  }

  function sendRuntimeMessage(message) {
    if (_extensionMessagingDead) {
      return;
    }
    try {
      const ret = chrome.runtime.sendMessage(message);
      void Promise.resolve(ret).catch(function (e) {
        if (isExtensionContextInvalidated(e)) {
          shutdownExtensionMessaging('async');
          return;
        }
        warnC('runtime.sendMessage', message.type, e && e.message);
      });
    } catch (e) {
      if (isExtensionContextInvalidated(e)) {
        shutdownExtensionMessaging('sync');
        return;
      }
      errC('runtime.sendMessage', message.type, e);
    }
  }

  class StakeAutomation {
    constructor() {
      this.balance = 0;
      this.currencyCode = 'USD';
      this.currencySymbol = '$';
      this.gameType = null;
      this.odds = 1;
      this.betAmount = 0;
      this.betOutcome = null;
      this._lastResultEmittedAt = 0;
      this.automationEnabled = false;
      this.lastBetTime = 0;
      this.minTimeBetweenBets = 2000;
      this._pollTimer = null;
      this._pollCount = 0;
      this._lastSendAt = 0;
      this._lastSendSig = '';
      this._lastDeepBalanceAt = 0;
      this.betInputElement = null;
      this.placeBetButton = null;
      this._lastPathname = typeof location !== 'undefined' ? location.pathname : '';
      this._domObserver = null;
      this._mutationTimer = null;
      this._interactTimer = null;
      this._pollStopped = false;
      this._onVisibility = () => this.reschedulePoll();
      document.addEventListener('visibilitychange', this._onVisibility);
      this.attachDomObservers();
      this.attachUserInteractionRefresh();
      logC('init', 'content script ready', location.pathname);
    }

    stopPollingDueToInvalidExtension() {
      this._pollStopped = true;
      if (this._pollTimer) {
        clearTimeout(this._pollTimer);
        this._pollTimer = null;
      }
    }

    attachUserInteractionRefresh() {
      const onInteract = () => {
        if (this._interactTimer) {
          clearTimeout(this._interactTimer);
        }
        this._interactTimer = setTimeout(() => {
          this._interactTimer = null;
          this.clearStaleUIRefs();
          this.findUIElements();
          this.captureOdds();
          this.sendUpdate();
        }, 100);
      };
      document.addEventListener('pointerdown', onInteract, true);
      document.addEventListener('focusin', onInteract, true);
    }

    /**
     * Stake adds ?modal=betSettings when opening bet settings. Avoid clicking those controls.
     */
    isBetSettingsChrome(node) {
      if (!node || !node.getAttribute) {
        return true;
      }
      const tid = (node.getAttribute('data-testid') || '').toLowerCase();
      if (
        tid.includes('setting') ||
        tid.includes('gear') ||
        tid.includes('config') ||
        tid.includes('advanced') ||
        tid.includes('help') ||
        tid.includes('betsettings') ||
        tid.includes('bet-setting')
      ) {
        return true;
      }
      const aria = (node.getAttribute('aria-label') || '').toLowerCase();
      if (aria.includes('setting') || aria.includes('gear') || aria.includes('configure')) {
        return true;
      }
      const raw = (node.textContent || node.innerText || '').toLowerCase().replace(/\s+/g, ' ').trim();
      if (raw.includes('bet setting') || raw.includes('bet settings')) {
        return true;
      }
      if (raw === 'settings' || (raw.includes('settings') && !raw.includes('roll') && !raw.includes('play'))) {
        return true;
      }
      return false;
    }

    /**
     * Same heuristics as the legacy global scan, extracted so we can rank candidates
     * near the stake input (the real Roll/Play CTA is under that field).
     */
    matchesPrimaryBetAction(btn) {
      if (this.isBetSettingsChrome(btn)) {
        return false;
      }
      if (this.isBetCodeOrPromoChrome(btn)) {
        return false;
      }
      const text = (btn.textContent || btn.innerText || '').toLowerCase().trim();
      const testId = (btn.getAttribute('data-testid') || '').toLowerCase();
      const analytics = (btn.getAttribute('data-analytics') || '').toLowerCase();
      if (
        testId === 'manual-tab' ||
        testId === 'auto-tab' ||
        testId === 'advanced-tab' ||
        analytics === 'manual-bet-button' ||
        analytics === 'auto-bet-button' ||
        analytics === 'advanced-bet-button'
      ) {
        return false;
      }
      if (text.includes('bet setting') || text.includes('bet settings')) {
        return false;
      }
      if (testId === 'bet-button') {
        return true;
      }
      if (/\b(roll|crash|guess|cashout)\b/i.test(text)) {
        return true;
      }
      if (/\bplay\b/i.test(text)) {
        return true;
      }
      if (/\bbet\b/i.test(text) && !text.includes('setting')) {
        return true;
      }
      if (
        (testId.includes('roll') ||
          testId.includes('play') ||
          testId.includes('submit') ||
          testId.includes('cta')) &&
        !testId.includes('tab') &&
        !testId.includes('sidebar') &&
        !testId.includes('setting') &&
        !testId.includes('user')
      ) {
        return true;
      }
      if (
        testId.includes('bet') &&
        !testId.includes('tab') &&
        !testId.includes('sidebar') &&
        !testId.includes('setting') &&
        !testId.includes('user')
      ) {
        return true;
      }
      return false;
    }

    isLikelyChatOrSocialChrome(btn) {
      if (!btn || !btn.closest) {
        return false;
      }
      if (btn.closest('[class*="chat" i], [data-testid*="chat" i], [aria-label*="chat" i]')) {
        return true;
      }
      return false;
    }

    /**
     * Prefer the primary game CTA that sits in the same column as the stake input
     * (typically directly under it). Avoids hitting another "bet"/"roll" earlier in the DOM
     * (side panels, modals, other sections).
     */
    findPlaceBetButtonNearStakeInput(input) {
      if (!input || !this.isNodeUsable(input)) {
        return null;
      }
      const inputRect = input.getBoundingClientRect();
      const inputCx = (inputRect.left + inputRect.right) / 2;
      const scope =
        input.closest('main') ||
        input.closest('[role="main"]') ||
        input.closest('article') ||
        input.closest('[data-testid*="game" i]') ||
        input.closest('[data-qa="game"]') ||
        document.body;

      let nodes;
      try {
        nodes = scope.querySelectorAll('button, input[type="submit"], [role="button"]');
      } catch (_) {
        return null;
      }

      const candidates = [];
      for (let i = 0; i < nodes.length; i++) {
        const btn = nodes[i];
        if (btn === input) {
          continue;
        }
        if (!this.isControlPresent(btn)) {
          continue;
        }
        if (this.isLikelyChatOrSocialChrome(btn)) {
          continue;
        }
        if (this.isBetSettingsChrome(btn)) {
          continue;
        }
        if (!this.matchesPrimaryBetAction(btn)) {
          continue;
        }

        const btnRect = btn.getBoundingClientRect();
        const btnCx = (btnRect.left + btnRect.right) / 2;
        const horizDist = Math.abs(btnCx - inputCx);
        const maxW = Math.max(inputRect.width, btnRect.width, 1);

        const verticallyBelow =
          btnRect.top >= inputRect.bottom - 36;
        const sameColumn =
          horizDist < maxW * 0.65 + 56;
        const verticallyInline =
          btnRect.top + btnRect.height / 2 >= inputRect.top - 6 &&
          btnRect.top <= inputRect.bottom + maxW * 0.45 &&
          sameColumn;

        if (!verticallyBelow && !verticallyInline) {
          continue;
        }

        const dInput = input.closest('[role="dialog"], [aria-modal="true"]');
        const dBtn = btn.closest('[role="dialog"], [aria-modal="true"]');
        if (dBtn && dInput && dBtn !== dInput) {
          continue;
        }
        if (dBtn && !dInput) {
          continue;
        }

        const verticalGap = Math.max(0, btnRect.top - inputRect.bottom);
        const score = verticalGap * 1.2 + horizDist * 0.35;
        candidates.push({ btn, score, verticalGap, horizDist });
      }

      if (candidates.length === 0) {
        return null;
      }
      candidates.sort((a, b) => {
        if (a.score !== b.score) {
          return a.score - b.score;
        }
        return a.horizDist - b.horizDist;
      });
      return candidates[0].btn;
    }

    isNodeUsable(node) {
      if (!node || !node.isConnected) {
        return false;
      }
      if (node.disabled === true) {
        return false;
      }
      const r = node.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) {
        return false;
      }
      const st = typeof getComputedStyle === 'function' ? getComputedStyle(node) : null;
      if (st && (st.visibility === 'hidden' || st.display === 'none')) {
        return false;
      }
      return true;
    }

    /**
     * Stake disables the blue Bet button while a round resolves; refs must stay valid or
     * hasUI goes false and the background stops auto-betting after the first click.
     */
    isControlPresent(node) {
      if (!node || !node.isConnected) {
        return false;
      }
      const r = node.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) {
        return false;
      }
      const st = typeof getComputedStyle === 'function' ? getComputedStyle(node) : null;
      if (st && (st.visibility === 'hidden' || st.display === 'none')) {
        return false;
      }
      return true;
    }

    clearStaleUIRefs() {
      if (this.betInputElement && !this.isControlPresent(this.betInputElement)) {
        this.betInputElement = null;
      }
      if (this.placeBetButton && !this.isControlPresent(this.placeBetButton)) {
        this.placeBetButton = null;
      }
      if (this.placeBetButton && this.isBetSettingsChrome(this.placeBetButton)) {
        this.placeBetButton = null;
      }
    }

    attachDomObservers() {
      const schedule = () => {
        if (this._mutationTimer) {
          clearTimeout(this._mutationTimer);
        }
        this._mutationTimer = setTimeout(() => {
          this._mutationTimer = null;
          const path = location.pathname || '';
          if (path !== this._lastPathname) {
            this._lastPathname = path;
            this.betInputElement = null;
            this.placeBetButton = null;
            this.betOutcome = null;
          }
          this.clearStaleUIRefs();
          this.findUIElements();
          this.sendUpdate();
        }, 120);
      };

      if (typeof MutationObserver === 'undefined') {
        return;
      }
      const root = document.documentElement || document.body;
      if (!root) {
        return;
      }
      try {
        this._domObserver = new MutationObserver(() => {
          schedule();
        });
        this._domObserver.observe(root, {
          childList: true,
          subtree: true,
          attributes: true,
          attributeFilter: ['class', 'style', 'hidden', 'disabled', 'data-testid']
        });
      } catch (_) {
        /* ignore */
      }

      const onNav = () => {
        this.betInputElement = null;
        this.placeBetButton = null;
        this._lastPathname = location.pathname || '';
        schedule();
      };
      window.addEventListener('popstate', onNav);
      window.addEventListener('hashchange', onNav);
    }

    getPollDelayMs() {
      if (document.hidden) return 2000;
      if (this.automationEnabled) return 550;
      return 900;
    }

    startAutomation() {
      this.poll();
      this.reschedulePoll();
    }

    reschedulePoll() {
      if (this._pollStopped || _extensionMessagingDead) {
        return;
      }
      if (this._pollTimer) {
        clearTimeout(this._pollTimer);
        this._pollTimer = null;
      }
      const delay = this.getPollDelayMs();
      this._pollTimer = setTimeout(() => {
        this._pollTimer = null;
        this.poll();
        this.reschedulePoll();
      }, delay);
    }

    poll() {
      if (this._pollStopped || _extensionMessagingDead) {
        return;
      }
      this._pollCount++;
      if (this._pollCount % 80 === 0) {
        logC('poll:sample', {
          game: this.gameType,
          balance: this.balance,
          hasUI: !!(this.betInputElement && this.placeBetButton),
          automation: this.automationEnabled
        });
      }
      const path = location.pathname || '';
      if (path !== this._lastPathname) {
        this._lastPathname = path;
        this.betInputElement = null;
        this.placeBetButton = null;
        this.betOutcome = null;
      }
      this.captureBalance();
      this.captureGame();
      if (this._pollCount % 2 === 0) {
        this.captureOdds();
      }
      this.applyFallbackOdds();
      this.clearStaleUIRefs();
      this.findUIElements();
      if (this._pollCount % 2 === 0) {
        this.checkGameState();
      }
      this.sendUpdate();
    }

    captureBalance() {
      const SC = globalThis.StakeCurrency;
      if (!SC) {
        return;
      }

      const applyParsed = (parsed) => {
        if (parsed && parsed.value > 0 && parsed.value < 1e13) {
          this.balance = parsed.value;
          this.currencyCode = parsed.code;
          this.currencySymbol = parsed.symbol;
          return true;
        }
        return false;
      };

      const tryText = (text) => {
        if (!text || typeof text !== 'string') {
          return false;
        }
        const slice = text.length > 6000 ? text.slice(0, 6000) : text;
        const pb = SC.parseBalanceLine(slice);
        if (applyParsed(pb)) {
          return true;
        }
        const detected = SC.detectCurrencyFromText(slice);
        const loose = slice.match(/([\d][\d,.\s]*\d|\d)/);
        if (loose) {
          const val = SC.parseMoneyNumber(loose[0]);
          if (Number.isFinite(val) && val > 0 && val < 1e13) {
            this.balance = val;
            this.currencyCode = detected.code;
            this.currencySymbol = detected.symbol;
            return true;
          }
        }
        return false;
      };

      const priorityRoots = [
        '[data-testid="balance-toggle"]',
        '[data-testid*="balance" i]',
        '[data-qa="user-balance"]',
        '[data-qa="wallet-balance"]',
        '[class*="WalletBalance"]',
        '[class*="wallet-balance"]',
        'header',
        'nav'
      ];
      for (let r = 0; r < priorityRoots.length; r++) {
        const el = document.querySelector(priorityRoots[r]);
        if (el && tryText(el.textContent || el.innerText || '')) {
          return;
        }
      }

      const selectors = [
        'div[data-qa="user-balance"]',
        'span[class*="Balance"]',
        'span[class*="balance"]',
        'div[class*="wallet"]',
        'header span',
        'nav span'
      ];

      for (let i = 0; i < selectors.length; i++) {
        const elem = document.querySelector(selectors[i]);
        if (elem && tryText(elem.textContent || elem.innerText || '')) {
          return;
        }
      }

      const now = Date.now();
      if (now - this._lastDeepBalanceAt < 4000) {
        return;
      }
      this._lastDeepBalanceAt = now;

      const walker = document.createTreeWalker(
        document.body,
        NodeFilter.SHOW_TEXT,
        null,
        false
      );

      let node;
      while ((node = walker.nextNode())) {
        const raw = node.textContent || '';
        if (raw.length < 3 || raw.length > 120) {
          continue;
        }
        if (tryText(raw)) {
          return;
        }
      }
    }

    captureGame() {
      const url = window.location.pathname;
      const games = ['dice', 'limbo', 'mines', 'plinko', 'crash', 'blackjack', 'roulette', 'baccarat'];

      for (let i = 0; i < games.length; i++) {
        const game = games[i];
        if (url.includes(game)) {
          this.gameType = game;
          return;
        }
      }

      const gameElements = {
        dice: () => !!document.querySelector('[class*="Dice"], [class*="dice"]'),
        limbo: () => !!document.querySelector('[class*="Limbo"], [class*="limbo"]'),
        mines: () => !!document.querySelector('[class*="Mines"], [class*="mines"], [class*="Mine"]'),
        plinko: () => !!document.querySelector('[class*="Plinko"], [class*="plinko"]'),
        crash: () => !!document.querySelector('[class*="Crash"], [class*="crash"]'),
      };

      const keys = Object.keys(gameElements);
      for (let i = 0; i < keys.length; i++) {
        const game = keys[i];
        if (gameElements[game]()) {
          this.gameType = game;
          return;
        }
      }
    }

    captureOdds() {
      const root = document.querySelector('main') || document.body;
      const text = root.innerText || '';
      const patterns = [
        /x(\d+\.?\d*)/i,
        /(\d+\.?\d*)\s*x/i,
        /multipli[er]*\s*(\d+\.?\d*)/i,
        /odd[s]?\s*(\d+\.?\d*)/i
      ];

      for (let i = 0; i < patterns.length; i++) {
        const match = text.match(patterns[i]);
        if (match) {
          const odds = parseFloat(match[1]);
          if (odds >= 1 && odds <= 100) {
            this.odds = odds;
            return;
          }
        }
      }
    }

    applyFallbackOdds() {
      const FALLBACK = {
        dice: 2,
        limbo: 2,
        mines: 1.5,
        plinko: 1.5,
        crash: 2,
        blackjack: 2,
        roulette: 2,
        baccarat: 2
      };
      const g = this.gameType;
      if (!g) {
        return;
      }
      if (!this.odds || this.odds <= 1.001) {
        const o = FALLBACK[g];
        if (o) {
          this.odds = o;
        }
      }
    }

    /**
     * Stake originals wrap the board + stake controls in `data-testid="game-frame"`.
     * Primary CTA: `button[data-testid="bet-button"]` (blue, text "Bet").
     * Amount field: `input[data-testid="input-game-amount"]`.
     * Prefer these so we do not hit tabs, bet-code modals (`?modal=addBetCode`), or other "bet" controls.
     */
    getStakeGameFrame() {
      try {
        return document.querySelector('[data-testid="game-frame"]');
      } catch (_) {
        return null;
      }
    }

    resolveStakeBetAmountInput() {
      const frame = this.getStakeGameFrame();
      const selectors = [
        'input[data-testid="input-game-amount"]',
        'input[data-testid*="input-game-amount" i]'
      ];
      for (let s = 0; s < selectors.length; s++) {
        let el = null;
        try {
          if (frame) {
            el = frame.querySelector(selectors[s]);
          }
          if (!el) {
            el = document.querySelector(selectors[s]);
          }
        } catch (_) {
          continue;
        }
        if (el && this.isNodeUsable(el)) {
          return el;
        }
      }
      return null;
    }

    resolveStakePrimaryBetButton() {
      const frame = this.getStakeGameFrame();
      let btn = null;
      try {
        if (frame) {
          btn = frame.querySelector('button[data-testid="bet-button"]');
        }
        if (!btn) {
          btn = document.querySelector('[data-testid="game-frame"] button[data-testid="bet-button"]');
        }
        if (!btn) {
          const all = document.querySelectorAll('button[data-testid="bet-button"]');
          if (all.length === 1) {
            btn = all[0];
          } else if (all.length > 1 && frame) {
            for (let i = 0; i < all.length; i++) {
              if (frame.contains(all[i])) {
                btn = all[i];
                break;
              }
            }
          }
        }
      } catch (_) {
        return null;
      }
      if (!btn || !this.isControlPresent(btn)) {
        return null;
      }
      if (this.isBetCodeOrPromoChrome(btn)) {
        return null;
      }
      return btn;
    }

    /**
     * Avoid bet-code / add-bet-code UI that opens `?modal=addBetCode` or similar.
     */
    isBetCodeOrPromoChrome(node) {
      if (!node || !node.closest) {
        return false;
      }
      const testId = (node.getAttribute('data-testid') || '').toLowerCase();
      const analytics = (node.getAttribute('data-analytics') || '').toLowerCase();
      if (testId.includes('bet-code') || testId.includes('betcode') || testId.includes('add-bet')) {
        return true;
      }
      if (analytics.includes('bet-code') || analytics.includes('betcode') || analytics.includes('add-bet')) {
        return true;
      }
      const dialog = node.closest('[role="dialog"], [aria-modal="true"]');
      if (dialog) {
        const dt = (dialog.getAttribute('data-testid') || '').toLowerCase();
        const id = (dialog.id || '').toLowerCase();
        if (dt.includes('betcode') || dt.includes('bet-code') || dt.includes('addbet') || id.includes('betcode')) {
          return true;
        }
      }
      return false;
    }

    /**
     * Stake uses SvelteKit; CSS paths look like `/_app/immutable/assets/*.css` and
     * component classes are often hashed (`svelte-*`). Prefer `data-testid`, `data-ds-*`,
     * `input[inputmode="decimal"]`, and role/name text — not brittle class strings from a static fetch.
     */
    findUIElements() {
      if (this.betInputElement && !this.isNodeUsable(this.betInputElement)) {
        this.betInputElement = null;
      }
      if (this.placeBetButton && !this.isNodeUsable(this.placeBetButton)) {
        this.placeBetButton = null;
      }

      if (!this.betInputElement) {
        const stakeInput = this.resolveStakeBetAmountInput();
        if (stakeInput) {
          this.betInputElement = stakeInput;
        }
      }

      if (!this.betInputElement) {
        const candidateSelectors = [
          'input[inputmode="decimal"]',
          'input[data-testid*="amount" i]',
          'input[data-testid*="wager" i]',
          'input[data-testid*="bet" i]',
          'input[aria-label*="bet" i]',
          'input[aria-label*="amount" i]',
          'input[aria-label*="wager" i]',
          'input[type="text"]',
          'input[type="number"]',
          'input'
        ];
        const seen = new Set();
        outerInput: for (let s = 0; s < candidateSelectors.length; s++) {
          let list;
          try {
            list = document.querySelectorAll(candidateSelectors[s]);
          } catch (_) {
            continue;
          }
          for (let i = 0; i < list.length; i++) {
            const input = list[i];
            if (seen.has(input)) continue;
            seen.add(input);
            if (!this.isNodeUsable(input)) continue;
            const parent = input.parentElement?.innerText?.toLowerCase() || '';
            const placeholder = (input.placeholder || '').toLowerCase();
            const aria = (input.getAttribute('aria-label') || '').toLowerCase();
            const testId = (input.getAttribute('data-testid') || '').toLowerCase();
            if (
              placeholder.includes('bet') ||
              placeholder.includes('amount') ||
              placeholder.includes('wager') ||
              parent.includes('bet') ||
              parent.includes('amount') ||
              parent.includes('wager') ||
              aria.includes('bet') ||
              aria.includes('amount') ||
              aria.includes('wager') ||
              testId.includes('amount') ||
              testId.includes('wager') ||
              testId.includes('bet')
            ) {
              this.betInputElement = input;
              break outerInput;
            }
          }
        }

        if (!this.betInputElement) {
          const gameRoot = document.querySelector('main') || document.body;
          const allInputs = Array.from(
            gameRoot.querySelectorAll('input[type="text"], input[type="number"], input[inputmode="decimal"]')
          )
            .filter((inp) => this.isNodeUsable(inp))
            .sort((a, b) => b.getBoundingClientRect().top - a.getBoundingClientRect().top);

          if (allInputs.length > 0) {
            this.betInputElement = allInputs[0];
          }
        }
      }

      if (!this.placeBetButton) {
        const stakeBetBtn = this.resolveStakePrimaryBetButton();
        if (stakeBetBtn) {
          this.placeBetButton = stakeBetBtn;
        }
      }

      if (this.betInputElement && !this.placeBetButton) {
        const near = this.findPlaceBetButtonNearStakeInput(this.betInputElement);
        if (near) {
          this.placeBetButton = near;
        }
      }

      if (!this.placeBetButton) {
        const btnSelectors = [
          'button[data-testid*="bet" i]:not([data-testid*="tab" i]):not([data-testid*="setting" i])',
          'button[type="submit"]',
          'button',
          'div[role="button"]',
          'span[role="button"]'
        ];
        const btnSeen = new Set();

        outerBtn: for (let s = 0; s < btnSelectors.length; s++) {
          let buttons;
          try {
            buttons = document.querySelectorAll(btnSelectors[s]);
          } catch (_) {
            continue;
          }
          for (let i = 0; i < buttons.length; i++) {
            const btn = buttons[i];
            if (btnSeen.has(btn)) continue;
            btnSeen.add(btn);
            if (!this.isControlPresent(btn)) continue;
            if (this.isLikelyChatOrSocialChrome(btn)) continue;
            if (this.matchesPrimaryBetAction(btn)) {
              this.placeBetButton = btn;
              break outerBtn;
            }
          }
        }

        if (!this.placeBetButton) {
          const primaryBtns = document.querySelectorAll(
            'button[class*="primary" i], button[class*="Primary"], [role="button"][class*="primary" i]'
          );
          for (let i = 0; i < primaryBtns.length; i++) {
            const btn = primaryBtns[i];
            if (
              this.isControlPresent(btn) &&
              !this.isBetSettingsChrome(btn) &&
              !this.isLikelyChatOrSocialChrome(btn) &&
              this.matchesPrimaryBetAction(btn)
            ) {
              this.placeBetButton = btn;
              break;
            }
          }
        }
      }
    }

    checkGameState() {
      const scoped =
        document.querySelector('[data-testid="game-frame"]') ||
        document.querySelector('[class*="game-frame" i]');
      const root =
        scoped ||
        document.querySelector('[class*="Game"], main, [data-qa="game"]') ||
        document.body;
      const resultText = (root.innerText || '').toLowerCase();

      if (resultText.includes('lost') || resultText.includes('lose')) {
        if (this.betOutcome !== 'loss') {
          this.betOutcome = 'loss';
          this.onGameComplete(false);
        }
      } else if (resultText.includes('won') || resultText.includes('win')) {
        if (this.betOutcome !== 'win') {
          this.betOutcome = 'win';
          this.onGameComplete(true);
        }
      } else {
        this.betOutcome = null;
      }
    }

    onGameComplete(won) {
      const now = Date.now();
      if (now - this._lastResultEmittedAt < 1800) {
        return;
      }
      this._lastResultEmittedAt = now;
      this.captureBalance();
      sendRuntimeMessage({
        type: 'GAME_RESULT',
        won: won,
        betAmount: this.betAmount,
        odds: this.odds,
        balance: this.balance,
        game: this.gameType
      });
    }

    async placeBetAuto(amount, shouldBet = true, stakeRevision) {
      if (!shouldBet || !this.automationEnabled) return false;
      void stakeRevision;

      const now = Date.now();
      if (now - this.lastBetTime < this.minTimeBetweenBets) {
        return false;
      }
      this.lastBetTime = now;

      this.betAmount = amount;

      if (this.betInputElement) {
        try {
          if (!this.isControlPresent(this.betInputElement)) {
            this.betInputElement = null;
            this.findUIElements();
          }
          if (!this.betInputElement) {
            return false;
          }
          this.betInputElement.focus();
          const SC = globalThis.StakeCurrency;
          let valueStr;
          if (SC) {
            const profile = SC.getProfile(this.currencyCode);
            valueStr =
              profile.fractionDigits === 0
                ? String(Math.round(amount))
                : amount.toFixed(profile.fractionDigits);
          } else {
            valueStr = String(amount);
          }
          const inputProto = window.HTMLInputElement && window.HTMLInputElement.prototype;
          const desc = inputProto && Object.getOwnPropertyDescriptor(inputProto, 'value');
          if (desc && desc.set) {
            desc.set.call(this.betInputElement, '');
            desc.set.call(this.betInputElement, valueStr);
          } else {
            this.betInputElement.value = '';
            this.betInputElement.value = valueStr;
          }
          this.betInputElement.dispatchEvent(new Event('input', { bubbles: true }));
          if (typeof InputEvent === 'function') {
            this.betInputElement.dispatchEvent(
              new InputEvent('input', { bubbles: true, inputType: 'insertText', data: valueStr })
            );
          }
          this.betInputElement.dispatchEvent(new Event('change', { bubbles: true }));
          try {
            this.betInputElement.dispatchEvent(new FocusEvent('blur', { bubbles: true }));
          } catch (_) {
            /* ignore */
          }
          await new Promise(function (resolve) {
            requestAnimationFrame(resolve);
          });
          await this.sleep(420);
        } catch (e) {
          errC('placeBetAuto:input', e);
          return false;
        }
      } else {
        warnC('placeBetAuto', 'no bet input element');
        return false;
      }

      if (this.placeBetButton) {
        try {
          if (!this.isNodeUsable(this.placeBetButton)) {
            this.placeBetButton = null;
            this.findUIElements();
          }
          if (!this.placeBetButton) {
            return false;
          }
          this.placeBetButton.scrollIntoView({ block: 'center' });
          await this.sleep(200);
          this.placeBetButton.click();
          this.placeBetButton.dispatchEvent(new MouseEvent('click', { bubbles: true }));
          logC('placeBetAuto', 'click dispatched');
          return true;
        } catch (e) {
          errC('placeBetAuto:click', e);
          return false;
        }
      }
      warnC('placeBetAuto', 'no place button');
      return false;
    }

    sleep(ms) {
      return new Promise(resolve => setTimeout(resolve, ms));
    }

    clearBetInputField() {
      if (!this.betInputElement || !this.isControlPresent(this.betInputElement)) {
        return;
      }
      try {
        const el = this.betInputElement;
        const inputProto = window.HTMLInputElement && window.HTMLInputElement.prototype;
        const desc = inputProto && Object.getOwnPropertyDescriptor(inputProto, 'value');
        if (desc && desc.set) {
          desc.set.call(el, '');
        } else {
          el.value = '';
        }
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
        logC('clearBetInputField', 'ok');
      } catch (e) {
        warnC('clearBetInputField', e);
      }
    }

    sendUpdate() {
      if (_extensionMessagingDead || this._pollStopped) {
        return;
      }
      const hasControls =
        !!this.betInputElement &&
        !!this.placeBetButton &&
        this.isControlPresent(this.betInputElement) &&
        this.isControlPresent(this.placeBetButton);
      const betButtonReady =
        !!this.placeBetButton &&
        this.isControlPresent(this.placeBetButton) &&
        this.placeBetButton.disabled !== true;

      const data = {
        balance: this.balance,
        currencyCode: this.currencyCode,
        currencySymbol: this.currencySymbol,
        game: this.gameType,
        odds: this.odds,
        betAmount: this.betAmount,
        automationEnabled: this.automationEnabled,
        hasUIElements: hasControls,
        betButtonReady: betButtonReady,
        timestamp: Date.now()
      };

      const sig = `${data.balance}|${data.currencyCode}|${data.game}|${data.odds}|${data.automationEnabled}|${hasControls}|${betButtonReady}`;
      const t = data.timestamp;
      if (sig === this._lastSendSig && t - this._lastSendAt < 650) {
        return;
      }
      this._lastSendSig = sig;
      this._lastSendAt = t;

      sendRuntimeMessage({
        type: 'STAKE_STATE',
        payload: data
      });
    }

    setAutomationEnabled(enabled) {
      this.automationEnabled = enabled;
      this.reschedulePoll();
    }

    navigateToGame(gameName) {
      window.location.href = `/casino/games/${gameName}`;
    }

    getDebugInfo() {
      return {
        balance: this.balance,
        currencyCode: this.currencyCode,
        currencySymbol: this.currencySymbol,
        game: this.gameType,
        odds: this.odds,
        betInputFound: !!this.betInputElement,
        placeBetButtonFound: !!this.placeBetButton,
        betInputDetails: this.betInputElement ? {
          type: this.betInputElement.type,
          placeholder: this.betInputElement.placeholder,
          value: this.betInputElement.value
        } : null,
        buttonText: this.placeBetButton ? this.placeBetButton.textContent : null
      };
    }
  }

  const automation = new StakeAutomation();
  _automationInstance = automation;
  automation.startAutomation();

  chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    function reply(payload) {
      try {
        sendResponse(payload);
      } catch (e) {
        warnC('onMessage:reply', 'channel closed', e && e.message);
      }
    }

    if (request.type !== 'DEBUG_INFO' && request.type !== 'GET_STATE') {
      logC('onMessage', request.type);
    }

    if (request.type === 'CLEAR_BET_INPUT') {
      automation.clearBetInputField();
      reply({ ok: true });
      return false;
    }
    if (request.type === 'PLACE_BET_AUTO') {
      let responded = false;
      function replyOnce(payload) {
        if (responded) {
          return;
        }
        responded = true;
        reply(payload);
      }
      const p = automation.placeBetAuto(request.amount, request.shouldBet, request.stakeRevision);
      void Promise.resolve(p)
        .then(function (success) {
          logC('PLACE_BET_AUTO', 'done', !!success);
          replyOnce({ success: !!success });
        })
        .catch(function (e) {
          errC('PLACE_BET_AUTO', e);
          replyOnce({ success: false });
        });
      return true;
    }
    if (request.type === 'SET_AUTOMATION') {
      automation.setAutomationEnabled(request.enabled);
      reply({ status: 'ok' });
    } else if (request.type === 'NAVIGATE_GAME') {
      automation.navigateToGame(request.game);
      reply({ status: 'ok' });
    } else if (request.type === 'DEBUG_INFO') {
      reply(automation.getDebugInfo());
    } else if (request.type === 'GET_STATE') {
      reply({
        state: {
          balance: automation.balance,
          currencyCode: automation.currencyCode,
          currencySymbol: automation.currencySymbol,
          game: automation.gameType,
          odds: automation.odds
        }
      });
    }
    return false;
  });

  window.__stakeAutomation = automation;
})();
