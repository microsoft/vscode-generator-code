/*---------------------------------------------------------
 * Copyright (C) Microsoft Corporation. All rights reserved.
 *--------------------------------------------------------*/

import * as path from 'path';
import * as os from 'os';
import { createHelpers } from 'yeoman-test';
import * as cp from 'child_process';
import { describe, it, before } from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';

import * as assert from 'node:assert';

import { fileURLToPath } from 'url';

describe('integration tests', { timeout: 12 * 60 * 1000 }, () => {

	const appLocation = path.join(fileURLToPath(import.meta.url), '../../generators/app');

	// Use a short temp dir to avoid exceeding the 103-char Unix socket path limit.
	// macOS TMPDIR resolves to a deep /private/var/folders/... path which, combined
	// with the .vscode-test/user-data/*.sock suffix, exceeds the limit.
	function makeTmpDir() {
		if (process.platform === 'darwin') {
			return mkdtempSync('/tmp/foo-');
		}
		return mkdtempSync(path.join(os.tmpdir(), 'foo-'));
	}

	// Advisories in transitive dependencies that upstream packages' released version ranges do not resolve yet.
	const ignoredAdvisories = new Set([
		'https://github.com/advisories/GHSA-73rr-hh4g-fpgx', // diff
		'https://github.com/advisories/GHSA-3g3m-2fjr-6pw4', // glob, via mocha and @vscode/test-cli
		'https://github.com/advisories/GHSA-g3hv-75wg-m249', // minimatch, via mocha and c8
		'https://github.com/advisories/GHSA-qxr8-q827-836c', // glob, via @vscode/test-cli
		'https://github.com/advisories/GHSA-c6wh-w8c3-cv3g', // glob, via mocha and @vscode/test-cli
		'https://github.com/advisories/GHSA-c859-jr93-m5j4', // minimatch, via mocha, glob and c8
	]);

	async function checkAudit(cwd) {

		const resAudit = await doSpawn(['audit', '--json'], { cwd: cwd });
		if (resAudit.exitCode === 0) {
			return;
		}

		let report;
		try {
			report = JSON.parse(resAudit.stdout);
		} catch {
			assert.fail(`npm audit failed: stdout ${resAudit.stdout} stderr ${resAudit.stderr}`);
		}

		const ignored = new Set();
		const unexpected = new Set();
		for (const vulnerability of Object.values(report.vulnerabilities ?? {})) {
			for (const via of vulnerability.via) {
				if (typeof via !== 'object') {
					continue;
				}
				// Direct dependencies must use a patched version even when the advisory is ignored for transitive copies.
				if (ignoredAdvisories.has(via.url) && !vulnerability.isDirect) {
					ignored.add(via.url);
				} else {
					unexpected.add(`${via.name} ${via.range}${vulnerability.isDirect ? ' (direct dependency)' : ''}: ${via.title} (${via.url})`);
				}
			}
		}

		if (ignored.size === 0 && unexpected.size === 0) {
			assert.fail(`npm audit failed: stdout ${resAudit.stdout} stderr ${resAudit.stderr}`);
		}

		if (unexpected.size > 0) {
			assert.fail(`npm audit failed:\n${[...unexpected].join('\n')}`);
		}

		console.warn(`npm audit vulnerabilities in transitive dependencies ignored for now, waiting for dependency updates: ${[...ignored].join(', ')}`);
	}

	it('command-ts integration test (install, compile and run extension tests)', async () => {
		const helpers = createHelpers({});
		const runResult = await helpers.run(appLocation).inDir(makeTmpDir()).withAnswers({
			type: 'ext-command-ts',
			name: 'testCom',
			displayName: 'Test Com',
			description: 'My TestCom',
			gitInit: false,
			pkgManager: 'npm',
			bundler: 'unbundled',
			openWith: 'skip'
		});

		//console.log('command-ts with test: Running npm install');
		const res = await doSpawn(['i'], { cwd: runResult.env.cwd });
		if (res.exitCode !== 0) {
			assert.fail(`npm installed failed: stdout ${res.stdout} stderr ${res.stderr}`);
		}

		await checkAudit(runResult.env.cwd);

		//console.log('command-ts with test: Running extension compile');
		const res2 = await doSpawnWithNetworkRetry(['run', 'test'], { cwd: runResult.env.cwd });
		if (res2.exitCode !== 0) {
			assert.fail(`npm run test failed: stdout ${res2.stdout} stderr ${res2.stderr}`);
		}

		runResult.assertFile('testCom/out/extension.js');
		runResult.assertFile('testCom/out/test/extension.test.js');
	});

	it('command-ts-webpack integration test (install, pack and run extension tests)', async () => {
		const helpers = createHelpers({});
		const runResult = await helpers.run(appLocation).inDir(makeTmpDir()).withAnswers({
			type: 'ext-command-ts',
			name: 'testCom',
			displayName: 'Test Com',
			description: 'My TestCom',
			gitInit: false,
			pkgManager: 'npm',
			bundler: 'webpack',
			openWith: 'skip'
		});

		const res = await doSpawn(['i'], { cwd: runResult.env.cwd });
		if (res.exitCode !== 0) {
			assert.fail(`npm installed failed: stdout ${res.stdout} stderr ${res.stderr}`);
		}

		await checkAudit(runResult.env.cwd);

		//console.log('command-ts-webpack with test: Running extension compile');
		const res2 = await doSpawnWithNetworkRetry(['run', 'test'], { cwd: runResult.env.cwd });
		if (res2.exitCode !== 0) {
			assert.fail(`npm run compile failed: stdout ${res2.stdout} stderr ${res2.stderr}`);
		}

		runResult.assertFile('testCom/dist/extension.js');
		runResult.assertFile('testCom/out/test/extension.test.js');
	});

	it('command-ts-esbuild integration test (install, pack and run extension tests)', async () => {
		const helpers = createHelpers({});
		const runResult = await helpers.run(appLocation).inDir(makeTmpDir()).withAnswers({
			type: 'ext-command-ts',
			name: 'testCom',
			displayName: 'Test Com',
			description: 'My TestCom',
			gitInit: false,
			pkgManager: 'npm',
			bundler: 'esbuild',
			openWith: 'skip'
		});

		const res = await doSpawn(['i'], { cwd: runResult.env.cwd });
		if (res.exitCode !== 0) {
			assert.fail(`npm installed failed: stdout ${res.stdout} stderr ${res.stderr}`);
		}

		await checkAudit(runResult.env.cwd);

		//console.log('command-ts-esbuild with test: Running extension compile');
		const res2 = await doSpawnWithNetworkRetry(['run', 'test'], { cwd: runResult.env.cwd });
		if (res2.exitCode !== 0) {
			assert.fail(`npm run compile failed: stdout ${res2.stdout} stderr ${res2.stderr}`);
		}

		runResult.assertFile('testCom/dist/extension.js');
		runResult.assertFile('testCom/out/test/extension.test.js');
	});

	it('command-ts-web-webpack integration test (install, pack and run extension tests)', async () => {
		const helpers = createHelpers({});
		const runResult = await helpers.run(appLocation).inDir(makeTmpDir()).withAnswers({
			type: 'ext-command-web',
			name: 'testCom',
			displayName: 'Test Com',
			description: 'My TestCom',
			gitInit: false,
			pkgManager: 'npm',
			bundler: 'webpack',
			openWith: 'skip'
		});

		const res = await doSpawn(['i'], { cwd: runResult.env.cwd });
		if (res.exitCode !== 0) {
			assert.fail(`npm installed failed: stdout ${res.stdout} stderr ${res.stderr}`);
		}

		await checkAudit(runResult.env.cwd);

		//console.log('command-ts-web with test: Running extension compile-web');
		const res2 = await doSpawnWithNetworkRetry(['run', 'test'], { cwd: runResult.env.cwd });
		if (res2.exitCode !== 0) {
			assert.fail(`npm run test failed: stdout ${res2.stdout} stderr ${res2.stderr}`);
		}

		runResult.assertFile('testCom/dist/web/extension.js');
		runResult.assertFile('testCom/dist/web/test/suite/index.js');
	});

	it('command-ts-web-esbuild integration test (install, pack and run extension tests)', async () => {
		const helpers = createHelpers({});
		const runResult = await helpers.run(appLocation).inDir(makeTmpDir()).withAnswers({
			type: 'ext-command-web',
			name: 'testCom',
			displayName: 'Test Com',
			description: 'My TestCom',
			gitInit: false,
			pkgManager: 'npm',
			bundler: 'esbuild',
			openWith: 'skip'
		});

		const res = await doSpawn(['i'], { cwd: runResult.env.cwd });
		if (res.exitCode !== 0) {
			assert.fail(`npm installed failed: stdout ${res.stdout} stderr ${res.stderr}`);
		}

		await checkAudit(runResult.env.cwd);

		//console.log('command-ts-web with test: Running extension compile-web');
		const res2 = await doSpawnWithNetworkRetry(['run', 'test'], { cwd: runResult.env.cwd });
		if (res2.exitCode !== 0) {
			assert.fail(`npm run test failed: stdout ${res2.stdout} stderr ${res2.stderr}`);
		}

		runResult.assertFile('testCom/dist/web/extension.js');
		runResult.assertFile('testCom/dist/web/test/suite/extensionTests.js');
	});
});

async function doSpawn(allArguments, options) {
	return new Promise((resolve, reject) => {
		const isWindows = process.platform === 'win32';
		const command = isWindows ? process.env.ComSpec || 'cmd.exe' : 'npm';
		const args = isWindows ? ['/d', '/s', '/c', 'npm.cmd', ...allArguments] : allArguments;
		const child = cp.execFile(command, args, { stdio: 'pipe', ...options });
		let stdout = [], stderr = [];
		child.stdout.on('data', (data) => {
			stdout.push(data.toString());
		});
		child.stderr.on('data', (data) => {
			stderr.push(data.toString());
		});
		child.on('error', (err) => {
			reject(err);
		});
		child.on('exit', (exitCode) => {
			resolve({ exitCode, stdout: stdout.join(''), stderr: stderr.join('') });
		});
	});
}

async function doSpawnWithNetworkRetry(allArguments, options) {
	for (let attempt = 1; attempt <= 3; attempt++) {
		const result = await doSpawn(allArguments, options);
		if (result.exitCode === 0 || !/ETIMEDOUT/.test(`${result.stdout}\n${result.stderr}`) || attempt === 3) {
			return result;
		}
		await new Promise(resolve => setTimeout(resolve, 1000));
	}
}
