📖 **English** | 日本語版はこちら → **[README.ja.md](README.ja.md)**

# iOS App Flow Explorer

A TypeScript tool that drives an iOS app already installed on a **physical iPhone** via
Appium + the XCUITest driver, observes it through real on-device interaction, records the
screen transitions, and finally generates an **editable FigJam screen-flow diagram**.

The goal is to quickly produce a "main screen-flow diagram" for UX research — not exhaustive coverage.

> ⚠️ **Responsible use** — This tool automates and observes iOS apps via UI automation
> (Appium + XCUITest). **Use it only on apps you own, or apps you have explicit permission
> to test.** You are responsible for complying with the target app's Terms of Service,
> Apple's agreements, and applicable law (including privacy law). Before using it, please
> read [DISCLAIMER.md](DISCLAIMER.md) and the [LICENSE](LICENSE) (Apache-2.0, **AS-IS / no warranty**).

---

## What this tool does

- Drives an iOS app on a physical iPhone through Appium
- Saves screenshots to `output/screens/`
- Saves the UI tree (page source / accessibility tree) to `output/sources/`
- Extracts tap candidates from the UI tree (and, optionally, visual gesture candidates via Claude Vision)
- Excludes dangerous actions (purchase / post / delete / log out, etc.) from the candidates
- Saves the screen flow to `output/flow.json`
- Generates `output/flow.mmd` (Mermaid) from `flow.json`
- Generates `output/figjam_prompt.md` for the Figma MCP
- Builds the FigJam diagram via the Figma MCP (you paste the prompt into Claude Code)

## What this tool does NOT do

- It does **not** auto-install the target app from the App Store
- It does **not** auto-log-in to the target app
- It does **not** create a Figma account or complete Figma MCP auth for you
- It does **not** fully automate Apple Developer code-signing
- It does **not** perform dangerous actions (purchase / post / delete / send)
- It does **not** decompile or analyze the target app's source or ipa (on-device observation only)

---

## Requirements

- macOS
- Xcode (full app, not just Command Line Tools)
- Node.js 18+
- Appium 2.x/3.x + `appium-xcuitest-driver`
- A physical iPhone with Developer Mode enabled (iOS 16+)
- A Figma account and the Figma MCP (authenticated inside Claude Code)
- (Optional) An `ANTHROPIC_API_KEY` to enable the Claude Vision candidate layer

> iOS 17.4+ requires a RemoteXPC tunnel (run with `sudo`). See `docs/failure-cases.md` (A-9/A-10).

---

## What you must do manually first

This tool does not automate the setup below. Bring the device to a "logged-in, ready" state first:

1. Install the target app on the iPhone from the App Store
2. Launch it and, if needed, log in and finish onboarding/permissions
3. Connect the iPhone to the Mac via USB and tap "Trust This Computer"
4. Enable Developer Mode (iOS 16+) and confirm the device in Xcode
5. Find the target app's `bundleId` and set it in `.env`
6. Authenticate the Figma MCP in Claude Code

See [README.ja.md](README.ja.md) (Japanese) for the full step-by-step device, Appium, WebDriverAgent
signing, and Figma MCP setup.

---

## Quick start

```bash
# 1. Install dependencies
npm install

# 2. Install the XCUITest driver (first time only)
npx appium driver install xcuitest

# 3. Prepare your .env
cp .env.example .env
#   → set IOS_UDID / IOS_BUNDLE_ID (and optionally ANTHROPIC_API_KEY for Vision)

# 4. Start the Appium server (keep it running in another terminal)
npm run appium

# 5. Dry-run: extract candidates only, no taps
npm run explore -- --dry-run

# 6. Real exploration (depth / actions-per-screen are configurable)
npm run explore -- --depth 2 --max-actions 5

# 7. Generate flow.mmd and figjam_prompt.md from flow.json
npm run export:figjam

# 8. Generate the Markdown report
npm run report
```

### `explore` options

| Option | Description | Default (`.env`) |
|---|---|---|
| `--dry-run` | Stop after candidate extraction (no taps) | - |
| `--depth N` | Max exploration depth | `EXPLORE_MAX_DEPTH` |
| `--max-actions N` | Taps tried per screen | `EXPLORE_MAX_ACTIONS_PER_SCREEN` |
| `--max-screens N` | Max number of screens to explore | `EXPLORE_MAX_TOTAL_SCREENS` |

---

## Optional: Claude Vision candidate layer

Some tap conventions never appear in the accessibility tree (tap the right edge of a story
to advance, long-press menus, double-tap to like, edge-swipe back). If you set
`ANTHROPIC_API_KEY` (or `ANTHROPIC_AUTH_TOKEN`), each screenshot is sent to Claude Vision to
augment the gesture/tap candidates. **Without a key it is automatically disabled** and the
tool falls back to accessibility-tree candidates only (backward compatible). Configure it in
`.env` (`VISION_ENABLED`, `VISION_MODEL`, `VISION_MAX_CANDIDATES_PER_SCREEN`).

---

## Outputs

| File | Contents |
|---|---|
| `output/screens/*.png` | Screenshot of each screen |
| `output/sources/*.xml` | UI tree of each screen |
| `output/flow.json` | Intermediate data of screens/transitions/warnings (human-editable) |
| `output/flow.mmd` | Mermaid flow diagram |
| `output/figjam_prompt.md` | Prompt to paste into the Figma MCP |
| `output/report.md` | Report of screens / transitions / excluded candidates |

`flow.json` is **human-editable intermediate data**. Fix misclassified screens/transitions,
then re-run `export:figjam` / `report`.

> Captured artifacts under `output/` may contain the target app's copyrighted content.
> They are git-ignored — **do not commit them.**

---

## License & disclaimer

- **License:** [Apache License 2.0](LICENSE). Provided "AS-IS", without warranty of any kind.
- **Responsible use:** read [DISCLAIMER.md](DISCLAIMER.md) before using. Use only on apps you
  own or are permitted to test; complying with the target app's ToS, Apple's terms, and
  applicable law is your responsibility.
