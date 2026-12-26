import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { promisify } from 'node:util';

const run = promisify(execFile);
const require = createRequire(import.meta.url);
const tar = require('tar');
const { hosting, functions: [functionsConfig] } = require('../firebase.json');
const { prepareFunctionsUpload } = require('firebase-tools/lib/deploy/functions/prepareFunctionsUpload');
const { createLocalBuildTarArchive } = require('firebase-tools/lib/deploy/apphosting/util');

async function workspace(t) {
  const root = await mkdtemp(join(tmpdir(), 'cogfit-archive-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  return root;
}

test('Firebase Functions packages only the intended ZIP entries', async (t) => {
  const project = await workspace(t);
  const source = join(project, functionsConfig.source);
  const contents = {
    'index.js': 'module.exports = {};\n',
    'package.json': '{"name":"fixture","version":"1.0.0"}\n',
    'package-lock.json': '{"name":"fixture","lockfileVersion":3}\n',
    'nested/report.txt': 'packaged fixture\n'
  };
  for (const dir of ['nested', 'node_modules', '.git']) {
    await mkdir(join(source, dir), { recursive: true });
  }

  for (const [file, text] of Object.entries({
    ...contents,
    'node_modules/ignored.txt': 'dependency',
    '.git/ignored.txt': 'repository',
    'nested/ignored.local': 'local configuration',
    'firebase-debug.log': 'debug output',
    'firebase-debug.1.log': 'debug output',
    '.runtimeconfig.json': 'stale runtime configuration'
  })) {
    await writeFile(join(source, file), text);
  }

  const { pathToSource, hash } = await prepareFunctionsUpload(
    project, source, { ...functionsConfig, ignore: [...functionsConfig.ignore] }, [], undefined
  );
  t.after(() => rm(pathToSource, { force: true }));
  assert.ok(pathToSource.endsWith('.zip'));
  assert.match(hash, /^[a-f0-9]{40}$/);

  const extraction = join(project, 'extracted');
  const python = process.platform === 'win32' ? 'python' : 'python3';
  await run(python, ['-c', [
    'import json, sys, zipfile',
    'with zipfile.ZipFile(sys.argv[1]) as archive:',
    '    assert sorted(archive.namelist()) == sorted(json.loads(sys.argv[3]))',
    '    archive.extractall(sys.argv[2])'
  ].join('\n'), pathToSource, extraction, JSON.stringify(Object.keys(contents))], { timeout: 10_000 });
  for (const [file, expected] of Object.entries(contents)) {
    assert.equal(await readFile(join(extraction, file), 'utf8'), expected);
  }
});

test('Firebase App Hosting creates an extractable build tarball with tar 8', async (t) => {
  const root = await workspace(t);
  const source = join(root, hosting.public);
  const extraction = join(root, 'extracted');
  await mkdir(source);
  await mkdir(extraction);
  await writeFile(join(source, 'index.html'), '<h1>Fixture</h1>\n');
  await writeFile(join(source, 'firebase-debug.log'), 'ignored debug log');
  const archive = await createLocalBuildTarArchive(
    { backendId: 'cogfit-test', localBuild: true }, root, [hosting.public]
  );
  t.after(() => rm(archive, { force: true }));

  await tar.extract({ file: archive, cwd: extraction, strict: true });
  assert.deepEqual(await readdir(join(extraction, hosting.public)), ['index.html']);
  assert.equal(await readFile(join(extraction, hosting.public, 'index.html'), 'utf8'), '<h1>Fixture</h1>\n');
});

for (const mode of ['local file', 'download stream']) {
  test('node-gyp installs only headers and gyp files from a ' + mode, async (t) => {
    const root = await workspace(t);
    const headersDir = 'node-v' + process.versions.node;
    const headers = join(root, headersDir, 'include', 'node');
    const cache = join(root, 'cache');
    await mkdir(headers, { recursive: true });
    await writeFile(join(headers, 'fixture.h'), 'header fixture\n');
    await writeFile(join(headers, 'config.gypi'), 'gyp fixture\n');
    await writeFile(join(headers, 'ignored.txt'), 'should be filtered out\n');

    const archiveName = headersDir + '-headers.tar.gz';
    const archive = join(root, archiveName);
    await tar.create({ file: archive, gzip: true, portable: true, cwd: root }, [headersDir]);
    const bytes = await readFile(archive);
    const library = Buffer.from('library fixture');
    const digest = (data) => createHash('sha256').update(data).digest('hex');
    const libPath = 'win-' + process.arch + '/node.lib';
    const checksums = digest(bytes) + '  ' + archiveName + '\n' + digest(library) + '  ' + libPath + '\n';
    const server = createServer((request, response) => {
      if (request.url.endsWith('/' + archiveName)) return response.end(bytes);
      if (request.url.endsWith('/SHASUMS256.txt')) return response.end(checksums);
      if (request.url.endsWith('/' + libPath)) return response.end(library);
      response.writeHead(404).end();
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    t.after(() => new Promise((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
    }));

    let nodeGypBin;
    try {
      nodeGypBin = require.resolve('node-gyp/bin/node-gyp.js');
    } catch {
      assert.fail(
        'node-gyp is not installed in this tree. It arrives via the optional re2 chain (firebase-tools -> superstatic -> re2 -> node-gyp). Run a full install on a Node patch satisfying ^22.22.2 || ^24.15.0 || >=26.0.0 (CI uses current Node 22 and 24) and rerun; if the install looks corrupt, reinstall dependencies.'
      );
    }
    const args = [
      nodeGypBin, 'install',
      '--devdir', cache, '--dist-url', 'http://127.0.0.1:' + server.address().port, '--noproxy', '127.0.0.1'
    ];
    if (mode === 'local file') args.push('--tarball', archive);
    try {
      await run(process.execPath, args, { timeout: 20_000 });
    } catch (error) {
      assert.fail(error.stderr || error.message);
    }
    const installed = join(cache, process.versions.node, 'include', 'node');
    assert.deepEqual((await readdir(installed)).sort(), ['config.gypi', 'fixture.h']);
    assert.equal(await readFile(join(installed, 'fixture.h'), 'utf8'), 'header fixture\n');
    assert.equal(await readFile(join(installed, 'config.gypi'), 'utf8'), 'gyp fixture\n');
  });
}
