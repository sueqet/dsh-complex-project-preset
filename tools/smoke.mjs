// Smoke test for dsh-complex-project-preset.
//
// Checks the two things a preset bundle has to get right, without loading the
// harness:
//   1. package.json declares the dsh.bundle patch the plugin manager mounts;
//   2. cordis.patch.yml parses as a loader patch list and the preset row it
//      inserts has every field @deepseek-ai/dsh-agent-preset requires
//      (id / name / description / order / plugins, each child with id + name),
//      follows DSH 0.4.0's standard preset (no retired workflow / Ralph rows,
//      the standard tool rows present, subagent keys the schema reads), and
//      every child package name resolves against a DSH installation when one
//      is reachable (DSH_INSTALL_DIR, else the npm global install).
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

// --- the tool stack follows DSH 0.4.0's standard preset ------------------
// (dsh-web-app/presets/standard.patch.yml). DSH 0.3.0-rc.3 removed the
// workflow / Ralph tools; a row naming a missing package fails the mount of
// the whole preset, so these must never come back.
const RETIRED_PACKAGES = [
  '@deepseek-ai/dsh-workflow-ptc',
  '@deepseek-ai/dsh-tool-workflow',
  '@deepseek-ai/dsh-tool-ralph',
  '@deepseek-ai/dsh-client-ui-workflow-run',
  '@deepseek-ai/dsh-tool-subagent-control/list-agents', // not exported in 0.4.0
];
for (const name of RETIRED_PACKAGES) {
  check(!text.includes(`'${name}'`), `cordis.patch.yml must not reference the retired package ${name}`);
}
check(!/workflowEngine/.test(withoutComments), 'the workflowEngine isolate only served the removed workflow rows');

/** Child row ids the standard preset ships that a 0.2-era copy tended to lack. */
const STANDARD_ROWS = ['progress-updates', 'time-context', 'tool-schedule', 'tool-cordis', 'tool-document', 'skill-filesystem'];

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

  for (const id of STANDARD_ROWS) {
    check(ids.includes(id), `config.plugins is missing the standard-preset row "${id}"`);
  }

  // Without customSkillDirs the harness's own skills (dsh-doc, office, …) are invisible in this preset.
  const skillDirs = plugins.find(plugin => plugin?.id === 'skill-filesystem')?.config?.customSkillDirs;
  check(Array.isArray(skillDirs) && skillDirs.length > 0, 'skill-filesystem must point customSkillDirs at the agent-preset skills directory');

  // The 0.4.0 dsh-tool-subagent schema reads modelSelection / modelDiscovery;
  // modelSelectionSettings and backgroundMode are not in it and would leave
  // model selection off without any error.
  const subagent = plugins.find(plugin => plugin?.id === 'tool-subagent')?.config ?? {};
  check(subagent.modelSelection === true && subagent.modelDiscovery === true, 'tool-subagent must set modelSelection and modelDiscovery (the keys the 0.4.0 schema reads)');
  check(subagent.modelSelectionSettings === undefined && subagent.backgroundMode === undefined, 'tool-subagent still carries keys the 0.4.0 schema ignores (modelSelectionSettings / backgroundMode)');
  check(plugins.find(plugin => plugin?.id === 'tool-subagent-control')?.config?.interrupt === false, 'tool-subagent-control should set interrupt: false like the standard preset');
}

/**
 * Every child row must name a package the target DSH installation actually
 * ships (and an exported subpath when one is named). Skips loudly when no
 * installation is reachable, since a plain `npm test` on a scratch checkout
 * has none.
 */
function checkNamesResolve(plugins) {
  // Desktop keeps the packages under <install>/node_modules/@deepseek-ai (app.asar,
  // readable only from Electron's own runtime); the npm global install is itself
  // the @deepseek-ai/dsh package with the siblings nested inside it.
  const candidates = [
    process.env.DSH_INSTALL_DIR?.replace(/[\\/]node_modules[\\/]@deepseek-ai[\\/]dsh$/, ''),
    'C:/Users/XIAO/AppData/Roaming/npm/node_modules/@deepseek-ai/dsh',
  ].filter(dir => typeof dir === 'string' && dir !== '');
  const scopeDir = candidates.map(dir => join(dir, 'node_modules', '@deepseek-ai')).find(dir => existsSync(dir));
  if (scopeDir === undefined) {
    console.log('note: no DSH installation readable from this runtime; skipping package-name resolution');
    return;
  }
  // Only an installation that satisfies engines.dsh is a valid target; an
  // older one (the npm global copy, app.asar under plain node) is reported,
  // not failed.
  const installed = [join(scopeDir, 'dsh', 'package.json'), join(scopeDir, '..', '..', 'package.json')]
    .filter(file => existsSync(file))
    .map(file => JSON.parse(readFileSync(file, 'utf8')).version)
    .find(version => typeof version === 'string');
  if (installed === undefined) {
    console.log(`note: cannot read the DSH version under ${scopeDir}; skipping package-name resolution`);
    return;
  }
  const floor = manifest.engines.dsh.replace(/^>=\s*/, '');
  if (compareVersions(installed, floor) < 0) {
    console.log(`note: reachable DSH installation is ${installed}, below engines.dsh ${manifest.engines.dsh}; skipping package-name resolution`);
    return;
  }
  let checked = 0;
  // Groups (cordis:group) carry their children in `config`; walk a growing
  // queue so nested rows are resolved too.
  const queue = [...plugins];
  for (let index = 0; index < queue.length; index += 1) {
    const plugin = queue[index];
    const name = plugin?.name;
    if (name === 'cordis:group') {
      for (const child of Array.isArray(plugin.config) ? plugin.config : []) {
        queue.push(child);
      }
      continue;
    }
    if (typeof name !== 'string' || !name.startsWith('@deepseek-ai/')) continue;
    const slash = name.indexOf('/', '@deepseek-ai/'.length);
    const pkg = name.slice('@deepseek-ai/'.length, slash < 0 ? undefined : slash);
    const sub = slash < 0 ? undefined : name.slice(slash + 1);
    const pkgDir = join(scopeDir, pkg);
    check(existsSync(join(pkgDir, 'package.json')), `row ${plugin.id}: package ${name} is not in ${scopeDir}`);
    if (sub !== undefined && existsSync(join(pkgDir, 'package.json'))) {
      const exports = JSON.parse(readFileSync(join(pkgDir, 'package.json'), 'utf8')).exports ?? {};
      const exported = Object.keys(exports).some(key => key === `./${sub}` || key === `./${sub}/*`);
      check(exported || existsSync(join(pkgDir, sub)), `row ${plugin.id}: ${name} is not an exported subpath of @deepseek-ai/${pkg}`);
    }
    checked += 1;
  }
  console.log(`resolve: ${checked} child rows checked against ${scopeDir} (DSH ${installed})`);
}

/** Prerelease-aware semver compare: 0.4.0-alpha.3 < 0.4.0-rc.1 < 0.4.0 < 0.4.1. */
function compareVersions(a, b) {
  const parse = version => {
    const [core, pre] = version.split('-');
    return { core: core.split('.').map(Number), pre: pre === undefined ? [] : pre.split('.') };
  };
  const left = parse(a);
  const right = parse(b);
  for (let index = 0; index < 3; index += 1) {
    if (left.core[index] !== right.core[index]) return left.core[index] - right.core[index];
  }
  if (left.pre.length === 0 && right.pre.length > 0) return 1;
  if (left.pre.length > 0 && right.pre.length === 0) return -1;
  for (let index = 0; index < Math.max(left.pre.length, right.pre.length); index += 1) {
    const l = left.pre[index];
    const r = right.pre[index];
    if (l === undefined) return -1;
    if (r === undefined) return 1;
    if (l === r) continue;
    const ln = /^\d+$/.test(l) ? Number(l) : NaN;
    const rn = /^\d+$/.test(r) ? Number(r) : NaN;
    if (!Number.isNaN(ln) && !Number.isNaN(rn)) return ln - rn;
    return String(l) < String(r) ? -1 : 1;
  }
  return 0;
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
    if (rows.length === 1) {
      checkPresetRow(rows[0]);
      checkNamesResolve(rows[0].config.plugins);
    }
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
