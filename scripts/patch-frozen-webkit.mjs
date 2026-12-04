/**
 * Playwright 1.63 expects WebKit revision 2359, but on macOS 14 it can only
 * install the frozen 2251 build. Two gaps in that build are patched here:
 *
 * - It has no `PushAPIEnabled` setting, so every `newPage()` dies with
 *
 *     Protocol error (Page.overrideSetting): Unknown setting: PushAPIEnabled
 *
 *   killing the whole mobile-safari project locally. The call is a
 *   best-effort default, not something any test depends on, so it is made
 *   non-fatal.
 * - Now and then it never answers `Playwright.deleteContext`, so the test
 *   fixture's `browserContext.close` hangs until the test timeout and a
 *   passed test is reported failed. The context is dropped after 10s
 *   instead; the next test gets a fresh context either way.
 *
 * Newer WebKit builds (CI runs Linux) answer both calls exactly as before.
 *
 * Runs on postinstall so a fresh `npm ci` is not left broken.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
// `exports` in playwright-core's package.json hides lib/, so resolve the
// package root through its entry point and walk to the bundle by hand.
const bundle = path.join(
  path.dirname(require.resolve('playwright-core')),
  'lib',
  'coreBundle.js',
);

if (!existsSync(bundle)) {
  console.log(
    'frozen-webkit patch: playwright-core bundle not found (skipped)',
  );
  process.exit(0);
}

const DELETE_CONTEXT =
  'this._browser._browserSession.send("Playwright.deleteContext", { browserContextId: this._browserContextId })';

const PATCHES = [
  {
    name: 'PushAPIEnabled',
    needle:
      'promises2.push(session2.send("Page.overrideSetting", { setting: "PushAPIEnabled", value: !contextOptions.isMobile }));',
    patched:
      'promises2.push(session2.send("Page.overrideSetting", { setting: "PushAPIEnabled", value: !contextOptions.isMobile }).catch(() => {}));',
  },
  {
    name: 'deleteContext',
    needle: `await ${DELETE_CONTEXT};`,
    patched: `await Promise.race([${DELETE_CONTEXT}, new Promise((fulfill) => setTimeout(fulfill, 10000))]);`,
  },
];

let source = readFileSync(bundle, 'utf8');

for (const { name, needle, patched } of PATCHES) {
  if (source.includes(patched)) {
    console.log(`frozen-webkit patch (${name}): already applied`);
  } else if (source.includes(needle)) {
    source = source.replace(needle, patched);
    console.log(`frozen-webkit patch (${name}): applied`);
  } else {
    // Playwright changed the call; the patch is stale but nothing is broken.
    console.log(`frozen-webkit patch (${name}): nothing to patch (skipped)`);
  }
}

writeFileSync(bundle, source);
