# Ringfall

A fast browser arena duel for 1–10 players. Collect orbs, dash into rivals to steal points, and stay inside the ring as it closes in.

---

## How to Play

1. **Collect orbs** — Drive over white orbs for **+1 point** and golden orbs for **+3 points**.
2. **Dash rivals** — Dash into another player to **steal 1 point** (if they have any) and knock them back. Dash has a **2.0 s** cooldown.
3. **Stay inside the ring** — The safe ring shrinks over the **3:00** match across 6 phases, and movement speeds up slightly each phase. Caught outside the ring, you lose **1 point every 1.15 s**.
4. **Win the match** — Reach the target score first, or hold the highest score when the timer hits `0:00`.

### Target Score & Sudden Death

- The target score scales with the number of players (**38** points with 2 players, **16** points with 10 players).
- If two or more players are tied for first when `3:00` expires, the match enters a **20-second Sudden Death** round. If still tied at the end of Sudden Death, the match ends in a draw.
- Final standings break score ties by fewer ring burns.

---

## Game Modes

- **Solo run** — 1v1 against **Vex**, the arena bot.
- **Local duel** — Two players sharing one keyboard in the same browser.
- **Party room** — Host a room with your own custom code (3–12 letters/numbers) or a generated random code and share the code or invite link for up to **10 players** online. Guests enter the code to join, and the host starts the match (players joining mid-match drop straight into the arena).

---

## Controls

| Mode / Player | Move | Dash |
|---|---|---|
| **Solo run & Party room** | `W A S D` or `↑ ← ↓ →` | `Space` or `Enter` |
| **Local duel — Player 1** | `W A S D` | `Space` (or `Shift`) |
| **Local duel — Player 2** | `↑ ← ↓ →` | `Enter` (or `Shift`) |
| **Touch / Mobile** | On-screen joystick | On-screen **Dash** button |

- **Pause / Leave:** Press `Esc` to pause or resume in **Solo run** and **Local duel** (or open the leave-match prompt in **Party room**).
- **Name, Sound & Scores:** Enter your player name (up to 14 characters), toggle audio with the sound button in the top bar, and view your personal best and top 12 **Hall of fame** runs saved in your browser.
