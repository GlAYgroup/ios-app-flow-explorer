/**
 * Figma MCP の generate_diagram tool に渡すためのプロンプト (Markdown) を生成する。
 * このツールは Figma MCP を直接 API として呼ばず、人間が figjam_prompt.md の内容を
 * Claude Code に貼り付けて FigJam を生成する想定。
 */
export function buildFigjamPrompt(appName: string, mermaid: string): string {
  const title = `${appName} 画面遷移図`;
  return `# FigJam 生成プロンプト

> 使い方: 以下のプロンプト本文を Claude Code に貼り付け、Figma MCP の
> \`generate_diagram\` tool で FigJam に画面遷移図を生成してください。
> 事前に \`/mcp\` で figma を Authenticate しておく必要があります。

---

Use the Figma MCP generate_diagram tool.

Create a new editable FigJam flowchart titled:
「${title}」

Generate an editable FigJam flowchart from the following Mermaid syntax.

Requirements:
- Use editable FigJam objects.
- Do not flatten the diagram into a single image.
- Use a clean top-to-bottom or left-to-right layout.
- Each node represents an iOS app screen.
- Each edge label represents the user action that caused the transition.
- Keep Japanese labels readable.
- Group screens into sections if possible:
  - Onboarding
  - Auth
  - Home
  - Search
  - Detail
  - Profile
  - Settings
  - Other
- If the graph is too large, split it into sections by major tab or workflow.
- Make the output easy for a product manager and UX designer to review.
- Add a note:
  「この図はAppiumによる実機操作観察から自動生成された初期版です。危険操作・課金・投稿・削除系の導線は除外されています。人間による確認・修正を前提とします。」

画面遷移図の作成ルール（絶対厳守 / 参照元: https://webdesign-trends.net/entry/7313）:
- ボックス＝1画面、矢印＝遷移方向、ラベル＝画面名/機能/遷移条件、として表現する。
- ボックスは階層構造で配置する（入口/ホーム → 下層 → 詳細）。上→下 または 左→右 の一方向レイアウトにし、流れを揃える。
- 矢印を無理に引かない。フッターや共通メニュー・タブから全画面への遷移をすべて描かない（線が増えすぎて図が破綻し見づらくなる）。共通ナビは代表的な遷移のみ描くか、注記で補う。
- すべての矢印に遷移条件・トリガー（どの操作で遷移したか）のラベルを付ける。ラベルのない裸の矢印を作らない。
- 遷移条件・保持される情報・検討中の項目はコメントとして図に残す。
- 完全網羅よりも「全体像と画面間の相互関係が一目で伝わること」を最優先する。見やすさを損なう要素は省く。
- 階層を無視したランダム配置や、同一画面を複数ボックスで重複表示することをしない。

Mermaid:

\`\`\`mermaid
${mermaid.trim()}
\`\`\`
`;
}
