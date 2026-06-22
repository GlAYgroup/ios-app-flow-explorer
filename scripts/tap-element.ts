import { remote } from 'webdriverio';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { loadConfig, assertBundleId, assertUdid } from '../src/config';
import { buildCapabilities } from '../src/appium/capabilities';

const elemName = process.argv[2];
const outName = process.argv[3];
const beforeName = process.argv[4];

if (!elemName) {
  console.error('Usage: tsx scripts/tap-element.ts <element-name> [output-name] [before-name]');
  console.error('  element-name : tap する accessibility name');
  console.error('  output-name  : tap 後のスクショ名 (省略時は撮らない)');
  console.error('  before-name  : tap 前のスクショ名 (省略時は撮らない)');
  process.exit(1);
}

async function main() {
  const config = loadConfig();
  assertBundleId(config);
  assertUdid(config);

  await fs.mkdir(config.screensDir, { recursive: true });

  const driver = await remote({
    hostname: config.appiumHost,
    port: config.appiumPort,
    path: '/',
    logLevel: 'warn',
    capabilities: buildCapabilities(config) as Record<string, unknown>,
  });

  try {
    if (beforeName) {
      const png = await driver.takeScreenshot();
      await fs.writeFile(path.join(config.screensDir, `${beforeName}.png`), Buffer.from(png, 'base64'));
      console.log(`  📸 before: ${beforeName}.png`);
    }

    const selectors = [
      `//XCUIElementTypeStaticText[@name="${elemName}"]`,
      `//XCUIElementTypeButton[@name="${elemName}"]`,
      `//XCUIElementTypeOther[@name="${elemName}"]`,
      `//XCUIElementTypeCell[@name="${elemName}"]`,
      `//XCUIElementTypeStaticText[@label="${elemName}"]`,
      `//XCUIElementTypeButton[@label="${elemName}"]`,
    ];
    let elem = null;
    let selectorUsed = '';
    for (const sel of selectors) {
      try {
        const e = await driver.$(sel);
        if (await e.isExisting()) {
          elem = e;
          selectorUsed = sel;
          break;
        }
      } catch (_err) {
        // try next
      }
    }
    if (!elem) {
      console.error(`❌ element not found: ${elemName}`);
      const png = await driver.takeScreenshot();
      await fs.writeFile(path.join(config.screensDir, '_not-found-current.png'), Buffer.from(png, 'base64'));
      console.error('  (現在画面を _not-found-current.png に保存)');
      process.exit(1);
    }

    console.log(`  ✓ found: ${selectorUsed}`);
    await elem.click();
    console.log(`  👆 tapped: ${elemName}`);
    await driver.pause(1500);

    if (outName) {
      const png = await driver.takeScreenshot();
      await fs.writeFile(path.join(config.screensDir, `${outName}.png`), Buffer.from(png, 'base64'));
      console.log(`  📸 after: ${outName}.png`);
    }
  } finally {
    await driver.deleteSession();
  }
}

main().catch((e: Error) => {
  console.error('FATAL:', e?.message ?? e);
  process.exit(1);
});
