import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const root = process.cwd();
const directory = mkdtempSync(join(tmpdir(), 'snowfall-consumer-'));
const npm = (...args) =>
  execFileSync(process.execPath, [process.env.npm_execpath, ...args], {
    cwd: directory,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
try {
  const [pack] = JSON.parse(npm('pack', root, '--ignore-scripts', '--json'));
  for (const { path } of pack.files) {
    assert.doesNotMatch(path, /(^|\/)(AGENTS|AUDIT|HANDOFF|PROGRESS|CHANGELOG)\.md$/i);
  }
  writeFileSync(join(directory, 'package.json'), '{"private":true,"type":"module"}');
  npm(
    'install',
    '--ignore-scripts',
    '--offline',
    '--no-audit',
    '--no-fund',
    join(directory, pack.filename),
  );
  for (const [type, expression] of [
    ['module', "await import('snowfall-canvas')"],
    ['commonjs', "require('snowfall-canvas')"],
  ]) {
    execFileSync(
      process.execPath,
      [
        `--input-type=${type}`,
        '-e',
        `const m = ${expression}; if(typeof m.SnowfallCanvas !== 'function' || m.defaultConfig.amount !== 1500) throw Error('Invalid package exports')`,
      ],
      { cwd: directory },
    );
  }
  const consumer =
    "import { SnowfallCanvas, type SnowConfigInput, type SnowConfig } from 'snowfall-canvas'; const legacy: SnowConfig = { amount: 1500, maxParticles: 2500, size: [1,2], swingSpeed: [0,1], fallSpeed: [40,80], amplitude: [20,45], color: 'white', dprCap: 2 }; const config: SnowConfigInput = { ...legacy, respectReducedMotion: true, adaptivePerformance: false }; new SnowfallCanvas({ canvas: 'snow', container: 'wrap', config }).destroy();";
  for (const extension of ['mts', 'cts'])
    writeFileSync(join(directory, `consumer.${extension}`), consumer);
  writeFileSync(
    join(directory, 'tsconfig.json'),
    JSON.stringify({
      compilerOptions: {
        module: 'NodeNext',
        target: 'ES2022',
        strict: true,
        types: [],
        noEmit: true,
      },
      include: ['consumer.*ts'],
    }),
  );
  execFileSync(
    process.execPath,
    [resolve(root, 'node_modules/typescript/bin/tsc'), '-p', join(directory, 'tsconfig.json')],
    { cwd: directory, stdio: 'pipe' },
  );
  console.log(
    `Installed tarball: ${pack.files.length} files, ESM / actual require / .mts / .cts passed; private docs absent.`,
  );
} finally {
  rmSync(directory, { recursive: true, force: true });
}
