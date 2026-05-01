/**
 * Stake wallet currency: detection, numeric parsing, stake rounding, display.
 * NGN (Naira) uses higher absolute minimum stake floors vs USD-cent fiat.
 */
(function (global) {
  const PROFILES = {
    NGN: {
      code: 'NGN',
      symbol: '₦',
      minStake: 10,
      fractionDigits: 2,
      bankrollFloorRatio: 0.002,
      displayLocale: 'en-NG',
      houseEdgeHint: 0.96
    },
    USD: {
      code: 'USD',
      symbol: '$',
      minStake: 0.01,
      fractionDigits: 2,
      bankrollFloorRatio: 0.001,
      displayLocale: 'en-US',
      houseEdgeHint: 0.96
    },
    EUR: {
      code: 'EUR',
      symbol: '€',
      minStake: 0.01,
      fractionDigits: 2,
      bankrollFloorRatio: 0.001,
      displayLocale: 'de-DE',
      houseEdgeHint: 0.96
    },
    GBP: {
      code: 'GBP',
      symbol: '£',
      minStake: 0.01,
      fractionDigits: 2,
      bankrollFloorRatio: 0.001,
      displayLocale: 'en-GB',
      houseEdgeHint: 0.96
    },
    CAD: {
      code: 'CAD',
      symbol: 'C$',
      minStake: 0.01,
      fractionDigits: 2,
      bankrollFloorRatio: 0.001,
      displayLocale: 'en-CA',
      houseEdgeHint: 0.96
    },
    BRL: {
      code: 'BRL',
      symbol: 'R$',
      minStake: 0.01,
      fractionDigits: 2,
      bankrollFloorRatio: 0.001,
      displayLocale: 'pt-BR',
      houseEdgeHint: 0.96
    },
    JPY: {
      code: 'JPY',
      symbol: '¥',
      minStake: 1,
      fractionDigits: 0,
      bankrollFloorRatio: 0.001,
      displayLocale: 'ja-JP',
      houseEdgeHint: 0.96
    },
    INR: {
      code: 'INR',
      symbol: '₹',
      minStake: 1,
      fractionDigits: 2,
      bankrollFloorRatio: 0.002,
      displayLocale: 'en-IN',
      houseEdgeHint: 0.96
    }
  };

  const DETECTION_ORDER = [
    { code: 'NGN', re: /(?:₦|\bNGN\b|\bNaira\b)/i },
    { code: 'INR', re: /(?:₹|\bINR\b|\bRs\.?\b)/i },
    { code: 'JPY', re: /(?:¥|\bJPY\b)/ },
    { code: 'EUR', re: /(?:€|\bEUR\b)/ },
    { code: 'GBP', re: /(?:£|\bGBP\b)/ },
    { code: 'BRL', re: /(?:R\$\s*|\bBRL\b)/i },
    { code: 'CAD', re: /(?:\bCAD\b|C\$\s*)/i },
    { code: 'USD', re: /(?:\$|\bUSD\b)/ }
  ];

  function getProfile(code) {
    if (!code) return PROFILES.USD;
    const upper = String(code).toUpperCase();
    return PROFILES[upper] || PROFILES.USD;
  }

  function detectCurrencyFromText(text) {
    if (!text || typeof text !== 'string') {
      return { code: 'USD', symbol: '$', matched: false };
    }
    const sample = text.slice(0, 8000);
    for (let i = 0; i < DETECTION_ORDER.length; i++) {
      const row = DETECTION_ORDER[i];
      if (row.re.test(sample)) {
        const p = getProfile(row.code);
        return { code: p.code, symbol: p.symbol, matched: true };
      }
    }
    return { code: 'USD', symbol: '$', matched: false };
  }

  /**
   * Parse a money string (handles 1,234.56 and 1.234,56).
   */
  function parseMoneyNumber(raw) {
    if (raw == null) return NaN;
    let s = String(raw).trim();
    s = s.replace(/[^\d,.\s]/g, '').replace(/\s+/g, '');
    if (!s) return NaN;
    const lastComma = s.lastIndexOf(',');
    const lastDot = s.lastIndexOf('.');
    if (lastComma > -1 && lastDot > -1) {
      if (lastComma > lastDot) {
        s = s.replace(/\./g, '').replace(',', '.');
      } else {
        s = s.replace(/,/g, '');
      }
    } else if (lastComma > -1 && lastDot === -1) {
      const parts = s.split(',');
      if (parts.length === 2 && parts[1].length <= 2) {
        s = parts[0].replace(/,/g, '') + '.' + parts[1];
      } else {
        s = s.replace(/,/g, '');
      }
    } else {
      s = s.replace(/,/g, '');
    }
    const n = parseFloat(s);
    return Number.isFinite(n) ? n : NaN;
  }

  /**
   * Try to read balance + currency from a single text blob.
   */
  function parseBalanceLine(text) {
    const detected = detectCurrencyFromText(text);
    const patterns = [
      /₦\s*([\d,.\s]+)/,
      /\bNGN\s*([\d,.\s]+)/i,
      /R\$\s*([\d,.\s]+)/i,
      /[$€£]\s*([\d,.\s]+)/,
      /\b([\d,.\s]+)\s*(?:₦|USD|EUR|GBP|NGN|CAD|BRL|INR|JPY)\b/i
    ];
    for (let i = 0; i < patterns.length; i++) {
      const m = text.match(patterns[i]);
      if (m) {
        const val = parseMoneyNumber(m[1]);
        if (Number.isFinite(val) && val > 0) {
          if (i === 0 || i === 1) {
            const p = getProfile('NGN');
            return { value: val, code: p.code, symbol: p.symbol };
          }
          if (i === 2) {
            const p = getProfile('BRL');
            return { value: val, code: p.code, symbol: p.symbol };
          }
          return { value: val, code: detected.code, symbol: detected.symbol };
        }
      }
    }
    const loose = text.match(/([\d,]+\.?\d{0,8})/);
    if (loose) {
      const val = parseMoneyNumber(loose[1]);
      if (Number.isFinite(val) && val > 0) {
        return { value: val, code: detected.code, symbol: detected.symbol };
      }
    }
    return null;
  }

  function clampStake(amount, currencyCode) {
    const p = getProfile(currencyCode);
    if (p.fractionDigits === 0) {
      const n = Math.round(amount);
      return Math.max(p.minStake, n);
    }
    const pow = Math.pow(10, p.fractionDigits);
    const stepped = Math.round(amount * pow) / pow;
    return Math.max(p.minStake, stepped);
  }

  function bankrollFloor(balance, currencyCode) {
    const p = getProfile(currencyCode);
    const raw = balance * p.bankrollFloorRatio;
    return Math.max(p.minStake, raw);
  }

  function formatDisplay(amount, currencyCode) {
    const p = getProfile(currencyCode);
    const n = Number(amount);
    if (!Number.isFinite(n)) return '—';
    try {
      return new Intl.NumberFormat(p.displayLocale, {
        style: 'currency',
        currency: p.code,
        minimumFractionDigits: p.fractionDigits,
        maximumFractionDigits: p.fractionDigits
      }).format(n);
    } catch (_) {
      return `${p.symbol}${n.toFixed(p.fractionDigits)}`;
    }
  }

  global.StakeCurrency = {
    PROFILES,
    getProfile,
    detectCurrencyFromText,
    parseMoneyNumber,
    parseBalanceLine,
    clampStake,
    bankrollFloor,
    formatDisplay
  };
})(typeof self !== 'undefined' ? self : this);
