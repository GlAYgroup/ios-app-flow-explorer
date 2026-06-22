# 免責事項・責任ある利用について / Disclaimer & Responsible Use

> このツールは、iPhone 実機上で動作する iOS アプリを UI 自動化（Appium + XCUITest）で
> 操作・観察し、画面遷移を記録します。**対象アプリの利用規約・Apple の規約・各国の
> 法令に抵触し得る使い方が可能です。** 利用者は以下に同意したうえで利用してください。

## 日本語

### 1. AS-IS（無保証）
本ソフトウェアは「現状有姿（AS-IS）」で提供され、明示・黙示を問わずいかなる保証も
ありません（商品性・特定目的適合性・非侵害を含む）。詳細は [LICENSE](LICENSE)（Apache-2.0）
第7条・第8条を参照してください。作者・コントリビューターは、本ソフトウェアの利用または
利用不能から生じるいかなる損害についても責任を負いません。

### 2. 利用者の責任
- **自分が所有するアプリ、または明示的なテスト許可を得たアプリに対してのみ**使用して
  ください。第三者のアプリを許可なく自動操作・スクレイピングすることは、その**利用規約**に
  違反する可能性があります。
- 取得したスクリーンショットや UI ツリーは、対象アプリ・サービスの著作権・商標・
  営業秘密を含み得ます。**取得物の保存・共有・公開は利用者の責任**で行ってください。
  本リポジトリには対象アプリの取得物（`output/` 等）を**コミットしないでください**。
- 個人情報・他者の情報が画面に写り込む場合があります。**プライバシーと適用法令
  （個人情報保護法・GDPR 等）の遵守は利用者の責任**です。
- Apple の各種規約（Developer Program License Agreement 等）および所在地の法令を
  遵守してください。

### 3. 想定する利用
本ツールは、**自社プロダクトの QA・回帰確認**や、**許可を得た UX リサーチ**、
**自分が権利を持つ／テスト許可のあるアプリの画面遷移の可視化**を想定しています。
他者の権利を侵害する目的、リバースエンジニアリングが禁止された対象への利用、
技術的保護手段の回避などには使用しないでください。

### 4. 観察のみ（解析しない）
本ツールは**実機の UI 操作の観察のみ**を行い、対象アプリのソースコード・バイナリ（ipa）の
逆コンパイル・解析や、技術的保護手段の回避は行いません。

---

## English

### 1. AS-IS (No Warranty)
This software is provided "AS-IS", without warranty of any kind, express or implied,
including but not limited to warranties of merchantability, fitness for a particular
purpose, and non-infringement. See sections 7 and 8 of the [LICENSE](LICENSE)
(Apache-2.0). The authors and contributors are not liable for any damages arising from
the use of, or inability to use, this software.

### 2. Your Responsibility
- Use this tool **only on apps you own, or apps you have explicit permission to test.**
  Automating or scraping a third party's app without permission may violate that app's
  **Terms of Service.**
- Captured screenshots and UI trees may contain the target app's or service's
  copyrighted material, trademarks, or trade secrets. **Storing, sharing, or publishing
  captured artifacts is your responsibility.** Do **not** commit captured artifacts
  (e.g. anything under `output/`) to this repository.
- Screens may contain personal data of yourself or others. **Complying with privacy
  laws (e.g. GDPR, CCPA, Japan's APPI) is your responsibility.**
- Comply with Apple's agreements (e.g. the Developer Program License Agreement) and
  the laws of your jurisdiction.

### 3. Intended Use
This tool is intended for **QA/regression checks of your own products**, **UX research
you are authorized to perform**, and **visualizing the screen flows of apps you own or
are permitted to test.** Do not use it to infringe others' rights, against targets where
reverse engineering is prohibited, or to circumvent technical protection measures.

### 4. Observation Only
This tool performs **observation of on-device UI behavior only.** It does not decompile
or analyze the target app's source code or binary (ipa), and it does not circumvent any
technical protection measures.
