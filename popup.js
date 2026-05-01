// Popup UI Controller for Stake Automation

const UI = {
  automationToggle: document.getElementById('automationToggle'),
  automationControl: document.querySelector('.automation-control'),
  automationStatus: document.getElementById('automationStatus'),
  toggleIndicator: document.getElementById('toggleIndicator'),

  currentGame: document.getElementById('currentGame'),
  currentBalance: document.getElementById('currentBalance'),
  balanceDelta: document.getElementById('balanceDelta'),
  bankrollLine: document.getElementById('bankrollLine'),
  currentOdds: document.getElementById('currentOdds'),
  statusBadge: document.getElementById('statusBadge'),

  nextBetLine: document.getElementById('nextBetLine'),
  convictionFill: document.getElementById('convictionFill'),
  convictionZone: document.getElementById('convictionZone'),
  convictionMeter: document.getElementById('convictionMeter'),

  recAction: document.getElementById('recAction'),
  recConfidence: document.getElementById('recConfidence'),
  recBet: document.getElementById('recBet'),
  recWinProb: document.getElementById('recWinProb'),
  recEV: document.getElementById('recEV'),
  recKelly: document.getElementById('recKelly'),
  recReason: document.getElementById('recReason'),

  totalBets: document.getElementById('totalBets'),
  winRate: document.getElementById('winRate'),
  roi: document.getElementById('roi'),
  losingStreak: document.getElementById('losingStreak'),
  winningStreak: document.getElementById('winningStreak'),

  streakBanner: document.getElementById('streakBanner'),
  streakBannerActions: document.getElementById('streakBannerActions'),

  placeBetBtn: document.getElementById('placeBetBtn'),
  skipBtn: document.getElementById('skipBtn'),
  resetBtn: document.getElementById('resetBtn'),
  debugBtn: document.getElementById('debugBtn'),
  resumeStreakBtn: document.getElementById('resumeStreakBtn'),

  riskLevel: document.getElementById('riskLevel'),
  profitTarget: document.getElementById('profitTarget'),
  pauseOnStreak: document.getElementById('pauseOnStreak'),
  autoRecord: document.getElementById('autoRecord'),
  maxLosses: document.getElementById('maxLosses'),
  maxBets: document.getElementById('maxBets'),
  autoBetCooldownSec: document.getElementById('autoBetCooldownSec'),
  minConvictionToBet: document.getElementById('minConvictionToBet'),
  passOnConvictionRegression: document.getElementById('passOnConvictionRegression'),
  oddsOptimizeAggression: document.getElementById('oddsOptimizeAggression'),
  liveKellyScale: document.getElementById('liveKellyScale'),

  debugUI: document.getElementById('debugUI'),
  debugContent: document.getElementById('debugContent'),

  betLogList: document.getElementById('betLogList'),
  betLogEmpty: document.getElementById('betLogEmpty'),
  sessionRiskLine: document.getElementById('sessionRiskLine'),
};

const PRESET_DEFAULTS = {
  conservative: { riskLevel: 'conservative', maxLosses: 3, maxBetsPerSession: 80 },
  balanced: { riskLevel: 'moderate', maxLosses: 5, maxBetsPerSession: 100 },
  aggressive: { riskLevel: 'aggressive', maxLosses: 8, maxBetsPerSession: 150 },
  degen: { riskLevel: 'turbo', maxLosses: 12, maxBetsPerSession: 200 },
};

let lastRecommendation = {};
let lastGameState = {};
let pollingTimer = null;
let liveAutomationOn = false;

const LOG = '[StakePortfolio:panel]';

function logP(area, ...args) {
  console.log(LOG, area, ...args);
}

function warnP(area, ...args) {
  console.warn(LOG, area, ...args);
}

function errP(area, ...args) {
  console.error(LOG, area, ...args);
}

/** Chrome APIs may return a thenable without `.catch`; never call `.catch` on raw return. */
function sealPromiseLike(value) {
  try {
    void Promise.resolve(value).catch(function (e) {
      warnP('promise', e && e.message);
    });
  } catch (e) {
    errP('promise', e);
  }
}

function sendRuntimeMessage(message) {
  try {
    sealPromiseLike(chrome.runtime.sendMessage(message));
  } catch (e) {
    errP('sendRuntimeMessage', message.type, e);
    stopPolling();
  }
}

function escapeHtml(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function handleStatsResponse(response) {
  const lastError = chrome.runtime.lastError;
  if (lastError) {
    const msg = lastError.message || '';
    if (msg.includes('Extension context invalidated')) {
      warnP('GET_STATS', 'extension context invalidated — stop polling');
      stopPolling();
      return;
    }
    if (
      msg.includes('Receiving end does not exist') ||
      msg.includes('message port closed') ||
      msg.includes('Could not establish connection')
    ) {
      return;
    }
    warnP('GET_STATS', msg);
    return;
  }
  if (!response) {
    warnP('GET_STATS', 'empty response');
    return;
  }
  const live = response.currentData;
  if (live) {
    lastGameState = {
      balance: live.balance,
      game: live.game,
      odds: live.odds,
      currencyCode: live.currencyCode,
      currencySymbol: live.currencySymbol,
    };
  }
  updateUI(response);
  lastRecommendation = response.recommendations || {};
}

function setupPanelTabs() {
  const tabBtns = document.querySelectorAll('.panel-tab');
  const panels = {
    live: document.getElementById('panel-live'),
    log: document.getElementById('panel-log'),
    risk: document.getElementById('panel-risk'),
  };
  if (!tabBtns.length || !panels.live) {
    return;
  }
  tabBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      const name = btn.dataset.tab;
      if (!name || !panels[name]) {
        return;
      }
      tabBtns.forEach((b) => {
        const on = b.dataset.tab === name;
        b.classList.toggle('panel-tab--active', on);
        b.setAttribute('aria-selected', on ? 'true' : 'false');
      });
      Object.keys(panels).forEach((k) => {
        const el = panels[k];
        if (el) {
          el.classList.toggle('panel-section--hidden', k !== name);
        }
      });
    });
  });
}

function renderBetLog(portfolio, currencyCode) {
  if (!UI.betLogList || !UI.betLogEmpty) {
    return;
  }
  const sessions = portfolio.sessions || [];
  if (sessions.length === 0) {
    UI.betLogEmpty.style.display = 'block';
    UI.betLogList.innerHTML = '';
    return;
  }
  UI.betLogEmpty.style.display = 'none';
  const rows = sessions.slice(-50).reverse();
  UI.betLogList.innerHTML = rows
    .map((s) => {
      const ts = s.timestamp ? new Date(s.timestamp) : null;
      const timeStr = ts
        ? ts.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', second: '2-digit' })
        : '—';
      const dayStr = ts ? ts.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) : '';
      const win = !!s.won;
      const cls = win ? 'win' : 'loss';
      const label = win ? 'Win' : 'Loss';
      const amt = formatMoneyAmount(typeof s.betAmount === 'number' ? s.betAmount : 0, currencyCode);
      const g = escapeHtml((s.game || '—').toString().toUpperCase());
      const oddsStr = typeof s.odds === 'number' && s.odds > 0 ? `${s.odds.toFixed(2)}x` : '—';
      return (
        `<div class="bet-log-row bet-log-row--${cls}">` +
        `<div class="bet-log-row__meta">${escapeHtml(dayStr)} ${escapeHtml(timeStr)}</div>` +
        `<div><span class="bet-log-row__game">${g}</span> · ${oddsStr} · <strong>${label}</strong></div>` +
        `<div class="bet-log-row__amt">${amt}</div>` +
        `</div>`
      );
    })
    .join('');
}

function convictionBand(n) {
  const v = typeof n === 'number' && Number.isFinite(n) ? n : 0;
  if (v >= 70) {
    return { label: 'STRONG', zone: 'strong' };
  }
  if (v >= 40) {
    return { label: 'NEUTRAL', zone: 'neutral' };
  }
  return { label: 'WEAK', zone: 'weak' };
}

function updateConvictionMeter(conviction, liveHint) {
  const c = typeof conviction === 'number' ? conviction : parseFloat(conviction) || 0;
  const pct = Math.max(0, Math.min(100, c));
  const band = convictionBand(pct);
  if (UI.convictionFill) {
    UI.convictionFill.style.width = pct + '%';
    UI.convictionFill.classList.remove(
      'conviction-meter__fill--weak',
      'conviction-meter__fill--neutral',
      'conviction-meter__fill--strong'
    );
    UI.convictionFill.classList.add('conviction-meter__fill--' + band.zone);
  }
  if (UI.convictionZone) {
    UI.convictionZone.textContent = band.label;
  }
  if (UI.convictionMeter) {
    UI.convictionMeter.setAttribute('aria-valuenow', String(Math.round(pct)));
  }
  if (UI.recConfidence) {
    const base =
      'Composite meter (edge, win %, Kelly shape). ' + Math.round(pct) + '/100';
    const extra =
      liveHint && String(liveHint).trim() ? ' · ' + String(liveHint).trim() : '';
    UI.recConfidence.textContent = base + extra + ' — not advice.';
  }
}

function renderGameNavOdds(gameStats) {
  document.querySelectorAll('[data-game-odds]').forEach((el) => {
    const g = el.getAttribute('data-game-odds');
    const gs = g && gameStats[g];
    if (gs && typeof gs.avgOdds === 'number' && gs.avgOdds > 1) {
      el.textContent = `${gs.avgOdds.toFixed(2)}x avg`;
    } else {
      el.textContent = '';
    }
  });
}

function syncRiskPresetHighlight() {
  if (!UI.riskLevel) {
    return;
  }
  const r = UI.riskLevel.value;
  let key = 'balanced';
  if (r === 'conservative') {
    key = 'conservative';
  } else if (r === 'aggressive') {
    key = 'aggressive';
  } else if (r === 'turbo') {
    key = 'degen';
  }
  document.querySelectorAll('.risk-preset').forEach((b) => {
    b.classList.toggle('risk-preset--active', b.dataset.preset === key);
  });
}

// ============ INITIALIZATION ============

document.addEventListener('DOMContentLoaded', () => {
  loadSettings();
  setupPanelTabs();
  setupEventListeners();
  setupKeyboardShortcuts();
  document.addEventListener('visibilitychange', restartPolling);
  startPolling();
});

// ============ EVENT LISTENERS ============

function setupEventListeners() {
  if (UI.automationToggle) {
    UI.automationToggle.addEventListener('change', (e) => {
      toggleAutomation(e.target.checked);
    });
  }

  if (UI.riskLevel) {
    UI.riskLevel.addEventListener('change', () => {
      syncRiskPresetHighlight();
      saveSettings();
    });
  }
  if (UI.pauseOnStreak) {
    UI.pauseOnStreak.addEventListener('change', () => saveSettings());
  }
  if (UI.autoRecord) {
    UI.autoRecord.addEventListener('change', () => saveSettings());
  }
  if (UI.maxLosses) {
    UI.maxLosses.addEventListener('change', () => saveSettings());
  }
  if (UI.maxBets) {
    UI.maxBets.addEventListener('change', () => saveSettings());
  }
  if (UI.profitTarget) {
    UI.profitTarget.addEventListener('change', () => saveSettings());
  }
  if (UI.autoBetCooldownSec) {
    UI.autoBetCooldownSec.addEventListener('change', () => saveSettings());
  }
  if (UI.minConvictionToBet) {
    UI.minConvictionToBet.addEventListener('change', () => saveSettings());
  }
  if (UI.passOnConvictionRegression) {
    UI.passOnConvictionRegression.addEventListener('change', () => saveSettings());
  }
  if (UI.oddsOptimizeAggression) {
    UI.oddsOptimizeAggression.addEventListener('change', () => saveSettings());
  }
  if (UI.liveKellyScale) {
    UI.liveKellyScale.addEventListener('change', () => saveSettings());
  }

  document.querySelectorAll('.risk-preset').forEach((btn) => {
    btn.addEventListener('click', () => {
      const preset = btn.dataset.preset;
      const def = preset ? PRESET_DEFAULTS[preset] : null;
      if (!def || !UI.riskLevel) {
        return;
      }
      UI.riskLevel.value = def.riskLevel;
      if (UI.maxLosses) {
        UI.maxLosses.value = String(def.maxLosses);
      }
      if (UI.maxBets) {
        UI.maxBets.value = String(def.maxBetsPerSession);
      }
      syncRiskPresetHighlight();
      saveSettings();
    });
  });

  if (UI.placeBetBtn) {
    UI.placeBetBtn.addEventListener('click', placeBetManually);
  }
  if (UI.skipBtn) {
    UI.skipBtn.addEventListener('click', skipRound);
  }
  if (UI.resetBtn) {
    UI.resetBtn.addEventListener('click', resetSession);
  }
  if (UI.debugBtn) {
    UI.debugBtn.addEventListener('click', getDebugInfo);
  }
  if (UI.resumeStreakBtn) {
    UI.resumeStreakBtn.addEventListener('click', () => {
      if (UI.pauseOnStreak) {
        UI.pauseOnStreak.checked = false;
      }
      saveSettings();
      if (UI.streakBanner) {
        UI.streakBanner.classList.add('streak-banner--hidden');
        UI.streakBanner.textContent = '';
      }
      if (UI.streakBannerActions) {
        UI.streakBannerActions.classList.add('streak-banner__actions--hidden');
      }
    });
  }

  document.querySelectorAll('.game-btn').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      const t = e.currentTarget && e.currentTarget.closest
        ? e.currentTarget.closest('.game-btn')
        : e.currentTarget;
      const game = t && t.dataset ? t.dataset.game : null;
      if (game) {
        navigateToGame(game);
      }
    });
  });
}

function setupKeyboardShortcuts() {
  document.addEventListener('keydown', (e) => {
    if (e.target && e.target.closest && e.target.closest('input, textarea, select')) {
      return;
    }
    const k = typeof e.key === 'string' ? e.key.toLowerCase() : '';
    if (k === ' ') {
      e.preventDefault();
      placeBetManually();
    } else if (k === 'r') {
      resetSession();
    } else if (k === 'm') {
      if (UI.automationToggle) {
        UI.automationToggle.checked = false;
        toggleAutomation(false);
      }
    } else if (k === 'd') {
      getDebugInfo();
    }
  });
}

function applyAutomationVisual(enabled) {
  if (UI.automationToggle) {
    UI.automationToggle.checked = enabled;
  }
  if (UI.automationStatus) {
    UI.automationStatus.classList.toggle('automation-status--on', enabled);
    UI.automationStatus.classList.toggle('automation-status--off', !enabled);
    UI.automationStatus.textContent = enabled
      ? 'Live — auto stakes when edge clears gates'
      : 'Off — manual only (Space still fires a stake when BET is open)';
  }
  if (UI.toggleIndicator) {
    UI.toggleIndicator.textContent = enabled ? 'ON' : 'OFF';
  }
  if (UI.automationControl) {
    UI.automationControl.classList.toggle('active', enabled);
    UI.automationControl.classList.toggle('automation-control--live', enabled);
  }
}

// ============ AUTOMATION CONTROL ============

function toggleAutomation(enabled) {
  logP('toggleAutomation', enabled);
  liveAutomationOn = !!enabled;
  applyAutomationVisual(enabled);
  restartPolling();
  sendRuntimeMessage({
    type: 'SET_AUTOMATION',
    enabled: enabled,
  });
}

// ============ POLLING & UPDATES ============

function pollDelayMs() {
  if (document.visibilityState === 'hidden') {
    return 2000;
  }
  return liveAutomationOn ? 500 : 750;
}

function stopPolling() {
  if (pollingTimer !== null) {
    clearTimeout(pollingTimer);
    pollingTimer = null;
  }
}

function startPolling() {
  stopPolling();
  logP('poll', 'start');
  const tick = () => {
    try {
      chrome.runtime.sendMessage({ type: 'GET_STATS' }, handleStatsResponse);
    } catch (e) {
      errP('poll:tick', e);
      stopPolling();
      return;
    }
    pollingTimer = window.setTimeout(tick, pollDelayMs());
  };
  tick();
}

function restartPolling() {
  stopPolling();
  startPolling();
}

function resolveCurrencyCode(stats, rec) {
  const live = stats.currentData || {};
  return live.currencyCode || rec.currencyCode || lastGameState.currencyCode || 'USD';
}

function formatMoneyAmount(amount, currencyCode) {
  if (typeof amount !== 'number' || !Number.isFinite(amount)) {
    return '—';
  }
  if (typeof StakeCurrency !== 'undefined') {
    return StakeCurrency.formatDisplay(amount, currencyCode);
  }
  return `${currencyCode} ${amount.toFixed(2)}`;
}

function formatSignedDelta(delta, currencyCode) {
  if (typeof delta !== 'number' || !Number.isFinite(delta)) {
    return '';
  }
  if (Math.abs(delta) < 1e-12) {
    return '±0';
  }
  const sign = delta > 0 ? '+' : '−';
  return sign + formatMoneyAmount(Math.abs(delta), currencyCode);
}

function updateUI(stats) {
  const portfolio = stats.portfolio || {};
  const gameStats = stats.gameStats || {};
  const rec = stats.recommendations || {};
  const config = stats.automationConfig || {};
  const currencyCode = resolveCurrencyCode(stats, rec);

  liveAutomationOn = !!config.enabled;
  applyAutomationVisual(!!config.enabled);

  const live = stats.currentData || {};
  const displayGame = live.game || lastGameState.game;
  const displayBalance =
    typeof live.balance === 'number' ? live.balance : lastGameState.balance;
  const displayOdds = typeof live.odds === 'number' ? live.odds : lastGameState.odds;

  const initialBal =
    typeof portfolio.initialBalance === 'number' ? portfolio.initialBalance : 0;
  const balNum = typeof displayBalance === 'number' ? displayBalance : 0;

  if (UI.currentGame) {
    UI.currentGame.textContent = displayGame ? String(displayGame).toUpperCase() : '—';
  }
  if (UI.currentBalance) {
    UI.currentBalance.textContent = formatMoneyAmount(balNum, currencyCode);
  }
  if (UI.balanceDelta && initialBal > 0) {
    const delta = balNum - initialBal;
    const line = formatSignedDelta(delta, currencyCode);
    UI.balanceDelta.textContent = line;
    UI.balanceDelta.style.color = delta >= 0 ? '#10B981' : '#F87171';
  } else if (UI.balanceDelta) {
    UI.balanceDelta.textContent = '';
  }
  if (UI.bankrollLine) {
    if (initialBal > 0) {
      const pct =
        rec.bankrollPct != null
          ? rec.bankrollPct
          : Math.round((balNum / initialBal) * 1000) / 10;
      UI.bankrollLine.textContent = `Bankroll vs session start: ${pct}%`;
    } else {
      UI.bankrollLine.textContent = '';
    }
  }
  if (UI.currentOdds) {
    UI.currentOdds.textContent =
      displayOdds && displayOdds > 0 ? displayOdds.toFixed(2) + 'x' : '—';
  }

  renderGameNavOdds(gameStats);

  const convictionVal =
    typeof rec.conviction === 'number'
      ? rec.conviction
      : typeof rec.confidence === 'number'
        ? rec.confidence
        : parseFloat(rec.confidence) || 0;

  if (rec.valid) {
    const action = rec.action || 'WAIT';
    let actionColor = '#3B82F6';
    if (action === 'BET') {
      actionColor = '#10B981';
    } else if (action === 'SKIP') {
      actionColor = '#F59E0B';
    } else if (action === 'STOP') {
      actionColor = '#EF4444';
    }

    if (UI.recAction) {
      UI.recAction.textContent = action;
      UI.recAction.style.color = actionColor;
    }
    const meterParts = [];
    if (typeof rec.sizingBoost === 'number' && rec.sizingBoost > 1.004) {
      meterParts.push('opt +' + ((rec.sizingBoost - 1) * 100).toFixed(1) + '% stake');
    }
    if (
      config.enabled &&
      typeof rec.autoBetRemainingMs === 'number' &&
      rec.action === 'BET'
    ) {
      meterParts.push('next auto in ' + Math.ceil(rec.autoBetRemainingMs / 1000) + 's');
    }
    if (live.betButtonReady === false && rec.action === 'BET') {
      meterParts.push('waiting for bet button');
    }
    if (typeof rec.sessionDrawdownPct === 'number' && rec.sessionDrawdownPct > 0.05) {
      meterParts.push('DD ' + rec.sessionDrawdownPct.toFixed(1) + '%');
    }
    if (typeof rec.adaptiveConvictionRequired === 'number') {
      meterParts.push('need conv ' + rec.adaptiveConvictionRequired);
    }
    if (typeof rec.liveKellyWinProb === 'number') {
      meterParts.push('Kelly p~' + rec.liveKellyWinProb + '%');
    }
    if (typeof rec.kellyEdgeVsFairPct === 'number' && Math.abs(rec.kellyEdgeVsFairPct) > 0.05) {
      meterParts.push('edge vs fair ' + (rec.kellyEdgeVsFairPct > 0 ? '+' : '') + rec.kellyEdgeVsFairPct.toFixed(2) + '%');
    }
    updateConvictionMeter(convictionVal, meterParts.join(' · '));
    if (UI.recBet) {
      if (rec.action === 'SKIP' && rec.clearStake) {
        UI.recBet.textContent = '— (field cleared)';
      } else {
        UI.recBet.textContent = formatMoneyAmount(rec.recommendedBet, currencyCode);
      }
    }
    if (UI.recWinProb) {
      UI.recWinProb.textContent = `${rec.winProbability || '0'}%`;
    }
    if (UI.recEV) {
      UI.recEV.textContent = `${rec.evPercent || '0'}%`;
    }
    if (UI.recKelly) {
      UI.recKelly.textContent = `${rec.kellyFraction || '0'}%`;
    }
    if (UI.recReason) {
      UI.recReason.textContent = rec.reason || '';
    }
    if (UI.placeBetBtn) {
      UI.placeBetBtn.disabled = action !== 'BET';
    }

    if (UI.nextBetLine) {
      const oddsStr =
        rec.odds && rec.odds > 0 ? `${Number(rec.odds).toFixed(2)}x` : (displayOdds || 0).toFixed(2) + 'x';
      if (action === 'BET') {
        const hot = rec.hotStreak ? ' · HOT +20% stake' : '';
        const sz =
          typeof rec.sizingBoost === 'number' && rec.sizingBoost > 1.004
            ? ' · opt +' + ((rec.sizingBoost - 1) * 100).toFixed(1) + '%'
            : '';
        const arm =
          config.enabled && typeof rec.autoBetRemainingMs === 'number'
            ? ' · auto in ' + Math.ceil(rec.autoBetRemainingMs / 1000) + 's'
            : '';
        const btnWait = live.betButtonReady === false ? ' · waiting for bet button' : '';
        UI.nextBetLine.textContent =
          `BET ${formatMoneyAmount(rec.recommendedBet, currencyCode)} · ${oddsStr}${hot}${sz}${arm}${btnWait}`;
      } else if (action === 'SKIP') {
        const cleared = rec.clearStake ? ' · stake cleared' : '';
        UI.nextBetLine.textContent =
          'SKIP — ' + (rec.reason || '').slice(0, 100) + cleared;
      } else if (action === 'STOP') {
        UI.nextBetLine.textContent = 'STOP — ' + (rec.reason || '').slice(0, 120);
      } else {
        UI.nextBetLine.textContent = 'WAIT';
      }
    }

    const ls = rec.losingStreak || 0;
    const skipStreak =
      action === 'SKIP' && config.pauseOnStreak !== false && ls > 3;
    if (UI.streakBanner) {
      if (skipStreak) {
        UI.streakBanner.classList.remove('streak-banner--hidden');
        UI.streakBanner.textContent = `Cooldown after ${ls} losses — automation paused this round`;
      } else if (rec.clearStake && action === 'SKIP') {
        UI.streakBanner.classList.remove('streak-banner--hidden');
        UI.streakBanner.textContent = (rec.reason || 'Pass round — stake cleared').slice(0, 160);
      } else if (rec.hotStreak) {
        UI.streakBanner.classList.remove('streak-banner--hidden');
        UI.streakBanner.textContent = `Hot streak ×${rec.winningStreak || 0} — stake boosted (capped)`;
      } else {
        UI.streakBanner.classList.add('streak-banner--hidden');
        UI.streakBanner.textContent = '';
      }
    }
    if (UI.streakBannerActions) {
      if (skipStreak) {
        UI.streakBannerActions.classList.remove('streak-banner__actions--hidden');
      } else {
        UI.streakBannerActions.classList.add('streak-banner__actions--hidden');
      }
    }
  } else {
    const stopped = rec.action === 'STOP';
    if (UI.recAction) {
      UI.recAction.textContent = stopped ? 'STOP' : 'WAIT';
      UI.recAction.style.color = stopped ? '#EF4444' : '#94A3B8';
    }
    updateConvictionMeter(0);
    if (UI.recBet) {
      UI.recBet.textContent = '—';
    }
    if (UI.recWinProb) {
      UI.recWinProb.textContent = '—';
    }
    if (UI.recEV) {
      UI.recEV.textContent = '—';
    }
    if (UI.recKelly) {
      UI.recKelly.textContent = '—';
    }
    if (UI.recReason) {
      UI.recReason.textContent = rec.reason || 'Waiting for live data from Stake…';
    }
    if (UI.placeBetBtn) {
      UI.placeBetBtn.disabled = true;
    }
    if (UI.nextBetLine) {
      UI.nextBetLine.textContent = rec.reason ? String(rec.reason).slice(0, 140) : '—';
    }
    if (UI.streakBanner) {
      UI.streakBanner.classList.add('streak-banner--hidden');
      UI.streakBanner.textContent = '';
    }
    if (UI.streakBannerActions) {
      UI.streakBannerActions.classList.add('streak-banner__actions--hidden');
    }
  }

  if (UI.totalBets) {
    UI.totalBets.textContent = portfolio.totalBets || 0;
  }
  if (UI.winRate) {
    UI.winRate.textContent = ((portfolio.winRate || 0) * 100).toFixed(1) + '%';
  }
  const roiVal = portfolio.roi || 0;
  if (UI.roi) {
    UI.roi.textContent = (roiVal >= 0 ? '+' : '') + roiVal.toFixed(1) + '%';
    UI.roi.style.color = roiVal >= 0 ? '#10B981' : '#EF4444';
  }
  if (UI.losingStreak) {
    UI.losingStreak.textContent = rec.losingStreak != null ? rec.losingStreak : 0;
  }
  if (UI.winningStreak) {
    UI.winningStreak.textContent = rec.winningStreak != null ? rec.winningStreak : 0;
  }

  renderBetLog(portfolio, currencyCode);

  if (UI.sessionRiskLine) {
    const maxL = config.maxLosses != null ? config.maxLosses : 5;
    const maxB = config.maxBetsPerSession != null ? config.maxBetsPerSession : 100;
    const as = stats.automationSession || {};
    const runLoss = as.totalLosses != null ? as.totalLosses : 0;
    const runBet = as.totalBets != null ? as.totalBets : 0;
    const pt = Number(config.profitTarget) || 0;
    const lifeBets = portfolio.totalBets != null ? portfolio.totalBets : 0;
    UI.sessionRiskLine.textContent =
      `Run ${runLoss}/${maxL} losses · ${runBet}/${maxB} bets · lifetime bets ${lifeBets} · profit target ${pt > 0 ? pt : 'off'}` +
      (config.pauseOnStreak !== false ? ' · pause on 4+ loss streak' : '');
  }

  let status = 'READY';
  if (!rec.valid && rec.action === 'STOP') {
    status = 'STOP';
  } else if (config.enabled && rec.shouldAutoPlay) {
    status = 'AUTO';
  } else if (rec.action === 'BET') {
    status = 'BET';
  } else if (rec.action === 'SKIP') {
    status = 'SKIP';
  } else if (rec.action === 'STOP') {
    status = 'STOP';
  }
  if (UI.statusBadge) {
    UI.statusBadge.textContent = status;
  }
}

// ============ USER ACTIONS ============

function placeBetManually() {
  if (lastRecommendation.recommendedBet && lastRecommendation.valid) {
    logP('placeBetManually', lastRecommendation.recommendedBet);
    sendRuntimeMessage({
      type: 'FORWARD_PLACE_BET',
      amount: lastRecommendation.recommendedBet,
    });
  }
}

function skipRound() {}

function resetSession() {
  try {
    chrome.runtime.sendMessage({ type: 'RESET_PORTFOLIO' }, () => {
      void chrome.runtime.lastError;
      if (UI.automationToggle) {
        UI.automationToggle.checked = false;
      }
      toggleAutomation(false);
      window.location.reload();
    });
  } catch (e) {
    errP('resetSession', e);
    window.location.reload();
  }
}

function navigateToGame(game) {
  try {
    chrome.runtime.sendMessage({ type: 'NAVIGATE_STAKE_GAME', game }, () => {
      const err = chrome.runtime.lastError;
      if (err) {
        warnP('NAVIGATE_STAKE_GAME', err.message);
      }
    });
  } catch (e) {
    errP('NAVIGATE_STAKE_GAME', e);
  }
}

function getDebugInfo() {
  try {
    chrome.runtime.sendMessage({ type: 'FORWARD_DEBUG' }, (info) => {
      const err = chrome.runtime.lastError;
      if (err) {
        warnP('FORWARD_DEBUG', err.message);
      }
      if (info == null) {
        if (UI.debugUI) {
          UI.debugUI.textContent = 'No tab';
        }
        if (UI.debugContent) {
          UI.debugContent.textContent = 'Open stake.com';
        }
        return;
      }
      const ok = info.betInputFound && info.placeBetButtonFound;
      if (UI.debugUI) {
        UI.debugUI.textContent = ok ? 'OK' : 'Missing controls';
      }
      if (UI.debugContent) {
        UI.debugContent.textContent =
          (info.currencyCode || '') +
          ' · in:' +
          (info.betInputFound ? '1' : '0') +
          ' btn:' +
          (info.placeBetButtonFound ? '1' : '0');
      }
    });
  } catch (_) {
    if (UI.debugUI) {
      UI.debugUI.textContent = 'Busy';
    }
    if (UI.debugContent) {
      UI.debugContent.textContent = 'Reload extension or Stake tab';
    }
  }
}

// ============ SETTINGS MANAGEMENT ============

function clampIntSetting(value, lo, hi, fallback) {
  const v = parseInt(value, 10);
  if (!Number.isFinite(v)) {
    return fallback;
  }
  return Math.min(hi, Math.max(lo, v));
}

function clampFloatSetting(value, lo, hi, fallback) {
  const v = parseFloat(value);
  if (!Number.isFinite(v)) {
    return fallback;
  }
  return Math.min(hi, Math.max(lo, v));
}

function loadSettings() {
  chrome.storage.local.get(['automationConfig'], (result) => {
    if (result.automationConfig) {
      const config = result.automationConfig;
      if (UI.riskLevel) {
        UI.riskLevel.value = config.riskLevel || 'moderate';
      }
      if (UI.pauseOnStreak) {
        UI.pauseOnStreak.checked = config.pauseOnStreak !== false;
      }
      if (UI.autoRecord) {
        UI.autoRecord.checked = config.autoRecord !== false;
      }
      if (UI.maxLosses) {
        UI.maxLosses.value = config.maxLosses || 5;
      }
      if (UI.maxBets) {
        UI.maxBets.value = config.maxBetsPerSession || 100;
      }
      if (UI.profitTarget) {
        UI.profitTarget.value =
          config.profitTarget != null && config.profitTarget !== '' ? config.profitTarget : 0;
      }
      if (UI.autoBetCooldownSec) {
        const ms = Number(config.autoBetCooldownMs);
        const sec = Number.isFinite(ms) ? Math.round(ms / 1000) : 4;
        UI.autoBetCooldownSec.value = String(clampIntSetting(sec, 3, 10, 4));
      }
      if (UI.minConvictionToBet) {
        UI.minConvictionToBet.value = String(
          clampIntSetting(config.minConvictionToBet, 28, 55, 44)
        );
      }
      if (UI.passOnConvictionRegression) {
        UI.passOnConvictionRegression.checked = config.passOnConvictionRegression !== false;
      }
      if (UI.oddsOptimizeAggression) {
        UI.oddsOptimizeAggression.value = String(
          clampFloatSetting(config.oddsOptimizeAggression, 0, 1, 0.55)
        );
      }
      if (UI.liveKellyScale) {
        UI.liveKellyScale.value = String(
          clampFloatSetting(config.liveKellyScale, 0.08, 1, 0.42)
        );
      }
      syncRiskPresetHighlight();
    }
  });
}

function saveSettings() {
  const sec = UI.autoBetCooldownSec
    ? clampIntSetting(UI.autoBetCooldownSec.value, 3, 10, 4)
    : 4;
  const minConv = UI.minConvictionToBet
    ? clampIntSetting(UI.minConvictionToBet.value, 28, 55, 44)
    : 44;
  const oddsAgg = UI.oddsOptimizeAggression
    ? clampFloatSetting(UI.oddsOptimizeAggression.value, 0, 1, 0.55)
    : 0.55;
  const liveKelly = UI.liveKellyScale
    ? clampFloatSetting(UI.liveKellyScale.value, 0.08, 1, 0.42)
    : 0.42;

  const config = {
    riskLevel: UI.riskLevel ? UI.riskLevel.value : 'moderate',
    pauseOnStreak: UI.pauseOnStreak ? UI.pauseOnStreak.checked : true,
    autoRecord: UI.autoRecord ? UI.autoRecord.checked : true,
    maxLosses: UI.maxLosses ? parseInt(UI.maxLosses.value, 10) : 5,
    maxBetsPerSession: UI.maxBets ? parseInt(UI.maxBets.value, 10) : 100,
    profitTarget: UI.profitTarget ? parseFloat(UI.profitTarget.value) || 0 : 0,
    autoBetCooldownMs: sec * 1000,
    minConvictionToBet: minConv,
    passOnConvictionRegression: UI.passOnConvictionRegression
      ? UI.passOnConvictionRegression.checked
      : true,
    oddsOptimizeAggression: oddsAgg,
    liveKellyScale: liveKelly,
  };

  sendRuntimeMessage({
    type: 'UPDATE_CONFIG',
    config: config,
  });
}

// ============ CONTENT SCRIPT BRIDGE ============

try {
  chrome.runtime.sendMessage({ type: 'FORWARD_GET_STATE' }, (response) => {
    const err = chrome.runtime.lastError;
    if (err) {
      warnP('FORWARD_GET_STATE', err.message);
    } else if (response && response.state) {
      lastGameState = response.state;
      logP('FORWARD_GET_STATE', 'seeded');
    }
  });
} catch (e) {
  warnP('FORWARD_GET_STATE', e);
}

chrome.runtime.onMessage.addListener((request) => {
  if (request.type === 'GAME_STATE_UPDATE') {
    lastGameState = request.payload;
  }
});

setTimeout(() => {
  try {
    chrome.runtime.sendMessage({ type: 'GET_STATS' }, handleStatsResponse);
  } catch (e) {
    errP('startup:GET_STATS', e);
    stopPolling();
  }
}, 50);
