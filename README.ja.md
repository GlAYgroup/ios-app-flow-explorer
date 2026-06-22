📖 [English](README.md) | **日本語**

# iOS App Flow Explorer

iPhone実機上にインストール済みの**他社iOSアプリ**を Appium + XCUITest Driver で操作・観察し、
実機操作ベースで画面遷移を収集して、最終的に **FigJam の編集可能な画面遷移図** を生成するための
TypeScript製ツールです。

競合UX調査用の「主要画面遷移図」を素早く作ることを目的としています。完全網羅は目指しません。

> ⚠️ **責任ある利用について** — 本ツールは iOS アプリを UI 自動化（Appium + XCUITest）で操作・観察します。
> **自分が所有する、またはテスト許可を得たアプリにのみ**使用してください。対象アプリの利用規約・Apple の各種規約・
> 適用法令（プライバシー含む）の遵守は利用者の責任です。利用前に必ず [DISCLAIMER.md](DISCLAIMER.md) と
> [LICENSE](LICENSE)（Apache-2.0・**無保証 / AS-IS**）をお読みください。🌐 English: [README.md](README.md)

---

## このツールがやること

- iPhone実機上の他社iOSアプリを Appium 経由で操作する
- 画面スクリーンショットを `output/screens/` に保存する
- UIツリー (page source / accessibility tree) を `output/sources/` に保存する
- UIツリーから tap 候補を抽出する
- 危険操作 (課金・投稿・削除など) を tap 候補から除外する
- 画面遷移を `output/flow.json` に保存する
- `flow.json` から `output/flow.mmd` (Mermaid) を生成する
- Figma MCP に渡すための `output/figjam_prompt.md` を生成する
- 最終的に Figma MCP を使って FigJam に画面遷移図を作る (プロンプトを人間が貼る)

## このツールがやらないこと

- 対象アプリを App Store から**自動インストールしない**
- 対象アプリに**自動ログインしない**
- Figma アカウントを作らない
- Figma MCP の認証を自動で完了しない
- Apple Developer の署名問題を完全自動では解決しない
- 課金・投稿・削除・送信などの**危険操作は実行しない**
- 対象アプリのソースコードや ipa の解析はしない (実機操作観察のみ)

---

## 必要なもの

- macOS
- Xcode (Command Line Tools 含む)
- Node.js 18 以上
- Appium 2.x
- appium-xcuitest-driver
- iPhone実機
- iPhone側の Developer Mode (iOS 16 以降)
- Figma アカウント
- Figma MCP (Claude Code 上で認証済み)

---

## 人間が事前にやること (このツールはここを自動化しません)

1. iPhone実機に対象アプリを App Store からインストールする
2. 対象アプリを起動する
3. 必要ならログインする
4. 初回オンボーディング・通知許可・位置情報許可などを必要な状態まで進める
5. iPhone を USB で Mac に接続する
6. iPhone側で「このコンピュータを信頼」を許可する
7. 必要なら iPhone の Developer Mode を有効化する
8. Xcode で接続端末が認識されていることを確認する
9. 対象アプリの bundleId を調べて `.env` に設定する
10. Claude Code で Figma MCP を認証する

> 探索は「ログイン・初期設定が済んだ状態」から開始する前提です。

---

## 実機接続の流れ

1. **iPhone を USB で Mac に接続する**
   Lightning / USB-C ケーブルで直結します (ハブ経由は不安定なことがあります)。

2. **iPhone側で「このコンピュータを信頼」を押す**
   接続時にダイアログが出ます。パスコード入力が必要です。

3. **必要に応じて Developer Mode を有効化する** (iOS 16 以降)
   iPhone の `設定 > プライバシーとセキュリティ > デベロッパモード` をオンにし、再起動します。
   項目が出ない場合は、一度 Xcode から実機を認識させると表示されます。

4. **Xcode を開いて接続端末を確認する**
   `Xcode > Window > Devices and Simulators` で iPhone が表示され、
   "Connected" かつエラーが無い状態にします。ここで **UDID (Identifier)** も確認できます。

5. **対象アプリを iPhone にインストールする**
   App Store から手動でインストールします (このツールはインストールしません)。

6. **対象アプリを手動で起動する**

7. **必要ならログインや初期設定を済ませる**
   探索を始めたい画面 (例: ホーム画面) まで人間が進めておきます。

8. **bundleId を調べて `.env` に設定する**
   下記「Appiumセットアップ」の手順で調べ、`IOS_BUNDLE_ID` に設定します。

9. **Appium Server を起動する**
   ```bash
   npm run appium
   ```

10. **dry-run で接続確認する**
    ```bash
    npm run explore -- --dry-run
    ```

---

## Appiumセットアップ

### 1. Appium のインストール

このプロジェクトの依存に Appium を含めているため、まず依存をインストールします。

```bash
npm install
```

グローバルに入れたい場合:

```bash
npm install -g appium
```

### 2. XCUITest Driver のインストール

Appium 2.x ではドライバを個別にインストールします。

```bash
npx appium driver install xcuitest
# グローバル Appium の場合: appium driver install xcuitest
```

インストール確認:

```bash
npx appium driver list --installed
```

### 3. 実機セットアップ確認 (appium-doctor 相当)

```bash
npm run setup
```

環境チェック手順とコマンドが表示されます。

### 4. UDID の確認方法

いずれかの方法で確認できます。

- `Xcode > Window > Devices and Simulators` の Identifier
- ターミナル:
  ```bash
  xcrun xctrace list devices
  ```

確認した値を `.env` の `IOS_UDID` に設定します。

### 5. bundleId の確認方法

対象アプリの bundleId は次のいずれかで調べられます。

- 対象アプリを起動した状態で Appium Inspector を使い、currentApp を確認する
- `ideviceinstaller -l` (libimobiledevice。`brew install ideviceinstaller`)
  ```bash
  ideviceinstaller -l
  ```
- 既知の bundleId をそのまま使う (例: `com.apple.Maps`)

確認した値を `.env` の `IOS_BUNDLE_ID` に設定します。

### 6. WebDriverAgent の署名について

実機で初めて XCUITest を使うときは **WebDriverAgent (WDA)** の署名が必要です。

- `.env` の `IOS_XCODE_ORG_ID` に Apple Developer Team ID を設定すると、
  capabilities 経由で署名を試みます。
- うまくいかない場合は、Xcode で WDA プロジェクトを開いて手動で署名するのが確実です。
  WDA の場所 (例):
  ```
  ~/.appium/node_modules/appium-xcuitest-driver/node_modules/appium-webdriveragent/WebDriverAgent.xcodeproj
  ```
  Xcode で開き、`WebDriverAgentRunner` ターゲットの Signing & Capabilities で
  自分の Team を選択してビルドします。
- 署名は環境依存が大きく、**このツールでは完全自動化しません**。

### 7. 探索前の最終確認

- 対象アプリは実機で**手動起動・ログイン済み**にしておく
- Appium Server が起動している (`npm run appium`)
- `.env` に最低限 `IOS_UDID` と `IOS_BUNDLE_ID` が設定されている

---

## Figma MCP セットアップ

FigJam 出力には **Figma MCP** を使います (Miro は使いません / Figma Design ではなく FigJam)。

Claude Code で Figma MCP を設定します。

**推奨:**
```
claude plugin install figma@claude-plugins-official
```

**代替:**
```
claude mcp add --transport http figma https://mcp.figma.com/mcp
```

設定後:

1. Claude Code 内で `/mcp` を開く
2. `figma` を選び **Authenticate** する
3. FigJam ファイルを新規作成するか、編集権限のあるファイルを用意する

> このツールは Figma MCP を直接 API として呼びません。
> `output/figjam_prompt.md` を生成するので、その内容を Claude Code に貼り付け、
> Figma MCP の `generate_diagram` ツールで FigJam に図を作ります。

---

## Vision LLM による候補補強（任意）

アクセシビリティツリー (accessibility tree) には現れない**視覚的なタップ慣習**
（ストーリーの右端タップで次へ・長押しメニュー・ダブルタップで like・エッジスワイプで戻る等）は、
構造抽出だけでは拾えません。`ANTHROPIC_API_KEY`（または `ANTHROPIC_AUTH_TOKEN`）を設定すると、
各画面のスクリーンショットを Claude Vision に渡して**ジェスチャ／タップ候補を補強**します。

- **未設定なら自動的に無効化**され、従来どおり a11y 候補だけで探索します（後方互換・破壊的変更なし）。
- 設定は `.env` で行います（`.env.example` 参照）:
  - `VISION_ENABLED` — `true`/`false`（既定 `true`、ただしキーが無ければ無効）
  - `VISION_MODEL` — 既定 `claude-sonnet-4-6`（安価にするなら `claude-haiku-4-5`）
  - `VISION_MAX_CANDIDATES_PER_SCREEN` — 1画面あたりの Vision 候補上限（既定 6）
  - 認証は次のどちらか一方:
    - `ANTHROPIC_API_KEY`（従量課金。500画面で概ね $8〜12 程度）
    - `ANTHROPIC_AUTH_TOKEN`（Claude Pro/Max サブスク。`claude setup-token` で発行）
- Vision 候補も a11y 候補と同様に `safetyGuard` で危険操作を除外してから試行します。
- 認証が正しく読めているかは `npx tsx scripts/diag-env.ts` で確認できます（鍵そのものは表示しません）。

---

## 実行例

```bash
# 1. 依存インストール
npm install

# 2. XCUITest Driver インストール (初回のみ)
npx appium driver install xcuitest

# 3. .env を用意
cp .env.example .env
#   → IOS_UDID / IOS_BUNDLE_ID などを設定

# 4. Appium Server 起動 (別ターミナルで起動したまま)
npm run appium

# 5. まず dry-run で接続と候補抽出だけ確認 (tap はしない)
npm run explore -- --dry-run

# 6. 本探索 (深さ・1画面あたりの操作数を指定可能)
npm run explore -- --depth 2 --max-actions 5

# 7. flow.json から flow.mmd と figjam_prompt.md を生成
npm run export:figjam

# 8. Markdown レポートを生成
npm run report
```

### explore のオプション

| オプション | 説明 | 既定値 (.env) |
|---|---|---|
| `--dry-run` | tap せず、候補抽出までで停止 | - |
| `--depth N` | 探索の最大深さ | `EXPLORE_MAX_DEPTH` |
| `--max-actions N` | 1画面で試す tap 数 | `EXPLORE_MAX_ACTIONS_PER_SCREEN` |
| `--max-screens N` | 探索する画面数の上限 | `EXPLORE_MAX_TOTAL_SCREENS` |

---

## プロジェクト構成

```
src/
  config.ts            .env 読み込み + zod 検証
  index.ts             CLI ディスパッチャ (setup / explore / export:figjam / report)
  appium/
    capabilities.ts    XCUITest capabilities 構築
    driver.ts          Appium 接続 / 切断
    actions.ts         tap / screenshot / アプリ起動・終了
    source.ts          page source 取得・XML パース
  explorer/
    explore.ts         BFS 探索本体
    candidateExtractor.ts  UIツリーから tap 候補抽出 + 優先順位付け
    screenIdentity.ts  画面同一判定 (構造 / pHash / ラベル)
    safetyGuard.ts     危険操作除外
    navigation.ts      戻る操作 / 画面復帰
  model/
    types.ts           型定義 + zod スキーマ
    flowStore.ts       flow.json の構築・保存
  export/
    mermaid.ts         flow.json -> flow.mmd
    figjamPrompt.ts    flow.mmd -> figjam_prompt.md
    report.ts          flow.json -> report.md
  utils/
    fs.ts  hash.ts  logger.ts
output/
  screens/   スクリーンショット
  sources/   UIツリー (XML)
  flow.json  flow.mmd  figjam_prompt.md  report.md
```

---

## 出力物

| ファイル | 内容 |
|---|---|
| `output/screens/*.png` | 各画面のスクリーンショット |
| `output/sources/*.xml` | 各画面の UIツリー |
| `output/flow.json` | 画面・遷移・警告の中間データ (人間が後から修正可能) |
| `output/flow.mmd` | Mermaid 形式の遷移図 |
| `output/figjam_prompt.md` | Figma MCP に貼るプロンプト |
| `output/report.md` | 画面一覧・遷移一覧・除外候補のレポート |

`flow.json` は**人間が後から手で修正できる中間データ**です。
誤判定された画面や遷移を直してから `export:figjam` / `report` を再実行できます。

---

## トラブルシューティング

- **Appium に接続できない**
  `npm run appium` でサーバが起動しているか、`.env` の `APPIUM_HOST` / `APPIUM_PORT` を確認。
- **セッションが張れない / WDA が起動しない**
  WDA の署名 (上記参照) と `IOS_XCODE_ORG_ID` を確認。Xcode で実機が認識されているか確認。
- **アプリが起動しない**
  `IOS_BUNDLE_ID` が正しいか確認。対象アプリが実機にインストール済みか確認。
- **画面が変わらない / 候補が取れない**
  まず `--dry-run` で UIツリーと候補一覧を確認。WebView 中心のアプリは候補が少なく出ます。

---

## 既知の制約

- WebView 中心のアプリは accessibility tree が浅く、候補抽出の精度が落ちます。
- 探索は coordinate (座標) tap ベースのため、画面が動的に変わるアプリでは再現性が落ちます。
- 完全網羅は目的ではありません。主要導線の初期版を作るツールです。
- 危険操作除外は文字列ベースのため、過剰除外・除外漏れの可能性があります。
  生成された `flow.json` / `report.md` は必ず人間が確認してください。

---

## 補助スクリプト (scripts/)

`npm run` の主要コマンド以外に、デバッグ・単発キャプチャ用の補助スクリプトがあります
（`npx tsx scripts/<name>.ts` で実行）。

| スクリプト | 用途 |
|---|---|
| `scripts/capture-screen.ts <name>` | 現在表示中の画面を 1 枚キャプチャして `output/screens/` に保存する |
| `scripts/tap-element.ts <element-name> [output-name] [before-name]` | 指定要素をタップして前後を撮影する（特定導線の手動キャプチャ用。スクショ名は省略可） |
| `scripts/test-vision.ts` | Vision LLM 候補抽出の単体スモークテスト（`ANTHROPIC_API_KEY` か `ANTHROPIC_AUTH_TOKEN` が必要） |
| `scripts/diag-env.ts` | `.env` の Claude 認証設定を診断する（鍵そのものは表示しない） |

> いずれも実機・Appium セッションが必要なもの（`capture-screen` / `tap-element`）と、
> ネットワークだけで動くもの（`diag-env`）があります。実機系は本探索と同じ前提
> （実機接続・トンネル・WDA 署名）が整っている必要があります。

---

## ライセンスと免責

- **ライセンス**: [Apache License 2.0](LICENSE)。本ソフトウェアは「現状有姿（AS-IS）」で
  提供され、いかなる保証もありません。
- **責任ある利用**: 利用前に必ず [DISCLAIMER.md](DISCLAIMER.md) を読んでください。
  本ツールは**自分が所有する／テスト許可を得たアプリにのみ**使用してください。
  対象アプリの利用規約・Apple の規約・適用法令の遵守は利用者の責任です。
- 取得したスクリーンショットや UI ツリー（`output/` 配下）は対象アプリの著作権物を
  含み得ます。**本リポジトリにコミットしないでください**（`.gitignore` で除外済み）。
