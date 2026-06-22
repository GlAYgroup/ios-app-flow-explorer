import type { Flow } from '../model/types';

/**
 * Mermaid のノード名・エッジラベルで壊れる文字をエスケープ/置換する。
 * 引用符・パイプ・括弧などを安全な文字に置き換え、長すぎる場合は切り詰める。
 */
function escapeMermaidText(text: string, max = 40): string {
  let t = text.replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim();
  t = t
    .replace(/"/g, "'")
    .replace(/`/g, "'")
    .replace(/\|/g, '/')
    .replace(/[[{]/g, '(')
    .replace(/[\]}]/g, ')')
    .replace(/[<>]/g, '');
  if (t.length > max) t = `${t.slice(0, max)}…`;
  return t || ' ';
}

/**
 * flow.json を Mermaid の flowchart TD 形式の文字列に変換する。
 * screen.title をノード名に、transition.actionLabel をエッジラベルにする。
 * title が空の画面は screen.id をノード名に使う。
 */
export function flowToMermaid(flow: Flow): string {
  const lines: string[] = ['flowchart TD'];

  const idMap = new Map<string, string>();
  flow.screens.forEach((screen, i) => idMap.set(screen.id, `N${i + 1}`));

  if (flow.screens.length === 0) {
    lines.push('  empty["画面が収集されていません"]');
    return `${lines.join('\n')}\n`;
  }

  for (const screen of flow.screens) {
    const nodeId = idMap.get(screen.id) ?? screen.id;
    const label = escapeMermaidText(screen.title || screen.id);
    lines.push(`  ${nodeId}["${label}"]`);
  }

  if (flow.transitions.length > 0) {
    lines.push('');
    for (const t of flow.transitions) {
      const from = idMap.get(t.from);
      const to = idMap.get(t.to);
      if (!from || !to) continue;
      const label = escapeMermaidText(t.actionLabel || 'tap', 28);
      lines.push(`  ${from} -->|"${label}"| ${to}`);
    }
  }

  return `${lines.join('\n')}\n`;
}
