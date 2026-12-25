# Ninety-Nine Card Game

Play classic **Ninety-Nine** (`ninety-nine`), the beloved 2–6 player party survival card game, right in your browser or offline as a single HTML file.

- **Live site (after first publish):** https://peterkuo.github.io/ninety-nine/
- **Public Web App directory:** https://peterkuo.github.io/webApps/

## Features

- **2–6 Dynamic Seats**: Mix 1–6 humans with AI backfill (Lv.1–Lv.6) in Solo vs AI, Pass & Play, or Online P2P.
- **Taiwan Mainstream & Western Classic Variants**:
  - **Taiwan Mainstream (default)**: `♠A` resets total to `0` (other Aces = `+1`), `4` reverses direction, `5` picks any alive player next, `10` is `+10/−10`, `J` passes, `Q` is `+20/−20`, and `K` jumps straight to `99`.
  - **Taiwan Crazy 7-Swap**: Optional switch making `7` swap hands with any alive opponent.
  - **Western Classic**: `A` = `+1/+11`, `4` reverses, `9` passes, `10` = `−10`, `J/Q` = `+10`, `K` = `99`.
  - Full options for `4/5` starting cards, `1`-life knockout vs `3`-life token survival, below-zero `clamp` vs `block`, and 2-player reverse-as-skip.
- **Giant Live `0 → 99` Dial & Key-Card Tracker**: Color-coded circular progress dial with CW/CCW direction indicator, plus a 4×13 tracker highlighting unseen `♠A, 4, 5, 10, J, Q, K`.
- **Smart CRN AI (Lv.1–Lv.6) & Live `◎ Eval`**: Strictly isolated from hidden hands and draw order; uses card counting, hypergeometric bust probabilities, and zero-allocation Common Random Numbers (CRN) rollouts.
- **Undo / Forward Iron Law**: Always granted freely vs AI; human-to-human games use request/accept/decline.
- **Record Export / Paste Restore & 10 Endgame Puzzles**: Shareable `NINETYNINE-RECORD v1` text/file codec, 10 classic kill/rescue/swap puzzles, and standalone QR `<svg>` share dialog.
- **Zero-Trust Online P2P**: 4-character room codes, QR invite links, up to 8 read-only spectators, and **257-bit SRA Mental Poker** encryption (Mode A initial deal + Mode B progressive draw-pile decryption + discard reshuffle + post-round proof verification).
- **18 Languages & Offline Single HTML**: Default English UI with 18 localized languages (including Arabic RTL) and a self-contained `offline.html` (`Ctrl+S` / `⌘S`).
- **Casual & Free**: Virtual points only — no real money, deposits, or gambling.

## Add to Home Screen

- **iPhone / iPad (Safari)**: Open the site, tap **Share** → **Add to Home Screen** → **Add**.
- **Android (Chrome)**: Open the **⋮** menu and select **Install app** or **Add to Home screen**.

## Offline Scope & Privacy

- `offline.html` excludes online-only scripts (`site.js`, `download.js`, `versions.js`, `p2p-net.js`) and runs completely offline with zero CDN dependencies.
- Online page views on `https://peterkuo.github.io/ninety-nine/` use a single privacy-preserving GoatCounter pixel (no URL query params, room codes, or game data).
- Feedback links open `https://peterkuo.github.io/webApps/feedback/` only when clicked by the user.

## Development & Verification

```sh
node tools/gen-icons.mjs
node tools/offline.mjs
node --test tools/verify.mjs
node tools/test-differential.mjs
node tools/test-properties.mjs
node tools/calibrate-levels.mjs --deals 150
node tools/test-mutation.mjs
node tools/test-crypto-p2p.mjs
node tools/test-e2e-edge.mjs
```

## Author & License

I write under the pen name **TaiOne**, which sounds like Taiwan. Released under the [MIT License](./LICENSE).
