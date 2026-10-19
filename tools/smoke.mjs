// Smoke test for dsh-complex-project-preset.
//
// Checks the two things a preset bundle has to get right, without loading the
// harness:
//   1. package.json declares the dsh.bundle patch the plugin manager mounts;
//   2. cordis.patch.yml parses as a loader patch list and the preset row it
//      inserts has every field @deepseek-ai/dsh-agent-preset requires
//      (id / name / description / order / plugins, each child with id + name).
//
// YAML is read with the loader the harness itself uses when it is resolvable,
// so `!!js` expressions parse exactly as they will at boot. When that loader
// is not installed (plain `npm test` on a scratch checkout), the file's
// structural markers are checked instead and the script says so.

import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const failures = [];
const check = (ok, message) => {
  if (!ok) failures.push(message);
};

// --- manifest -------------------------------------------------------------

const manifest = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
check(manifest.private !== true, 'package.json must not be private — npm publish needs a public package');
check(typeof manifest.version === 'string' && /^\d+\.\d+\.\d+/.test(manifest.version), 'package.json needs a semver version');
check(
  JSON.stringify(manifest.dsh?.bundle?.patch) === JSON.stringify('./cordis.patch.yml'),
  'package.json must declare dsh.bundle.patch -> ./cordis.patch.yml (a dsh.client-only manifest is not installable)',
);
check(
  typeof manifest.repository?.url === 'string' && manifest.repository.url.includes('github.com/sueqet/dsh-complex-project-preset'),
  'package.json repository.url must point back at the GitHub repo, or the marketplace cannot link the two',
);
check(
  typeof manifest.engines?.dsh === 'string' && manifest.engines.dsh.length > 0,
  'package.json should declare engines.dsh so the market can show a host requirement',
);
check(
  typeof manifest.engines?.node === 'string' && manifest.engines.node.length > 0,
  'package.json should declare engines.node — the harness uses process.getBuiltinModule (Node >= 22.3)',
);
check(
  Array.isArray(manifest.files) && manifest.files.includes('cordis.patch.yml'),
  'package.json files[] must ship cordis.patch.yml',
);

// --- patch ----------------------------------------------------------------

const patchPath = join(root, manifest.dsh.bundle.patch);
check(existsSync(patchPath), `${manifest.dsh.bundle.patch} is missing next to package.json`);

const text = readFileSync(patchPath, 'utf8');
check(!text.includes('\t'), 'cordis.patch.yml must be indented with spaces, not tabs');

// Only provider/model are registered as prompt variables; any other {{name}}
// fails prompt assembly and takes the whole turn down. Comments are exempt —
// the file documents that accident on purpose.
const withoutComments = text
  .split(/\r?\n/)
  .filter(line => !/^\s*#/.test(line))
  .join('\n');
check(
  !/\{\{[A-Za-z0-9_]+\}\}/.test(withoutComments),
  'cordis.patch.yml must not contain {{prompt variables}} — only provider/model are registered',
);

/** Prefer the harness parser so `!!js` expressions behave as they do at boot. */
async function loadWithHarness() {
  const candidates = [
    join(root, 'node_modules/@deepseek-ai/dsh/node_modules/@deepseek-ai/dsh-app-boot/lib/index.js'),
    'C:/Users/XIAO/AppData/Roaming/npm/node_modules/@deepseek-ai/dsh/node_modules/@deepseek-ai/dsh-app-boot/lib/index.js',
  ];
  for (const file of candidates) {
    if (!existsSync(file)) continue;
    const { loadOverlayPatches } = await import(new URL(`file://${file}`).href);
    return loadOverlayPatches('dsh', patchPath);
  }
  return undefined;
}

function checkPresetRow(row) {
  check(row.id === 'preset-complex-project', 'the inserted row id should stay preset-complex-project');
  check(row.name === '@deepseek-ai/dsh-agent-preset', 'the inserted row must mount @deepseek-ai/dsh-agent-preset');

  const config = row.config ?? {};
  check(typeof config.id === 'string' && config.id.trim() !== '', 'config.id is required by the preset registry');
  check(config.id === 'complex-project', 'config.id should stay complex-project — it is the preset id sessions store');
  check(typeof config.name === 'string' && config.name.trim() !== '', 'config.name is the label shown in the preset picker');
  check(typeof config.description === 'string' && config.description.trim() !== '', 'config.description is shown in the preset picker');
  check(typeof config.order === 'number', 'config.order decides where the preset sorts in the picker');
  check(Array.isArray(config.plugins) && config.plugins.length > 0, 'config.plugins must be a non-empty array');

  const plugins = Array.isArray(config.plugins) ? config.plugins : [];
  const ids = plugins.map(plugin => plugin?.id);
  check(new Set(ids).size === ids.length, `duplicate child row ids in config.plugins: ${ids.join(', ')}`);
  for (const [index, plugin] of plugins.entries()) {
    check(typeof plugin?.id === 'string' && plugin.id !== '', `config.plugins[${index}] needs an id`);
    check(typeof plugin?.name === 'string' && plugin.name !== '', `config.plugins[${index}] (${plugin?.id}) needs a name`);
  }

  // The persona block is the point of this preset: it must survive edits.
  const persona = plugins.find(plugin => plugin?.id === 'persona');
  check(persona !== undefined, 'config.plugins should keep the persona row — the preset has no behaviour without it');
  const prefix = persona?.config?.prefix;
  check(typeof prefix === 'string' && prefix.length > 500, 'persona config.prefix looks truncated');
  for (const marker of ['四文档', '提交与推送', '谨慎编码', '大白话']) {
    check(typeof prefix === 'string' && prefix.includes(marker), `persona prefix lost the 「${marker}」 section`);
  }
  check(persona?.config?.suffix === undefined, 'persona must not set suffix — any unknown {{variable}} there fails the whole turn');
}

// A `main()` wrapper keeps top-level await out of module scope: on a runtime
// without TLA support the parser rejects the file before any check can run,
// and an unhandled rejection would print a stack instead of the diagnostics.
async function main() {
  const patches = await loadWithHarness();
  if (patches === undefined) {
    console.log('note: @deepseek-ai/dsh-app-boot not found; checking structure without parsing !!js expressions');
    check(/^- insert:/m.test(text), 'cordis.patch.yml must be a patch list starting with `- insert:`');
    check(/name: '@deepseek-ai\/dsh-agent-preset'/.test(text), 'cordis.patch.yml must mount @deepseek-ai/dsh-agent-preset');
  } else {
    check(Array.isArray(patches) && patches.length === 1, `expected one patch entry, found ${patches?.length}`);
    const rows = (patches?.[0]?.insert ?? []).filter(row => row?.id === 'preset-complex-project');
    check(rows.length === 1, `expected exactly one preset-complex-project insert, found ${rows.length}`);
    if (rows.length === 1) checkPresetRow(rows[0]);
  }
}

// --- report ---------------------------------------------------------------

main().then(
  () => {
    if (failures.length > 0) {
      console.error(`smoke: ${failures.length} problem(s)`);
      for (const failure of failures) console.error(`  - ${failure}`);
      process.exit(1);
    }
    console.log('smoke: ok — manifest and preset patch are consistent');
  },
  (error) => {
    console.error('smoke: failed to run checks');
    console.error(error);
    process.exit(1);
  },
);
