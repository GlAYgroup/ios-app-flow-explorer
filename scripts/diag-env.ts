/**
 * .env の Claude 認証まわりを診断する (鍵そのものは画面に出さない)。
 *   npx tsx scripts/diag-env.ts
 *
 * 変数名のタイプミス・空の値・貼り間違い (APIキーとトークンの取り違え) を見つける。
 */
import * as dotenv from 'dotenv';

// override: true で .env ファイルの値を優先する (実行環境の空の環境変数に負けないように)。
dotenv.config({ override: true });

console.log('==== .env 診断 (鍵そのものは表示しません) ====\n');

function classify(value: string): string {
  const v = value.trim();
  if (v === '') return '空っぽ (値が入っていない)';
  if (v.startsWith('sk-ant-api')) return 'APIキー形式 (sk-ant-api...) ✅';
  if (v.startsWith('sk-ant-oat')) return 'サブスクトークン形式 (sk-ant-oat...)';
  if (v.startsWith('sk-ant-')) return 'sk-ant- 形式だが種類不明';
  return 'sk-ant- で始まっていない (貼り間違いの可能性)';
}

// 1) ANTHROPIC / API / TOKEN を名前に含む変数
const named = Object.keys(process.env)
  .filter((k) => /(ANTHROPIC|API.?KEY|AUTH.?TOKEN)/i.test(k))
  .sort();

console.log('[1] 認証に関係しそうな名前の変数:');
if (named.length === 0) {
  console.log('  見つかりません。');
} else {
  for (const name of named) {
    const v = (process.env[name] ?? '').trim();
    console.log(`  ・${name}`);
    console.log(`     長さ: ${v.length}文字 / 種類: ${classify(v)}`);
  }
}

// 2) 値が sk-ant- で始まる変数 (名前を間違えていても拾える)
const byValue = Object.keys(process.env)
  .filter((k) => (process.env[k] ?? '').trim().startsWith('sk-ant-'))
  .sort();

console.log('\n[2] 値が sk-ant- で始まる変数 (= 鍵が入っている変数):');
if (byValue.length === 0) {
  console.log('  見つかりません。鍵が .env に保存されていない可能性があります。');
} else {
  for (const name of byValue) {
    console.log(`  ・${name}  (${classify((process.env[name] ?? '').trim())})`);
  }
}

console.log('\n---');
console.log('プログラムが探している正しい変数名は: ANTHROPIC_API_KEY');
console.log('(この名前で APIキー形式 ✅ の値が入っていれば成功)');
