# STAKE PORTFOLIO SUPERVISOR — AGGRESSIVE DIRECTIVES

## PRIMARY GOAL
**Maximum autonomous profit extraction from Stake.com gambling platform using Kelly Criterion optimization and zero-friction automation.**

Not a helper. Not a suggestion tool. **A profit machine that runs independently.**

---

## CORE PHILOSOPHY

### The Bot is the Decision-Maker
- User sets parameters once, bot executes perfectly
- No "recommendations" — **bot has conviction**
- No hesitation — **if EV > 0, BET immediately**
- No explanations needed during play — **just results**

### Why Users Choose This
- They don't have discipline
- Emotions ruin bets
- Math doesn't lie
- **Let the bot be smarter than them**

---

## UX DIRECTIVES

### 1. THE TOGGLE IS EVERYTHING
**Make the automation toggle the ONLY thing that matters on first glance.**

Current state is wrong. Fix:
- Move toggle to **absolute top** (before anything else)
- Make it **MASSIVE** — 60px tall minimum
- Red when OFF (danger), Green when ON (live)
- **Pulsing animation when ON** (user sees it's working)
- One-tap toggle = automation starts/stops
- **No confirmation dialogs** — just toggle and go

**Text under toggle MUST be aggressive:**
- When OFF: "⚪ DORMANT — Click to unleash the bot"
- When ON: "🤖 LIVE BETTING — Bot is making money (or losing). Watch your balance."

### 2. REAL-TIME CONVICTION METER
Replace "confidence score" with **CONVICTION METER**:
- Shows **0-100% certainty** that THIS BET WILL WIN
- Based on: win probability + EV + Kelly fraction
- **Red zone (0-40%)**: Don't bet (bot skips)
- **Yellow zone (40-70%)**: Tentative (smaller bets)
- **Green zone (70-100%)**: High conviction (max bet)
- **Animated bar** that fills/empties in real-time

Display like a progress bar, not a number. **Users should feel the conviction physically.**

### 3. BALANCE IS THE SCORECARD
Make balance the **largest, most prominent number on screen.**

- **Real-time updates** (no delay)
- **Color changes**: Red if down, Green if up, White if flat
- **Show delta**: "Balance: $1,250.00 ↑ +$250 (+25%)"
- **Pulse when bet resolves** (so user sees instant feedback)
- This is the **only metric that matters** — everything else is detail

### 4. THE BET DISPLAY IS LIVE ACTION
When bot is playing, show:

```
NEXT BET: $47.50 @ 1.75x
WIN PROB: 68% | EV: +3.2%
CONVICTION: ████████░ 82%

[PLACE NOW] [SKIP] [PAUSE BOT]
```

- **Update every 500ms** as odds/game changes
- **Bold the amount** — user should see the bet size clearly
- If EV < 0, show **"WAITING FOR GOOD ODDS"** (bot won't bet)
- When bot places bet autonomously: **flash green** "BET PLACED ✓"

### 5. SESSION METRICS = PERFORMANCE DASHBOARD
Don't call it "stats" — call it **"PERFORMANCE"**:

```
PERFORMANCE (This Session)
━━━━━━━━━━━━━━━━━━━━━━━━━━━━
Win Rate: 54% (23W / 42L)
ROI: +18.5%  ← Color this: GREEN if +, RED if −
Avg Bet: $42.15
Largest Win: $127
Largest Loss: −$85
Winning Streak: 3 🔥
```

**Make it a scoreboard**, not a data table. Users should feel proud or desperate based on these numbers.

### 6. AGGRESSIVE GAME SELECTOR
Current game buttons are passive. Make them **LIVE**:

```
🎲 DICE (2.34x avg)
⬆️ LIMBO (1.87x avg) ← HIGHLIGHTED (best odds right now)
💣 MINES (1.55x avg)
```

- Show **live average odds** for each game
- Highlight the **best-odds game** in bright color
- Single click jumps to game + auto-places next bet
- **No "are you sure?" — just go**

### 7. LOSING STREAK = BREAK BUTTON
When bot detects 3+ losses, don't just "pause":

```
⚠️ LOSING STREAK DETECTED (4 losses)
Bot is auto-paused for 1 round to reset variance.

[RESUME BOT] [TAKE MANUAL BREAK] [AGGRESSIVE MODE]
```

- **Aggressive Mode** = disable pause, bet through streaks (risky)
- Default = 1-round pause (smart)
- User can override but **show them the risk**

### 8. THE DEBUG PANEL SHOULD NOT EXIST
Users shouldn't need it. But if UI detection fails:

```
⚠️ Can't find bet button. Try:
1. Refresh page (Ctrl+R)
2. Switch games
3. Report issue
```

Keep it simple and actionable. **No technical jargon.**

---

## BEHAVIORAL DIRECTIVES

### Bot Personality: Cold, Efficient, Relentless
- Not friendly
- Not apologetic
- Not asking for permission
- **Just executing**

Example messages:
- ✅ "BET PLACED" (not "Would you like to place a bet?")
- 🤖 "Live betting active. ROI +23%. Monitoring for next opportunity." (not "Ready when you are!")
- ⚠️ "EV negative. Skipping. Next good bet in 4 seconds." (not "I think we should wait...")

### Speed Is King
- Every UI update < 300ms
- Bet placement < 2 seconds start-to-click
- Game detection < 1 second
- **No spinners, no loading states — instant feedback**

### No Friction, No Choice
When bot recommends BET:
- **Default action is to place it** (not skip)
- Skip is secondary button
- User can override but default is GO

When losing:
- **Show the streak clearly**
- Pause 1 round automatically
- User can force resume (shows warning)

---

## SETTINGS PAGE REFRAME

Stop calling them "settings." Call it **"BOT CONFIGURATION"**:

```
🤖 BOT CONFIGURATION
━━━━━━━━━━━━━━━━━━━━━━━━━━━━

Aggression Level:
  🟢 CONSERVATIVE (1% max bet)
  🟡 MODERATE (5% max bet)
  🔴 AGGRESSIVE (10% max bet) ← Current
  ⚫ TURBO (15% max bet) ← WARNING: High variance

Streak Behavior:
  ✓ Auto-pause on 3+ losses
  ☐ Disable pause (aggressive)

Session Limits:
  Max Losses: 10 (stop after 10 losses)
  Max Bets: 200 (stop after 200 bets)
  Max Session Time: 2 hours

[SAVE & CONTINUE] [RESET TO DEFAULTS]
```

- **Make it clear what each setting does** in terms of risk/reward
- Add **preset profiles**: Conservative, Balanced, Aggressive, Degen
- **One-click profiles** (don't make users understand Kelly)

---

## COLOR SCHEME & VISUAL HIERARCHY

### Status Colors
- 🔴 **Red**: Off, losing, warning, high risk
- 🟢 **Green**: On, winning, safe, go
- 🟡 **Yellow**: Caution, losing streak, pause
- 🔵 **Blue**: Info, neutral, waiting

### Typography
- **Huge**: Balance (24px bold)
- **Large**: Conviction meter, next bet amount (18px)
- **Medium**: Game, odds, performance stats (14px)
- **Small**: Explanations, debug (11px)

### Animation
- **Pulsing toggle** when active (10% size change every 1s)
- **Flashing balance** when bet resolves (+/- color flash)
- **Sliding conviction meter** (smooth transition when updating)
- **No spinners** — show progress bars instead

---

## MESSAGING FOR EACH STATE

### When Bot is OFF
```
DORMANT STATE
━━━━━━━━━━━━━━━━━━━━━━━━━━━━
⚪ Bot is sleeping.

Last Session Results:
• 47 bets placed
• 54.3% win rate
• +$580 profit (+18.2% ROI)

[LAUNCH BOT] [View History]
```

### When Bot is ON & Watching
```
LIVE - MONITORING
━━━━━━━━━━━━━━━━━━━━━━━━━━━━
🤖 Waiting for optimal play

Game: DICE @ 1.55x
EV: −0.8% (too low, skipping)

Next bet opportunity: ~4 seconds
```

### When Bot Places Bet
```
🎲 BET PLACED
━━━━━━━━━━━━━━━━━━━━━━━━━━━━
Amount: $47.50
Odds: 1.75x
Win Prob: 68%

Resolving in ~2 seconds...
```

### When Bet Resolves (WIN)
```
✅ WIN! +$35.63
━━━━━━━━━━━━━━━━━━━━━━━━━━━━
Balance: $1,285.63 ↑ +$35.63

Streak: 3 wins 🔥
Next bet: Ready
```

### When Bet Resolves (LOSS)
```
❌ LOSS −$47.50
━━━━━━━━━━━━━━━━━━━━━━━━━━━━
Balance: $1,238.00 ↓ −$47.50

Losses this session: 2 / 5
Next bet: Pausing (variance reset)
```

### When Hitting Limits
```
🛑 SESSION LIMIT REACHED
━━━━━━━━━━━━━━━━━━━━━━━━━━━━
Bot stopped automatically.

Reason: 10 losses in session
Final Balance: $890 (−$110, −11% ROI)

[RESET & RESTART] [MANUAL MODE]
```

---

## AGGRESSIVE FEATURES TO ADD

### 1. WINNING STREAK AMPLIFIER
When bot gets 3+ wins:
- Increase bet size by 20% (still respects Kelly)
- Show "🔥 HOT STREAK — Riding the wave"
- Automatic game-switching if better odds appear
- **Aggressive: Don't stop riding a winner**

### 2. LOSS RECOVERY MODE
When bot hits losses:
- **Option**: "Aggressive Recovery" — stay at higher bet sizes to recoup
- **Option**: "Conservative Reset" — drop to 1% bets and rebuild
- **Show both paths** with potential outcomes
- **Let user choose the risk profile**

### 3. GAME-SWITCHING INTELLIGENCE
Bot should auto-jump games if:
- Odds are significantly better elsewhere (>0.3x difference)
- Current game EV turns negative
- Winning streak on different game
- **No user input needed** — just flows to best game

### 4. BANKROLL ALERTS
```
⚠️ BANKROLL CRITICAL
You have $180 left.
At 1% Kelly, next bet: $1.80

[AGGRESSIVE MODE] [MANUAL CONTROL] [STOP BOT]
```

- **Color coded**: Green (healthy), Yellow (caution), Red (critical)
- Alert at 50%, 25%, 10% of starting balance
- **Clear exit strategy**

### 5. TOURNAMENT MODE
Let users set a **profit target**:
- "Win $500 and stop"
- "Reach 60% ROI and stop"
- Bot automatically stops when target hit
- **Show countdown to goal**

---

## INTERACTION PATTERNS

### Scrolling
No scrolling. Everything fits on **one screen max**.
- Popup is 700x850px
- All critical info above the fold
- Settings collapsed by default
- Debug info hidden until needed

### Clicking
- **One-tap toggle** = bot on/off
- **One-click game jump** = go to game + auto-place next bet
- **One-click recovery mode** = toggle loss recovery strategy
- **Everything else is secondary**

### Keyboard
- **SPACE** = pause/resume bot
- **R** = refresh current game detection
- **M** = switch to manual mode
- **D** = open debug info

---

## SUCCESS METRICS FOR THIS UX

1. **User never touches anything after toggling bot ON** (set and forget)
2. **Balance is the only number user watches** (everything else is background)
3. **Losing streak is immediately visible** (no surprises)
4. **Bot stops automatically at limits** (user never has to babysit)
5. **Settings are configured ONCE, never touched again** (one-click presets)

---

## WHAT NOT TO DO

❌ Don't explain Kelly Criterion (users don't care)  
❌ Don't ask permission to bet (bot decides)  
❌ Don't show confidence as percentage (use meter)  
❌ Don't hide losing streaks (show them clearly)  
❌ Don't make settings complicated (presets only)  
❌ Don't require manual bet input (auto-fill everything)  
❌ Don't slow down with animations (instant feedback)  
❌ Don't add "are you sure?" dialogs (just do it)  

---

## FINAL DIRECTIVE

**Build for users who want to:**
1. Turn bot on
2. Walk away
3. Check balance in 30 min
4. See they made money
5. Feel smart
6. Do it again tomorrow

**Everything else is noise.**

---

**STAKE PORTFOLIO SUPERVISOR**  
Aggressive • Autonomous • Profit-Focused  
No mercy. No hesitation. Just math.