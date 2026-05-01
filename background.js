// Background service worker
// Handles state persistence, Kelly Criterion calculations, and automated betting

importScripts('currency.js');

const LOG = '[StakePortfolio:worker]';

function logW(area, ...args) {
  console.log(LOG, area, ...args);
}

function warnW(area, ...args) {
  console.warn(LOG, area, ...args);
}

function errW(area, ...args) {
  console.error(LOG, area, ...args);
}

function sealPromiseLike(value) {
  try {
    void Promise.resolve(value).catch(function () {});
  } catch (e) {
    errW('promise', e);
  }
}

function safeSendResponse(sendResponse, payload) {
  try {
    sendResponse(payload);
  } catch (e) {
    warnW('sendResponse', 'port closed or duplicate', e && e.message);
  }
}

class PortfolioSupervisor {
  constructor() {
    this.portfolio = this.createDefaultPortfolio();
    this.gameStats = this.createDefaultGameStats();
    /** Counts only for the current automation run (limits); persisted in chrome.storage.local. */
    this.automationSession = { totalBets: 0, totalLosses: 0 };
    this._portfolioHydrated = false;
    this._pendingSeedBalance = null;

    this.currentData = {
      balance: 0,
      game: null,
      odds: 1,
      betAmount: 0,
      automationEnabled: false,
      currencyCode: 'USD',
      currencySymbol: '$'
    };

    this.automationConfig = {
      enabled: false,
      riskLevel: 'moderate',
      pauseOnStreak: true,
      autoRecord: true,
      targetGames: ['dice', 'limbo', 'mines'],
      sessionStartTime: null,
      maxSessionTime: 3600000,
      maxLosses: 5,
      maxBetsPerSession: 100,
      profitTarget: 0,
      autoBetCooldownMs: 4500,
      minConvictionToBet: 44,
      minConfidenceToBet: 41,
      passOnConvictionRegression: true,
      oddsOptimizeAggression: 0.55,
      /** Extra fractional-Kelly dampener on top of risk cap (0.08–1.0). */
      liveKellyScale: 0.42
    };

    this.recommendations = {};
    this.losingStreak = 0;
    this._saveStateTimer = null;
    this._maxSessionEntries = 400;
    /** Tab id that last sent STAKE_STATE (content script source of truth). */
    this.stakeContentTabId = null;
    this._lastAutoBetAt = 0;
    this._lastAutoHealAt = 0;
    this._lastConvictionSnapshot = null;
    this._lastClearStakeAt = 0;
    this._dataTick = 0;
    /** High-water balance for session drawdown / max DD (in-memory + saved via portfolio.maxDrawdown). */
    this._peakBalanceObserved = 0;
    this.loadState();
  }

  createDefaultPortfolio() {
    return {
      initialBalance: 0,
      currentBalance: 0,
      totalBets: 0,
      totalWins: 0,
      totalLosses: 0,
      winRate: 0,
      roi: 0,
      maxDrawdown: 0,
      sessions: []
    };
  }

  createDefaultGameStats() {
    const seed = {
      dice: 1.5,
      limbo: 1.8,
      mines: 1.5,
      plinko: 1.5,
      crash: 2.0,
      blackjack: 2.0,
      roulette: 2.0,
      baccarat: 2.0
    };
    const o = {};
    Object.keys(seed).forEach((g) => {
      o[g] = {
        wins: 0,
        losses: 0,
        totalWagered: 0,
        avgOdds: seed[g],
        oddsSum: 0,
        oddsCount: 0
      };
    });
    return o;
  }

  mergeGameStats(stored) {
    const base = this.createDefaultGameStats();
    const empty = () => ({
      wins: 0,
      losses: 0,
      totalWagered: 0,
      avgOdds: 2,
      oddsSum: 0,
      oddsCount: 0
    });
    const keys = new Set([...Object.keys(base), ...Object.keys(stored || {})]);
    const out = {};
    keys.forEach((g) => {
      const def = base[g] || empty();
      out[g] = { ...def, ...(stored && stored[g] ? stored[g] : {}) };
      if (out[g].oddsCount > 0 && out[g].oddsSum > 0) {
        out[g].avgOdds = out[g].oddsSum / out[g].oddsCount;
      }
    });
    return out;
  }

  recomputePortfolioDerived() {
    const initial = this.portfolio.initialBalance || 0;
    const cur = this.portfolio.currentBalance || 0;
    if (initial > 0) {
      this.portfolio.roi = ((cur - initial) / initial) * 100;
    } else {
      this.portfolio.roi = 0;
    }
    const tb = this.portfolio.totalBets || 0;
    this.portfolio.winRate = tb > 0 ? this.portfolio.totalWins / tb : 0;

    const peak = this._peakBalanceObserved || 0;
    if (peak > 0 && cur > 0 && cur <= peak) {
      const dd = ((peak - cur) / peak) * 100;
      if (dd > (this.portfolio.maxDrawdown || 0)) {
        this.portfolio.maxDrawdown = Math.round(dd * 100) / 100;
      }
    }
  }

  applyBalanceBaseline(balance) {
    if (typeof balance !== 'number' || !Number.isFinite(balance) || balance <= 0) {
      return;
    }
    const ib = this.portfolio.initialBalance;
    if (ib == null || ib <= 0) {
      this.portfolio.initialBalance = balance;
      this.scheduleSaveState();
    }
  }

  loadState() {
    chrome.storage.local.get(
      ['portfolio', 'gameStats', 'automationConfig', 'automationSession'],
      (result) => {
        const err = chrome.runtime.lastError;
        if (err) {
          warnW('storage.load', err.message);
          return;
        }
        if (result.portfolio) {
          this.portfolio = { ...this.createDefaultPortfolio(), ...result.portfolio };
          if (!Array.isArray(this.portfolio.sessions)) {
            this.portfolio.sessions = [];
          }
        }
        if (result.gameStats) {
          this.gameStats = this.mergeGameStats(result.gameStats);
        }
        if (result.automationConfig) {
          this.automationConfig = { ...this.automationConfig, ...result.automationConfig };
        }
        if (result.automationSession) {
          this.automationSession = {
            totalBets: result.automationSession.totalBets || 0,
            totalLosses: result.automationSession.totalLosses || 0
          };
        }
        this._portfolioHydrated = true;
        if (this._pendingSeedBalance != null) {
          this.applyBalanceBaseline(this._pendingSeedBalance);
          this._pendingSeedBalance = null;
        }
        this.recomputePortfolioDerived();
        logW('storage.load', 'ok');
      }
    );
  }

  saveState() {
    chrome.storage.local.set({
      portfolio: this.portfolio,
      gameStats: this.gameStats,
      automationConfig: this.automationConfig,
      automationSession: this.automationSession
    }, () => {
      const err = chrome.runtime.lastError;
      if (err) {
        warnW('storage.save', err.message);
      }
    });
  }

  scheduleSaveState() {
    if (this._saveStateTimer) {
      clearTimeout(this._saveStateTimer);
    }
    this._saveStateTimer = setTimeout(() => {
      this._saveStateTimer = null;
      this.saveState();
    }, 300);
  }

  getAutoBetCooldownMs() {
    const v = Number(this.automationConfig.autoBetCooldownMs);
    if (!Number.isFinite(v)) {
      return 4500;
    }
    return Math.min(10000, Math.max(3000, Math.round(v)));
  }

  getAutoBetRemainingMs() {
    return Math.max(0, this.getAutoBetCooldownMs() - (Date.now() - this._lastAutoBetAt));
  }

  maybeForwardClearStake() {
    const rec = this.recommendations;
    if (!rec || !rec.clearStake || !this.automationConfig.enabled) {
      return;
    }
    const t = Date.now();
    if (t - this._lastClearStakeAt < 2200) {
      return;
    }
    this._lastClearStakeAt = t;
    this.sendToStakeContent({ type: 'CLEAR_BET_INPUT' });
  }

  // Update real-time data from content script
  updateData(data) {
    try {
      const prev = this.currentData || {};
      this.currentData = {
        ...data,
        currencyCode: data.currencyCode || prev.currencyCode || 'USD',
        currencySymbol: data.currencySymbol || prev.currencySymbol || '$'
      };
      this.portfolio.currentBalance = data.balance;
      if (typeof data.balance === 'number' && data.balance > 0) {
        this._peakBalanceObserved = Math.max(this._peakBalanceObserved || 0, data.balance);
      }

      if (!this._portfolioHydrated) {
        this._pendingSeedBalance = data.balance;
      } else {
        this.applyBalanceBaseline(data.balance);
      }
      this.recomputePortfolioDerived();

      this._dataTick++;
      if (this._dataTick % 45 === 0) {
        logW('state:sample', {
          balance: data.balance,
          game: data.game,
          hasUI: data.hasUIElements,
          currency: data.currencyCode
        });
      }

      this.calculateRecommendations();
      this.maybeForwardClearStake();

      if (this.automationConfig.enabled) {
        if (this.currentData.automationEnabled === false) {
          const t = Date.now();
          if (t - this._lastAutoHealAt > 5000) {
            this._lastAutoHealAt = t;
            logW('autoHeal', 'SET_AUTOMATION true (content was false)');
            this.sendToStakeContent({ type: 'SET_AUTOMATION', enabled: true });
          }
        }
        this.attemptAutoBet();
      }
    } catch (e) {
      errW('updateData', e);
    }
  }

  // Kelly Criterion calculator
  kellyFraction(winProb, odds) {
    const b = odds - 1;
    const q = 1 - winProb;
    const numerator = winProb * b - q;
    const denominator = b;

    if (denominator === 0) return 0;

    let kelly = numerator / denominator;
    
    // Apply risk level
    const riskMultipliers = {
      conservative: 0.5,
      moderate: 1.0,
      aggressive: 2.0,
      turbo: 2.5
    };

    kelly = kelly * (riskMultipliers[this.automationConfig.riskLevel] || 1.0);
    
    // Safety: cap at max percentage
    const maxBetPercent = this.getMaxBetPercent();
    kelly = Math.max(0, Math.min(kelly, maxBetPercent / 100));
    
    return kelly;
  }

  getMaxBetPercent() {
    const limits = {
      conservative: 1,
      moderate: 5,
      aggressive: 10,
      turbo: 15
    };
    return limits[this.automationConfig.riskLevel] || 5;
  }

  // Win probability for EV display (edge-adjusted vs fair implied 1/odds)
  estimateWinProbability(game, odds, currencyCode) {
    const theoretical = 1 / odds;
    const houseEdgeMultiplier =
      typeof StakeCurrency !== 'undefined'
        ? StakeCurrency.getProfile(currencyCode || 'USD').houseEdgeHint
        : 0.96;
    return Math.max(0.01, Math.min(0.99, theoretical * houseEdgeMultiplier));
  }

  /** Fair implied probability for Kelly sizing (at fair odds Kelly=0; risk caps still apply below). */
  estimateFairWinProbability(odds) {
    const theoretical = 1 / odds;
    return Math.max(0.01, Math.min(0.99, theoretical));
  }

  resolveEffectiveOdds(game, rawOdds) {
    const n = Number(rawOdds);
    if (Number.isFinite(n) && n > 1.001) {
      return n;
    }
    if (game && this.gameStats[game] && this.gameStats[game].avgOdds > 1) {
      return this.gameStats[game].avgOdds;
    }
    return 2;
  }

  // Expected value
  calculateEV(betAmount, odds, winProb) {
    const profit = betAmount * (odds - 1);
    const loss = betAmount;
    const ev = winProb * profit - (1 - winProb) * loss;
    const evPercent = (ev / betAmount) * 100;
    return { ev, evPercent };
  }

  // Losing streak detection
  detectLosingStreak() {
    const recentGames = this.portfolio.sessions.slice(-10);
    let streak = 0;
    for (let i = recentGames.length - 1; i >= 0; i--) {
      if (!recentGames[i].won) {
        streak++;
      } else {
        break;
      }
    }
    return streak;
  }

  detectWinningStreak() {
    const recentGames = this.portfolio.sessions.slice(-15);
    let streak = 0;
    for (let i = recentGames.length - 1; i >= 0; i--) {
      if (recentGames[i].won) {
        streak++;
      } else {
        break;
      }
    }
    return streak;
  }

  /** Recent rounds for this game only (newest first), for live Kelly p̂. */
  getSessionsForGame(gameKey, maxN) {
    if (!gameKey || !Array.isArray(this.portfolio.sessions)) {
      return [];
    }
    const gk = String(gameKey).toLowerCase().replace(/[^a-z0-9]/g, '');
    const out = [];
    const sessions = this.portfolio.sessions;
    for (let i = sessions.length - 1; i >= 0 && out.length < maxN; i--) {
      const s = sessions[i];
      if (!s) {
        continue;
      }
      const sg = String(s.game || '').toLowerCase().replace(/[^a-z0-9]/g, '');
      if (sg === gk) {
        out.push(s);
      }
    }
    return out;
  }

  /**
   * Win probability for Kelly: blend fair implied, house prior, and recent
   * observed outcomes (Beta-style shrinkage). Updates every tick as sessions grow.
   */
  estimateLiveKellyWinProbability(game, odds, currencyCode) {
    const fair = this.estimateFairWinProbability(odds);
    const house = this.estimateWinProbability(game, odds, currencyCode);
    const gk = game ? String(game).toLowerCase().replace(/[^a-z0-9]/g, '') : '';
    const recent = this.getSessionsForGame(gk || game, 72);
    let wins = 0;
    const n = recent.length;
    for (let i = 0; i < n; i++) {
      if (recent[i].won) {
        wins++;
      }
    }
    const pBayes = (wins + 0.5) / (n + 1);
    const shrink = n < 5 ? 0.32 : n < 14 ? 0.52 : 0.74;
    const pShrunk = shrink * pBayes + (1 - shrink) * fair;
    const wData = Math.min(1, n / 30);
    const blended = (1 - wData) * house + wData * pShrunk;
    return Math.max(0.02, Math.min(0.987, blended));
  }

  // Main decision engine
  calculateRecommendations() {
    try {
    const { balance, game } = this.currentData;
    const currencyCode = this.currentData.currencyCode || 'USD';
    const hasUI = this.currentData.hasUIElements !== false;

    const odds = this.resolveEffectiveOdds(game, this.currentData.odds);

    if (!game || !balance || balance <= 0) {
      this.recommendations = { valid: false, reason: 'Missing data', currencyCode };
      return;
    }

    const initialBal = this.portfolio.initialBalance || 0;
    const profitTarget = Number(this.automationConfig.profitTarget) || 0;
    if (
      this.automationConfig.enabled &&
      profitTarget > 0 &&
      initialBal > 0 &&
      balance - initialBal >= profitTarget
    ) {
      this.automationConfig.enabled = false;
      this.recommendations = {
        valid: false,
        action: 'STOP',
        reason: `Profit target (+${profitTarget}) reached. Bot stopped.`,
        currencyCode
      };
      this.saveState();
      return;
    }

    // Automation run limits (persisted in automationSession, not lifetime totals)
    if (this.automationConfig.enabled) {
      const maxL = this.automationConfig.maxLosses;
      const maxB = this.automationConfig.maxBetsPerSession;
      if (this.automationSession.totalLosses >= maxL) {
        this.recommendations = {
          valid: false,
          action: 'STOP',
          reason: `Max losses (${maxL}) in this automation run. Stopped.`
        };
        this.automationConfig.enabled = false;
        this.saveState();
        return;
      }

      if (this.automationSession.totalBets >= maxB) {
        this.recommendations = {
          valid: false,
          action: 'STOP',
          reason: `Max bets (${maxB}) in this automation run. Stopped.`
        };
        this.automationConfig.enabled = false;
        this.saveState();
        return;
      }
    }

    const winProbEV = this.estimateWinProbability(game, odds, currencyCode);
    const winProbLive = this.estimateLiveKellyWinProbability(game, odds, currencyCode);
    const { ev, evPercent } = this.calculateEV(1, odds, winProbEV);
    const minUnit =
      typeof StakeCurrency !== 'undefined'
        ? StakeCurrency.getProfile(currencyCode).minStake
        : 0.01;
    const capFrac = this.getMaxBetPercent() / 100;
    const kScaleRaw = Number(this.automationConfig.liveKellyScale);
    const liveKellyScale = Number.isFinite(kScaleRaw)
      ? Math.min(1, Math.max(0.08, kScaleRaw))
      : 0.42;

    let kellyFracCapped = this.kellyFraction(winProbLive, odds);
    let kellyBet = Math.min(kellyFracCapped * liveKellyScale, capFrac);
    const fairImp = 1 / odds;
    let kellySized = balance * kellyBet;
    let kellyFloorNote = '';
    if (kellyBet < 1e-11 || kellySized < minUnit * 1.01) {
      const floorHint =
        typeof StakeCurrency !== 'undefined'
          ? StakeCurrency.bankrollFloor(balance, currencyCode)
          : Math.max(minUnit, balance * 0.001);
      kellySized = Math.max(floorHint, minUnit);
      if (winProbLive <= fairImp + 1e-6) {
        kellyFloorNote = `Live Kelly <=0 (p~ ${(winProbLive * 100).toFixed(1)}% vs fair ${(fairImp * 100).toFixed(1)}%). Floor stake. `;
      } else {
        kellyFloorNote = `Kelly fraction tiny — floor stake. `;
      }
    }
    const recommendedBet = Math.max(minUnit, kellySized);
    const losingStreak = this.detectLosingStreak();
    const peakBal = this._peakBalanceObserved || balance;
    const sessionDrawdownPct =
      peakBal > 0 && balance > 0 ? Math.max(0, ((peakBal - balance) / peakBal) * 100) : 0;

    let action = 'BET';
    let reason =
      `Kelly-live p~ ${(winProbLive * 100).toFixed(1)}% · f ${(kellyBet * 100).toFixed(3)}% bankroll (scale x${liveKellyScale.toFixed(2)}). EV ${evPercent.toFixed(2)}%. ` +
      kellyFloorNote;
    let confidence = 46;
    if (evPercent > 0) {
      confidence += 8;
    } else if (evPercent > -5) {
      confidence += 2;
    }
    if (evPercent < 0) {
      confidence += Math.max(-26, Math.round(evPercent * 0.9));
    }

    // Losing streak management
    if (losingStreak > 3 && this.automationConfig.pauseOnStreak) {
      action = 'SKIP';
      reason += `Losing streak (${losingStreak}). Taking break. `;
      confidence -= 28;
    }

    // Bet sizing (currency-aware floor — e.g. NGN minimum stake bands)
    const bankrollFloor =
      typeof StakeCurrency !== 'undefined'
        ? StakeCurrency.bankrollFloor(balance, currencyCode)
        : Math.max(0.01, balance * 0.001);
    let betSize = Math.max(
      bankrollFloor,
      Math.min(recommendedBet, balance * capFrac)
    );

    const winningStreak = this.detectWinningStreak();
    const hotStreak = winningStreak >= 3;
    if (hotStreak && action === 'BET') {
      betSize = Math.min(betSize * 1.2, balance * capFrac);
    }

    if (odds < 2.5) {
      confidence += 5;
      reason += `Moderate odds. `;
    }
    if (balance > this.portfolio.initialBalance) {
      confidence += 6;
      reason += `In profit. `;
    }

    confidence = Math.max(18, Math.min(100, confidence));

    const winProbNum = winProbEV * 100;
    const kellyEdgeSignal = (winProbLive - fairImp) * 100;
    const evAdj = Math.max(0, Math.min(50, (evPercent + 10) / 2));
    let conviction = Math.round(Math.min(100, Math.max(0, confidence * 0.45 + winProbNum * 0.35 + evAdj * 0.2)));
    if (action === 'SKIP') {
      conviction = Math.min(conviction, 45);
    }

    conviction = Math.round(
      Math.min(100, Math.max(0, conviction + Math.min(14, Math.max(-12, kellyEdgeSignal * 0.65))))
    );

    if (evPercent < 0) {
      conviction = Math.max(0, conviction - Math.min(40, Math.round(-evPercent * 1.12)));
    }
    if (sessionDrawdownPct > 1.2) {
      conviction = Math.max(
        0,
        conviction - Math.min(28, Math.round((sessionDrawdownPct - 1.2) * 1.75))
      );
      reason += `Session −${sessionDrawdownPct.toFixed(1)}% vs peak. `;
    }

    let sizingBoost = 1;
    if (action === 'BET') {
      const agg = Number(this.automationConfig.oddsOptimizeAggression);
      const a = Number.isFinite(agg) ? Math.min(1, Math.max(0, agg)) : 0.55;
      sizingBoost =
        1 +
        Math.min(0.12, a * Math.max(0, conviction - 46) * 0.0026) * (kellyEdgeSignal > 0.15 ? 1.06 : 1);
      betSize = Math.min(betSize * sizingBoost, balance * capFrac);
    }

    if (action === 'BET' && sessionDrawdownPct > 2.5) {
      const trim = Math.min(0.5, (sessionDrawdownPct - 2.5) * 0.042);
      betSize = Math.max(bankrollFloor, betSize * (1 - trim));
    }

    let clearStake = false;
    const minConvCfg = Number(this.automationConfig.minConvictionToBet);
    let convNeed = Number.isFinite(minConvCfg) ? minConvCfg : 44;
    convNeed += Math.min(16, Math.floor(sessionDrawdownPct * 0.4));
    convNeed += Math.min(10, losingStreak * 2);
    if (evPercent < -3) {
      convNeed += Math.min(14, Math.round(-evPercent - 3));
    }
    convNeed = Math.min(82, Math.round(convNeed));

    if (action === 'BET' && this.automationConfig.enabled && evPercent < -20) {
      action = 'SKIP';
      reason += `EV too poor for automation (${evPercent.toFixed(1)}%). `;
      clearStake = true;
    } else if (
      action === 'BET' &&
      this.automationConfig.enabled &&
      sessionDrawdownPct > 9 &&
      losingStreak >= 3
    ) {
      action = 'SKIP';
      reason += `Drawdown ${sessionDrawdownPct.toFixed(1)}% with ${losingStreak} recent losses — stand down. `;
      clearStake = true;
    } else if (action === 'BET' && this.automationConfig.enabled && conviction < convNeed) {
      action = 'SKIP';
      reason += `Conviction ${conviction} < ${convNeed} (adaptive gate). Pass. `;
      conviction = Math.min(conviction, 44);
      clearStake = true;
    } else if (
      action === 'BET' &&
      this.automationConfig.enabled &&
      this.automationConfig.passOnConvictionRegression !== false &&
      this._lastConvictionSnapshot != null &&
      winningStreak >= 3 &&
      conviction < this._lastConvictionSnapshot - 12
    ) {
      action = 'SKIP';
      reason += `Conviction cooled after wins (${this._lastConvictionSnapshot}→${conviction}). Pass. `;
      clearStake = true;
    }

    this._lastConvictionSnapshot = conviction;

    const minConfCfg = Number(this.automationConfig.minConfidenceToBet);
    const confNeed = Number.isFinite(minConfCfg) ? minConfCfg : 41;

    const shouldAutoPlay =
      action === 'BET' &&
      this.automationConfig.enabled &&
      conviction >= convNeed &&
      confidence >= confNeed &&
      evPercent > -22 &&
      hasUI &&
      betSize > 0;

    let stakeForDisplay = betSize;
    if (action === 'SKIP' && clearStake) {
      stakeForDisplay = bankrollFloor;
    }

    const roundedStake =
      typeof StakeCurrency !== 'undefined'
        ? StakeCurrency.clampStake(stakeForDisplay, currencyCode)
        : Math.floor(stakeForDisplay * 100) / 100;

    this.recommendations = {
      valid: true,
      action,
      confidence,
      conviction,
      hotStreak,
      winningStreak,
      recommendedBet: roundedStake,
      kellyFraction: (kellyBet * 100).toFixed(3),
      liveKellyWinProb: Math.round(winProbLive * 1000) / 10,
      liveKellyScale: liveKellyScale,
      kellyEdgeVsFairPct: Math.round(kellyEdgeSignal * 10) / 10,
      winProbability: (winProbEV * 100).toFixed(1),
      ev: ev.toFixed(2),
      evPercent: evPercent.toFixed(2),
      odds,
      losingStreak,
      reason: reason.trim(),
      shouldAutoPlay,
      clearStake,
      sizingBoost,
      autoBetCooldownMs: this.getAutoBetCooldownMs(),
      autoBetRemainingMs: this.getAutoBetRemainingMs(),
      currencyCode,
      sessionDrawdownPct: Math.round(sessionDrawdownPct * 10) / 10,
      adaptiveConvictionRequired: convNeed,
      bankrollPct:
        initialBal > 0 ? Math.round((balance / initialBal) * 1000) / 10 : 100
    };
    } catch (e) {
      errW('calculateRecommendations', e);
      this.recommendations = {
        valid: false,
        reason: 'Recommendation error',
        currencyCode: this.currentData.currencyCode || 'USD'
      };
    }
  }

  pickStakeTabId(callback) {
    chrome.tabs.query({ currentWindow: true }, (tabs) => {
      const list = (tabs || []).filter((t) => t.url && /https?:\/\/([^/]*\.)?stake\.com/i.test(t.url));
      const chosen = list.find((t) => t.active) || list[0];
      callback(chosen ? chosen.id : null);
    });
  }

  /**
   * Prefer the tab that last sent STAKE_STATE; fall back to any stake.com tab in this window.
   */
  resolveStakeTabId(callback) {
    const afterPick = (id) => {
      if (id != null) {
        this.stakeContentTabId = id;
      }
      callback(id);
    };

    if (this.stakeContentTabId != null) {
      chrome.tabs.get(this.stakeContentTabId, (tab) => {
        if (chrome.runtime.lastError || !tab) {
          this.stakeContentTabId = null;
          this.pickStakeTabId(afterPick);
          return;
        }
        callback(tab.id);
      });
      return;
    }

    this.pickStakeTabId(afterPick);
  }

  sendToStakeContent(message) {
    const dispatch = (tabId) => {
      try {
        if (
          message.type === 'PLACE_BET_AUTO' ||
          message.type === 'SET_AUTOMATION' ||
          message.type === 'CLEAR_BET_INPUT'
        ) {
          logW('tabs:send', message.type, 'tab', tabId);
        }
        sealPromiseLike(chrome.tabs.sendMessage(tabId, message));
      } catch (e) {
        errW('tabs:send', message.type, e);
      }
    };

    this.resolveStakeTabId((id) => {
      if (id == null) {
        warnW('tabs', 'no Stake tab — open stake.com (message:', message.type, ')');
        return;
      }
      dispatch(id);
    });
  }

  // Attempt to auto-place bet
  attemptAutoBet() {
    const rec = this.recommendations;

    if (!rec.valid || !rec.shouldAutoPlay) {
      return;
    }

    const live = this.currentData || {};
    if (live.betButtonReady === false) {
      return;
    }

    const now = Date.now();
    if (now - this._lastAutoBetAt < this.getAutoBetCooldownMs()) {
      return;
    }
    this._lastAutoBetAt = now;

    logW('autoBet', 'PLACE_BET_AUTO', {
      amount: rec.recommendedBet,
      currency: this.currentData.currencyCode,
      action: rec.action,
      shouldAutoPlay: rec.shouldAutoPlay
    });

    this.sendToStakeContent({
      type: 'PLACE_BET_AUTO',
      amount: rec.recommendedBet,
      shouldBet: true,
      stakeRevision: Date.now()
    });
  }

  bumpGameOddsRecord(gs, oddsVal) {
    const o = typeof oddsVal === 'number' && oddsVal > 1.001 ? oddsVal : 2;
    gs.oddsSum = (gs.oddsSum || 0) + o;
    gs.oddsCount = (gs.oddsCount || 0) + 1;
    gs.avgOdds = gs.oddsSum / gs.oddsCount;
  }

  ensureGameStatsBucket(gameKey) {
    if (!gameKey) {
      return null;
    }
    if (!this.gameStats[gameKey]) {
      this.gameStats[gameKey] = {
        wins: 0,
        losses: 0,
        totalWagered: 0,
        avgOdds: 2,
        oddsSum: 0,
        oddsCount: 0
      };
    }
    return this.gameStats[gameKey];
  }

  resetPortfolioFromUser() {
    this.portfolio = this.createDefaultPortfolio();
    this.gameStats = this.createDefaultGameStats();
    this.automationSession = { totalBets: 0, totalLosses: 0 };
    this.losingStreak = 0;
    const b = this.currentData && typeof this.currentData.balance === 'number' ? this.currentData.balance : 0;
    if (b > 0) {
      this.portfolio.initialBalance = b;
      this.portfolio.currentBalance = b;
      this._peakBalanceObserved = b;
    } else {
      this._peakBalanceObserved = 0;
    }
    try {
      this.calculateRecommendations();
    } catch (e) {
      errW('resetPortfolioFromUser', e);
    }
    this.saveState();
    logW('portfolio', 'reset from user');
  }

  // Record a game result
  recordResult(won, betAmount, odds, game, reportedBalance) {
    const rawG = game != null && game !== '' ? String(game) : String(this.currentData.game || '');
    let g = rawG.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (!g) {
      g = this.currentData.game || 'unknown';
    }
    const oddsVal =
      typeof odds === 'number' && odds > 1.001 ? odds : (this.currentData.odds || 2);
    logW('gameResult', won ? 'WIN' : 'LOSS', { game: g, betAmount, odds: oddsVal });
    const entry = {
      won,
      betAmount,
      odds: oddsVal,
      game: g,
      timestamp: Date.now()
    };
    this.portfolio.sessions.push(entry);

    if (typeof reportedBalance === 'number' && Number.isFinite(reportedBalance) && reportedBalance > 0) {
      this.portfolio.currentBalance = reportedBalance;
      this.currentData.balance = reportedBalance;
      this._peakBalanceObserved = Math.max(this._peakBalanceObserved || 0, reportedBalance);
    }

    const gs = this.ensureGameStatsBucket(g);

    if (won) {
      this.portfolio.totalWins++;
      if (gs) {
        gs.wins++;
        gs.totalWagered += betAmount || 0;
        this.bumpGameOddsRecord(gs, oddsVal);
      }
      this.losingStreak = 0;
    } else {
      this.portfolio.totalLosses++;
      this.losingStreak++;
      if (gs) {
        gs.losses++;
        gs.totalWagered += betAmount || 0;
        this.bumpGameOddsRecord(gs, oddsVal);
      }
    }

    this.portfolio.totalBets++;
    if (this.automationConfig.enabled) {
      this.automationSession.totalBets++;
      if (!won) {
        this.automationSession.totalLosses++;
      }
    }

    this.recomputePortfolioDerived();

    if (this.portfolio.sessions.length > this._maxSessionEntries) {
      const trim = this.portfolio.sessions.length - this._maxSessionEntries;
      this.portfolio.sessions.splice(0, trim);
    }

    if (this.automationConfig.enabled) {
      if (this.automationSession.totalLosses >= this.automationConfig.maxLosses) {
        this.automationConfig.enabled = false;
        warnW('limits', 'max automation-run losses — automation OFF');
      }
    }

    this.scheduleSaveState();
  }

  // Get portfolio stats
  getPortfolioStats() {
    return {
      portfolio: this.portfolio,
      recommendations: this.recommendations,
      gameStats: this.gameStats,
      automationConfig: this.automationConfig,
      automationSession: this.automationSession,
      currentData: this.currentData,
      autoBetCooldownMs: this.getAutoBetCooldownMs(),
      autoBetRemainingMs: this.getAutoBetRemainingMs()
    };
  }

  // Enable/disable automation
  setAutomationEnabled(enabled) {
    logW('automation', enabled ? 'ENABLED' : 'DISABLED');
    this.automationConfig.enabled = enabled;
    if (enabled) {
      this.automationConfig.sessionStartTime = Date.now();
      this.automationSession = { totalBets: 0, totalLosses: 0 };
      const b = this.currentData && this.currentData.balance;
      if (typeof b === 'number' && b > 0) {
        this._peakBalanceObserved = b;
      }
    }
    this.saveState();
    
    this.sendToStakeContent({
      type: 'SET_AUTOMATION',
      enabled: enabled
    });
  }
}

const supervisor = new PortfolioSupervisor();

function initSidePanel() {
  if (!chrome.sidePanel?.setPanelBehavior) {
    logW('sidePanel', 'API not available');
    return;
  }
  try {
    sealPromiseLike(chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }));
    logW('sidePanel', 'openPanelOnActionClick set');
  } catch (e) {
    errW('sidePanel', e);
  }
}

chrome.runtime.onInstalled.addListener(initSidePanel);
chrome.runtime.onStartup.addListener(initSidePanel);
initSidePanel();

// Listen for messages
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  try {
    if (request.type !== 'STAKE_STATE') {
      logW('message', request.type);
    }
  if (request.type === 'STAKE_STATE') {
    if (sender.tab && sender.tab.id != null) {
      supervisor.stakeContentTabId = sender.tab.id;
    }
    supervisor.updateData(request.payload);
    sendResponse({ status: 'ok' });
  } else if (request.type === 'GET_STATS') {
    sendResponse(supervisor.getPortfolioStats());
  } else if (request.type === 'RECORD_RESULT') {
    supervisor.recordResult(
      request.won,
      request.betAmount,
      request.odds,
      request.game,
      request.balance
    );
    sendResponse({ status: 'recorded' });
  } else if (request.type === 'GAME_RESULT') {
    supervisor.recordResult(
      request.won,
      request.betAmount,
      request.odds,
      request.game,
      request.balance
    );
    sendResponse({ status: 'recorded' });
  } else if (request.type === 'RESET_PORTFOLIO') {
    supervisor.resetPortfolioFromUser();
    sendResponse({ status: 'ok' });
  } else if (request.type === 'SET_AUTOMATION') {
    supervisor.setAutomationEnabled(request.enabled);
    sendResponse({ status: 'ok' });
  } else if (request.type === 'UPDATE_CONFIG') {
    supervisor.automationConfig = { ...supervisor.automationConfig, ...request.config };
    supervisor.saveState();
    sendResponse({ status: 'ok' });
  } else if (request.type === 'FORWARD_PLACE_BET') {
    supervisor.sendToStakeContent({
      type: 'PLACE_BET_AUTO',
      amount: request.amount,
      shouldBet: true
    });
    sendResponse({ ok: true });
  } else if (request.type === 'FORWARD_DEBUG') {
    let responded = false;
    supervisor.resolveStakeTabId((tabId) => {
      if (tabId == null) {
        if (!responded) {
          responded = true;
          safeSendResponse(sendResponse, null);
        }
        return;
      }
      chrome.tabs.sendMessage(tabId, { type: 'DEBUG_INFO' }, (resp) => {
        const err = chrome.runtime.lastError;
        if (err) {
          warnW('tabs', 'DEBUG_INFO', err.message);
        }
        if (!responded) {
          responded = true;
          safeSendResponse(sendResponse, resp || null);
        }
      });
    });
    return true;
  } else if (request.type === 'FORWARD_GET_STATE') {
    let responded = false;
    supervisor.resolveStakeTabId((tabId) => {
      if (tabId == null) {
        if (!responded) {
          responded = true;
          safeSendResponse(sendResponse, null);
        }
        return;
      }
      chrome.tabs.sendMessage(tabId, { type: 'GET_STATE' }, (resp) => {
        const err = chrome.runtime.lastError;
        if (err) {
          warnW('tabs', 'GET_STATE', err.message);
        }
        if (!responded) {
          responded = true;
          safeSendResponse(sendResponse, resp || null);
        }
      });
    });
    return true;
  } else if (request.type === 'NAVIGATE_STAKE_GAME') {
    const game = request.game;
    if (!game) {
      safeSendResponse(sendResponse, { ok: false });
      return;
    }
    let responded = false;
    const url = `https://stake.com/casino/games/${encodeURIComponent(game)}`;
    supervisor.resolveStakeTabId((tabId) => {
      if (tabId != null) {
        chrome.tabs.update(tabId, { url }, () => {
          const err = chrome.runtime.lastError;
          if (err) {
            warnW('tabs.update', err.message);
          }
          if (!responded) {
            responded = true;
            safeSendResponse(sendResponse, { ok: true });
          }
        });
        return;
      }
      chrome.tabs.create({ url }, (created) => {
        const err = chrome.runtime.lastError;
        if (err) {
          warnW('tabs.create', err.message);
        }
        if (created && created.id != null) {
          supervisor.stakeContentTabId = created.id;
        }
        if (!responded) {
          responded = true;
          safeSendResponse(sendResponse, { ok: true });
        }
      });
    });
    return true;
  } else {
    warnW('message', 'unknown type', request && request.type);
  }
  } catch (e) {
    errW('onMessage', request && request.type, e);
    try {
      sendResponse({ error: String(e && e.message) });
    } catch (_) {}
  }
});

chrome.runtime.onSuspend.addListener(() => {
  if (supervisor._saveStateTimer) {
    clearTimeout(supervisor._saveStateTimer);
    supervisor._saveStateTimer = null;
  }
  supervisor.saveState();
});
