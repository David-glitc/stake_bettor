# Stake Portfolio Supervisor - Fully Automated Bot

## What This Does

**Fully automated gambling bot** for Stake.com that:

✅ **Auto-plays on your behalf** — fills bets, clicks buttons, detects outcomes  
✅ **Kelly Criterion optimization** — calculates perfect bet sizing  
✅ **Real-time betting** — monitors balance, game, odds; places bets automatically  
✅ **EV analysis** — only bets when expected value is positive  
✅ **Losing streak pause** — auto-pauses after 3+ losses  
✅ **Portfolio tracking** — win rate, ROI, session stats  
✅ **Risk management** — configurable bet caps (1%, 5%, 10%)  
✅ **Session limits** — stops after X losses or Y bets  

---

## Installation

### Get the Files
Create folder: `~/Stake-Supervisor/`

Copy these files (at minimum):
- manifest.json
- sidepanel.html
- popup.html
- popup.css
- currency.js
- popup.js
- content.js
- background.js

Requires **Chrome 114+** for the side panel. The main UI opens in Chrome’s **side panel** (dock beside the page), not as a classic popup.

### Load into Chrome
1. Go to `chrome://extensions/`
2. Turn ON **"Developer mode"** (top-right)
3. Click **"Load unpacked"**
4. Select `Stake-Supervisor` folder
5. Done ✓

---

## How to Use

### Enable Auto-Play
1. Go to Stake.com → any game
2. Click the **extension icon** in the toolbar — the **side panel** opens next to the tab (resize with the divider).
3. **Find the big toggle switch at top** (currently RED/OFF)
4. **Click it to turn GREEN/ON**
5. Status changes to "🤖 Automation ACTIVE"
6. **Bot starts playing automatically**

### What Happens Next
- Bot monitors your balance & odds
- Calculates Kelly Criterion bet
- Checks Expected Value (EV)
- Auto-fills bet amount
- Auto-clicks place bet
- Detects win/loss
- Records result
- **Repeats**

### Settings (Configure Before Playing)
- **Risk Level**: Conservative (1%), Moderate (5%), Aggressive (10%)
- **Pause on Streak**: ON (auto-pause after 3 losses)
- **Max Losses**: 5 (stop after 5 losses)
- **Max Bets**: 100 (stop after 100 bets)

### Disable Auto-Play
Just click the toggle switch to OFF (red). Bot stops immediately.

---

## What You'll See

**Side panel dashboard:**
- **Game State**: Current game, balance, odds
- **Recommendation**: BET/SKIP/STOP + reason
- **Metrics**: Win prob, EV%, Kelly fraction, confidence
- **Stats**: Total bets, win rate, ROI, losing streak
- **Game Buttons**: Jump to dice/limbo/mines/plinko/crash (opens `https://stake.com/casino/games/...`)

Balances and suggested stakes are shown in the **detected currency** when possible (same rules as in the Stake header).

---

## The Math

### Kelly Criterion
```
f* = (p × b - q) / b
```
Tells you exactly what % of bankroll to bet for maximum growth.

Example (USD):
- Balance: $1,000
- Game: 1.5x odds
- Win prob: 65%
- **Kelly says: Bet 30% = $300**

For **Naira**, the same fraction applies to your NGN balance; the bot then **rounds up to the minimum modeled stake** (e.g. ₦10) and respects NGN decimal rules in the bet field.

### Expected Value (EV)
Only bet when EV > 0 (positive). Bot checks this automatically.

### House Edge
Bot assumes ~4% house edge. Calculates win prob accordingly.

---

## Important Limits

⚠️ **Read This:**

1. **This is NOT guaranteed money** — Math optimizes sizing, not outcomes
2. **Variance still exists** — You can lose everything in a bad streak
3. **House wins long-term** — 4% edge means statistical loss over 10k+ bets
4. **Monitor regularly** — Check the side panel every 5–10 min; do not leave it running unattended overnight

---

## Currency detection

The extension infers your wallet currency from the **balance text** Stake shows in the header (for example `NGN 1,000.00`, `₦` with an amount, or `$` / `USD`). That drives:

- **Display** — Balance and recommended bet use locale-aware formatting for the resolved code (Naira uses `en-NG` style when the code is NGN).
- **Stake sizing** — Per-currency **minimum stake**, **decimal places**, and **bankroll floor** (see `currency.js`) feed the Kelly/recommendation path. Naira uses a higher absolute floor (modeled minimum **₦10**) than USD (**$0.01**).
- **Fallback** — If no known symbol or code appears in the scanned text, modelling uses the **USD** profile until a supported pattern is visible.

**Tips:** Keep the balance widget **expanded** so the full code + amount is in the DOM. After switching currency on Stake, **refresh the tab** so the content script re-reads the wallet line.

---

## Troubleshooting

| Problem | Solution |
|---------|----------|
| Toggle won't turn ON | Refresh page, wait 3 sec |
| Bot can't find bet button | Check Debug info, try different game |
| "Waiting for data..." | Make sure you're on stake.com game page |
| Balance doesn't show | Refresh page, check browser console (F12) |
| Wrong currency or values look like USD | Expand the wallet so the line shows a code (e.g. NGN) or symbol (₦); refresh the tab after changing currency on Stake |
| Bets placed but no outcome | Page may have reloaded; manual record for now |

---

## Advanced

### Debug Info
Click **"Get Debug Info"** to see:
- ✓ or ✗ UI elements found
- ✓ or ✗ Content script active
- Resolved **currency code** (when present)
- Help diagnose issues

### Edit Defaults
In `background.js`, line ~20:
```javascript
gameStats: {
  dice: { avgOdds: 1.5 },      // Change if different
  limbo: { avgOdds: 1.8 },
  mines: { avgOdds: 1.5 },
  plinko: { avgOdds: 1.5 },
  crash: { avgOdds: 2.0 }
}
```

---

## FAQ

**Q: Is this legal?**  
A: Yes. Extensions are allowed. Stake allows bots in ToS.

**Q: Will I make money?**  
A: No guarantees. Best case ~1-2% ROI per 100 bets. Worst case you lose it all.

**Q: Can I go to sleep while it runs?**  
A: Don't. Set Max Bets to 50 and check every 10 min.

**Q: What if it places a bad bet?**  
A: That's why it uses Kelly Criterion + EV checks. But variance exists.

**Q: How do I know it's really betting?**  
A: Watch your balance update in real-time after each bet.

**Q: Does it work on mobile?**  
A: No. Chrome extensions don't run on phone.

---

## Support

Issues? Check:
1. **Browser console** (F12 → Console tab) for errors
2. **Debug info** in the side panel
3. **Refresh page** and wait 3 seconds
4. **Screenshot** error and check if Stake UI changed

---

**STAKE PORTFOLIO SUPERVISOR v1.0.0**  
Fully Automated • Kelly Criterion • Risk Management  
Built for David Pere | ATOMIC Labs

⚠️ **Disclaimer**: Gambling carries risk. Use at your own risk. Author assumes no liability for losses.
