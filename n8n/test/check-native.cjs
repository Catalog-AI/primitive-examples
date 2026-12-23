// Run the packed node with the n8n host's modules in a temporary profile.
// No npm install, live credentials or external service needed for this check.
const { execFileSync } = require('node:child_process');
const { copyFileSync, mkdirSync, mkdtempDisposableSync, existsSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { resolve, dirname, join } = require('node:path');

function checkPackage(modules) {
	if (!modules) throw new Error('Provide the n8n host module search path');
	const profile = mkdtempDisposableSync(join(tmpdir(), 'primitive-n8n-'));
	try {
		const cwd = profile.path;
		const folder = join(cwd, 'custom', 'primitive');
		mkdirSync(folder, { recursive: true });
		const tarball = resolve(
			__dirname,
			'..',
			'n8n-nodes-primitive-' + require('../package.json').version + '.tgz',
		);
		execFileSync('tar', ['-xzf', tarball, '-C', folder, '--strip-components=2', 'package/dist']);
		copyFileSync(__filename, join(cwd, 'check.cjs'));
		execFileSync(process.execPath, ['check.cjs', '--fixture'], {
			cwd,
			stdio: 'inherit',
			env: {
				HOME: cwd,
				N8N_USER_FOLDER: cwd,
				NODE_PATH: modules,
				NODE_ENV: 'production',
				N8N_DIAGNOSTICS_ENABLED: 'false',
				N8N_VERSION_NOTIFICATIONS_ENABLED: 'false',
			},
		});
	} finally {
		profile.remove();
	}
}
if (process.argv[2] !== '--fixture') {
	checkPackage(process.argv[2]);
	return;
}
const assert = require('node:assert/strict');
const { createServer } = require('node:http');
const { once } = require('node:events');
require('reflect-metadata');
const core = dirname(require.resolve('n8n-core'));
const { CustomDirectoryLoader } = require(join(core, 'nodes-loader/custom-directory-loader'));
const { ExecuteContext } = require(
	join(core, 'execution-engine/node-execution-context/execute-context'),
);
const { Workflow, Expression } = require('n8n-workflow');
const { Tournament } = require('@n8n/tournament');
Expression.registerLegacyEvaluator(Tournament);

const workflowId = 'saved-workflow';
const projectId = 'prj_' + '1'.repeat(32);
const versionId = 'ver_' + '2'.repeat(32);
const id = 'run_' + '3'.repeat(32);
const job = 'inventory';
const requestKey = 'revision-42';
const input = { stock: 300, seed: 41, trials: 100000 };
const receipt = { id, projectId, versionId, workflowId, requestKey, job };
const run = { id, job, versionId };
const responses = [];
const requests = [];

async function main() {
	const root = join(__dirname, 'custom');
	const loader = new CustomDirectoryLoader(root);
	await loader.loadAll();
	const nodeType = loader.getNode('primitive').type;
	const api = loader.getCredential('primitiveApi').type;
	assert.equal(loader.packageName, 'CUSTOM');
	const type = loader.packageName + '.' + nodeType.description.name;
	assert.equal(type, 'CUSTOM.primitive');
	for (const icon of Object.values(nodeType.description.iconUrl))
		assert.ok(existsSync(join(root, icon.slice('icons/CUSTOM/'.length))));
	assert.deepEqual(api.iconUrl, nodeType.description.iconUrl);
	const server = createServer(async (req, res) => {
		const chunks = [];
		for await (const chunk of req) chunks.push(chunk);
		requests.push({
			path: req.url,
			method: req.method,
			headers: req.headers,
			body: chunks.length ? JSON.parse(Buffer.concat(chunks)) : null,
		});
		const [status, body] = responses.shift() || [500, { unexpected: true }];
		res.writeHead(status, { 'Content-Type': 'application/json', Connection: 'close' });
		res.end(JSON.stringify(body));
	});
	server.listen(0, '127.0.0.1');
	await once(server, 'listening');
	const base = 'http://127.0.0.1:' + server.address().port;
	const invoke = async (parameters, json, allowSubmission) => {
		const node = {
			id: 'step',
			type,
			typeVersion: 1,
			name: 'Jobs',
			position: [0, 0],
			parameters,
			credentials: { primitiveApi: { id: 'fixture', name: 'Fixture' } },
		};
		const workflow = new Workflow({
			id: workflowId,
			name: 'Fixture',
			nodes: [node],
			active: false,
			connections: {},
			nodeTypes: { getByNameAndVersion: () => nodeType },
		});
		const active = workflow.getNode(node.name);
		const items = [{ json }];
		const creds = { apiKey: 'synthetic', projectId, versionId, job, allowSubmission };
		const credentialsHelper = {
			isCredentialUsableByNode: (credential, name) => credential === api.name && name === type,
			getDecrypted: async () => creds,
			getParentTypes: () => [],
			preAuthentication: async () => undefined,
			authenticate: async (c, credential, options) => {
				assert.equal(credential, api.name);
				const auth = workflow.expression.resolveSimpleParameterValue(
					api.authenticate.properties.headers.Authorization,
					active.parameters,
					null,
					0,
					0,
					active.name,
					items,
					'manual',
					{ $credentials: c },
				);
				assert.equal(auth, 'Bearer synthetic');
				// Keep n8n's native authenticated HTTP helper. Only the credential store
				// and the destination are supplied by the fixture.
				const endpoint = new URL(options.url);
				assert.equal(endpoint.origin, 'https://primitivesystems.dev');
				assert.equal(options.timeout, 8000);
				assert.equal(options.disableFollowRedirect, true);
				assert.equal(options.maxResponseBodyBytes, 2 * 1024 * 1024);
				return {
					...options,
					url: base + endpoint.pathname,
					headers: { ...options.headers, Authorization: auth },
				};
			},
		};
		const data = { main: [items] };
		const payload = { node: active, data, source: null };
		const execution = {
			resultData: { runData: {} },
			executionData: {
				contextData: {},
				nodeExecutionStack: [payload],
				metadata: {},
				waitingExecution: {},
				waitingExecutionSource: {},
			},
		};
		const ctx = new ExecuteContext(
			workflow,
			active,
			{ executionId: 'fixture', credentialsHelper },
			'manual',
			execution,
			0,
			items,
			data,
			payload,
			[],
			new AbortController().signal,
		);
		const [[result]] = await nodeType.execute.call(ctx);
		assert.deepEqual(result.pairedItem, { item: 0 });
		return result.json;
	};
	try {
		const submit = {
			operation: 'submit',
			requestKey: '={{ $json.requestKey }}',
			input: '={{ $json.input }}',
		};
		const read = {
			operation: 'get',
			requestKey: '={{ $json.requestKey }}',
			receipt: '={{ $json.receipt }}',
		};
		await assert.rejects(invoke(submit, { requestKey, input }, false), /Allow submission/);
		assert.equal(requests.length, 0);
		const identity = { projectId, scopes: ['read', 'run'] };
		const preflight = [
			[200, identity],
			[200, { items: [{ name: job, activeVersionId: versionId }] }],
		];
		responses.push(...preflight, [202, { ...run, status: 'queued' }]);
		const first = await invoke(submit, { requestKey, input }, true);
		assert.deepEqual(first, { receipt, status: 'queued' });
		assert.equal(requests[2].headers['idempotency-key'], 'n8n/' + workflowId + '/' + requestKey);
		assert.deepEqual(requests[2].body, { input });
		responses.push(
			[200, { projectId, scopes: ['read'] }],
			[200, { ...run, status: 'succeeded', output: { stockouts: 49415 } }],
		);
		const later = await invoke(read, { requestKey, receipt: JSON.stringify(first.receipt) }, false);
		assert.deepEqual(later, { receipt, status: 'succeeded', output: { stockouts: 49415 } });
		assert.deepEqual(
			requests.map((r) => [r.method, r.path]),
			[
				['GET', '/v1/me'],
				['GET', '/v1/jobs'],
				['POST', '/v1/jobs/inventory/runs'],
				['GET', '/v1/me'],
				['GET', '/v1/runs/' + id],
			],
		);
		await assert.rejects(
			invoke(read, { requestKey: 'other', receipt }, false),
			/Receipt does not match/,
		);
		assert.equal(requests.length, 5);
		assert.ok(requests.every((r) => r.headers.authorization === 'Bearer synthetic'));
		console.log('PASS', type, api.name, 'one submission, one resumed read, five loopback requests');
	} finally {
		server.close();
	}
}
main().catch((err) => {
	console.error(err);
	process.exitCode = 1;
});
