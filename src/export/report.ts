import type { Flow, Warning } from '../model/types';

/** Markdown テーブルのセル内で壊れる文字をエスケープする。 */
function cell(text: string | number): string {
  return String(text).replace(/\|/g, '\\|').replace(/[\r\n]+/g, ' ').trim();
}

function shorten(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

/**
 * flow.json から人間向けの Markdown レポートを生成する。
 * 画面一覧・遷移一覧・除外候補・探索失敗・確認ポイントを含む。
 */
export function buildReport(flow: Flow): string {
  const titleOf = new Map<string, string>();
  for (const s of flow.screens) {
    titleOf.set(s.id, s.title);
  }

  const dangerSkips = flow.warnings.filter((w) => w.type === 'danger-skip');
  const failures = flow.warnings.filter((w) => w.type !== 'danger-skip');
  const untitled = flow.screens.filter((s) => !s.title.trim());

  const lines: string[] = [];

  lines.push(`# ${flow.app.name} 画面遷移 探索レポート`);
  lines.push('');
  lines.push('| 項目 | 値 |');
  lines.push('| --- | --- |');
  lines.push(`| アプリ名 | ${cell(flow.app.name)} |`);
  lines.push(`| bundleId | ${cell(flow.app.bundleId)} |`);
  lines.push(`| 端末名 | ${cell(flow.app.deviceName)} |`);
  lines.push(`| 取得日時 | ${cell(flow.app.capturedAt)} |`);
  lines.push(`| 画面数 | ${flow.screens.length} |`);
  lines.push(`| 遷移数 | ${flow.transitions.length} |`);
  lines.push(`| warnings数 | ${flow.warnings.length} (探索失敗系 ${failures.length} / 危険除外 ${dangerSkips.length}) |`);
  lines.push('');

  // --- 画面一覧 ---
  lines.push('## 画面一覧');
  lines.push('');
  if (flow.screens.length === 0) {
    lines.push('(画面が収集されていません)');
  } else {
    lines.push('| ID | タイトル | 深さ | templateId | 主要ラベル | スクリーンショット |');
    lines.push('| --- | --- | --- | --- | --- | --- |');
    for (const s of flow.screens) {
      const labels = shorten(s.labels.slice(0, 5).join(' / '), 60);
      lines.push(
        `| ${cell(s.id)} | ${cell(s.title || '(タイトル不明)')} | ${s.depth} | ` +
          `${cell(s.templateId)} | ${cell(labels)} | ${cell(s.screenshotPath)} |`
      );
    }
  }
  lines.push('');

  // --- 遷移一覧 ---
  lines.push('## 遷移一覧');
  lines.push('');
  if (flow.transitions.length === 0) {
    lines.push('(遷移が収集されていません)');
  } else {
    lines.push('| ID | 起点 | 操作 | 終点 | 種別 | 信頼度 |');
    lines.push('| --- | --- | --- | --- | --- | --- |');
    for (const t of flow.transitions) {
      const from = screenRef(t.from, titleOf);
      const to = screenRef(t.to, titleOf);
      lines.push(
        `| ${cell(t.id)} | ${cell(from)} | ${cell(t.actionLabel)} | ${cell(to)} | ` +
          `${cell(t.actionType)} | ${t.confidence} |`
      );
    }
  }
  lines.push('');

  // --- 危険操作として除外された候補 ---
  lines.push('## 危険操作として除外された候補');
  lines.push('');
  if (dangerSkips.length === 0) {
    lines.push('(除外なし)');
  } else {
    lines.push('safetyGuard により tap しなかった候補です。調査に必要なものは人間が手動で確認してください。');
    lines.push('');
    lines.push('| 画面 | 内容 |');
    lines.push('| --- | --- |');
    for (const w of dangerSkips) {
      lines.push(`| ${cell(screenLabel(w, titleOf))} | ${cell(w.message)} |`);
    }
  }
  lines.push('');

  // --- 探索失敗した箇所 ---
  lines.push('## 探索失敗した箇所');
  lines.push('');
  if (failures.length === 0) {
    lines.push('(探索失敗の記録なし)');
  } else {
    lines.push('| 画面 | 種別 | 内容 |');
    lines.push('| --- | --- | --- |');
    for (const w of failures) {
      lines.push(
        `| ${cell(screenLabel(w, titleOf))} | ${cell(w.type)} | ${cell(w.message)} |`
      );
    }
  }
  lines.push('');

  // --- 人間が確認すべき点 ---
  lines.push('## 人間が確認すべき点');
  lines.push('');
  lines.push(
    '- 画面同一判定の誤りがないか確認する (別画面が同一にまとめられていないか / 同じ画面が重複していないか)。'
  );
  if (untitled.length > 0) {
    lines.push(
      `- タイトルが取得できなかった画面が ${untitled.length} 件あります。flow.json で手動で命名してください。`
    );
  } else {
    lines.push('- タイトルが分かりにくい画面は flow.json で手動で命名する。');
  }
  lines.push('- 遷移の actionLabel が分かりにくいものは flow.json で手動修正する。');
  if (dangerSkips.length > 0) {
    lines.push(
      `- 危険操作として除外した ${dangerSkips.length} 件の導線のうち、競合調査に必要なものは人間が手動で辿る。`
    );
  }
  if (failures.length > 0) {
    lines.push(
      `- 探索失敗が ${failures.length} 件あります。該当画面より先のカバレッジが欠けている可能性があります。`
    );
  }
  lines.push('- この探索は主要導線の初期版です。完全網羅ではない前提でレビューしてください。');
  lines.push('');

  return lines.join('\n');
}

/** 「screen_001 (タイトル)」形式の参照文字列。タイトルが無ければ ID のみ。 */
function screenRef(id: string, titleOf: Map<string, string>): string {
  const title = (titleOf.get(id) ?? '').trim();
  return title && title !== id ? `${id} (${title})` : id;
}

function screenLabel(w: Warning, titleOf: Map<string, string>): string {
  if (!w.screenId) return '-';
  return screenRef(w.screenId, titleOf);
}
