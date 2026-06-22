/**
 * Vision LLM の動作確認スクリプト (iPhone / Appium 不要)。
 *
 *   npx tsx scripts/test-vision.ts [スクショパス]
 *
 * [1] .env の認証情報 (API キー or サブスクトークン) で Claude を呼べるか
 * [2] 実スクリーンショットから Vision 候補が抽出できるか
 * を順にテストする。トークンそのものは表示しない (あり/なし のみ)。
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import Anthropic from '@anthropic-ai/sdk';
import sharp from 'sharp';
import { loadConfig, resolveAnthropicAuth } from '../src/config';
import { extractVisionCandidates } from '../src/explorer/visionCandidates';

async function main(): Promise<void> {
  const config = loadConfig();

  console.log('==== Vision 設定の確認 ====');
  console.log('VISION_ENABLED      :', config.visionEnabled);
  console.log('VISION_MODEL        :', config.visionModel);

  const auth = resolveAnthropicAuth(config);
  if (!auth) {
    console.error('\n❌ NG: 認証情報が見つかりません。');
    console.error('   .env の ANTHROPIC_API_KEY か ANTHROPIC_AUTH_TOKEN に鍵を入れてください。');
    process.exit(1);
  }
  console.log(
    '認証方式            :',
    auth.kind === 'apiKey'
      ? 'API キー (x-api-key ヘッダで送信)'
      : 'OAuth トークン (Bearer ヘッダで送信)'
  );

  // ---- [1] 認証テスト (テキストのみの最小呼び出し) ----
  console.log('\n==== [1] 認証テスト ====');
  const client =
    auth.kind === 'apiKey'
      ? new Anthropic({ apiKey: auth.value })
      : new Anthropic({ authToken: auth.value });
  try {
    const res = await client.messages.create({
      model: config.visionModel,
      max_tokens: 32,
      messages: [{ role: 'user', content: '「接続OK」とだけ返してください。' }],
    });
    const block = res.content.find((b) => b.type === 'text');
    const text = block && block.type === 'text' ? block.text.trim() : '(空の応答)';
    console.log('  成功 ✅  Claude の応答:', text);
  } catch (err) {
    const e = err as { status?: number; message?: string };
    console.error('  失敗 ❌');
    console.error('  HTTP ステータス:', e.status ?? '(不明)');
    console.error('  メッセージ     :', e.message ?? String(err));
    console.error('\n  → このトークンでは Claude API を直接呼べませんでした。');
    console.error('    結果をこのまま Claude Code に伝えてください (対処を判断します)。');
    process.exit(2);
  }

  // ---- [2] 実スクショで Vision 候補抽出 ----
  console.log('\n==== [2] 実スクリーンショットで Vision 候補抽出 ====');
  const argPath = process.argv[2];
  let shotPath: string;
  if (argPath) {
    shotPath = path.resolve(argPath);
  } else {
    const pngs = fs
      .readdirSync(config.screensDir)
      .filter((f) => f.toLowerCase().endsWith('.png'))
      .sort();
    if (pngs.length === 0) {
      console.log('  output/screens に PNG が無いためスキップ。認証テスト [1] は成功です。');
      return;
    }
    shotPath = path.join(config.screensDir, pngs[pngs.length - 1]);
  }
  console.log('  使用スクショ:', path.relative(process.cwd(), shotPath));

  const pngBuffer = fs.readFileSync(shotPath);
  const meta = await sharp(pngBuffer).metadata();
  // スクショは実機ピクセル。論理ポイントは概ね 3 倍スケールなので 3 で割って近似する。
  const win = {
    width: Math.round((meta.width ?? 1170) / 3),
    height: Math.round((meta.height ?? 2532) / 3),
  };
  console.log(`  画像サイズ: ${meta.width}x${meta.height}px → 論理 ${win.width}x${win.height}pt`);

  const candidates = await extractVisionCandidates(config, {
    pngBase64: pngBuffer.toString('base64'),
    windowSize: win,
    title: '(テスト実行)',
    labels: [],
    existingLabels: [],
    visitedTitles: [],
  });

  console.log(`\n  Vision 候補: ${candidates.length} 件`);
  candidates.forEach((c, i) => {
    const cx = Math.round(c.bounds.x + c.bounds.width / 2);
    const cy = Math.round(c.bounds.y + c.bounds.height / 2);
    console.log(`  [${String(i + 1).padStart(2)}] ${c.gesture ?? 'tap'}  「${c.label}」  (確信度 ${c.confidence})`);
    console.log(`       位置=(${cx},${cy})  ${c.reason}`);
  });

  if (candidates.length === 0) {
    console.log('\n⚠️  認証は成功しましたが、この画面では候補が 0 件でした。');
    console.log('    別のスクショで試す: npx tsx scripts/test-vision.ts output/screens/<別ファイル>.png');
  } else {
    console.log('\n完了 ✅  サブスク/キーで Vision が動作しています。');
  }
}

main().catch((err) => {
  console.error('想定外のエラー:', err);
  process.exit(1);
});
