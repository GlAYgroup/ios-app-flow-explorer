import { remote } from 'webdriverio';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { loadConfig, assertBundleId, assertUdid } from '../src/config';
import { buildCapabilities } from '../src/appium/capabilities';

const name = process.argv[2];
if (!name) {
  console.error('Usage: tsx scripts/capture-screen.ts <name>');
  process.exit(1);
}

async function main() {
  const config = loadConfig();
  assertBundleId(config);
  assertUdid(config);

  const driver = await remote({
    hostname: config.appiumHost,
    port: config.appiumPort,
    path: '/',
    logLevel: 'warn',
    capabilities: buildCapabilities(config) as Record<string, unknown>,
  });

  try {
    const png = await driver.takeScreenshot();
    await fs.mkdir(config.screensDir, { recursive: true });
    const filepath = path.join(config.screensDir, `${name}.png`);
    await fs.writeFile(filepath, Buffer.from(png, 'base64'));
    console.log(`✓ Saved: ${filepath} (size=${Math.round(Buffer.from(png, 'base64').length / 1024)}KB)`);
  } finally {
    await driver.deleteSession();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
