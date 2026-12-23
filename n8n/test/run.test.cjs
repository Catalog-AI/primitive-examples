const { deepStrictEqual: equal, rejects, ok, match, doesNotMatch } = require('node:assert/strict');
const { test } = require('node:test');
const { Expression, Workflow } = require('n8n-workflow');
const { Tournament } = require('@n8n/tournament');
const { Primitive } = require('../dist/nodes/Primitive/Primitive.node.js');
const { PrimitiveApi } = require('../dist/credentials/PrimitiveApi.credentials.js');

Expression.registerLegacyEvaluator(Tournament);
const api = new PrimitiveApi();
const projectId = 'prj_' + '1'.repeat(32);
const versionId = 'ver_' + '2'.repeat(32);
const id = 'run_' + '3'.repeat(32);
const job = 'inventory';
const workflowId = 'saved-workflow';
const requestKey = 'inventory/revision-42';
const input = { stock: 300, seed: 41, trials: 100000 };
const submit = { operation: 'submit', requestKey, input: JSON.stringify(input) };
const read = { operation: 'get', requestKey };
const receipt = { projectId, versionId, job, requestKey, workflowId, id };
const accepted = { id, job, versionId, status: 'queued' };
const done = {
	...accepted,
	status: 'succeeded',
	output: { stockouts: 49415 },
	message: 'private metadata',
};
const enabled = { allowSubmission: true };
const type = new Primitive();

function fixture(parameters, overrides = {}) {
	const node = {
		id: 'step',
		name: 'Jobs',
		type: overrides.type ?? 'n8n-nodes-primitive.primitive',
		typeVersion: 1,
		position: [0, 0],
		parameters,
	};
	const workflow = new Workflow({
		id: overrides.workflowId ?? workflowId,
		nodes: [node],
		connections: {},
		active: false,
		nodeTypes: { getByNameAndVersion: () => type },
	});
	const active = workflow.getNode(node.name);
	const data = [{ json: { requestKey, receipt: overrides.receipt ?? receipt } }];
	const config = {
		projectId,
		versionId,
		job,
		apiKey: 'fixture-key',
		allowSubmission: false,
		...overrides.credentials,
	};
	const resolve = (v, extra = {}) =>
		workflow.expression.resolveSimpleParameterValue(
			v,
			active.parameters,
			null,
			0,
			0,
			node.name,
			data,
			'manual',
			extra,
		);
	const requests = [];
	const queue = [...(overrides.responses ?? [])];
	const ctx = {
		getWorkflow: () => workflow,
		getNode: () => active,
		getInputData: () => data,
		getCredentials: async (name) => {
			equal(name, api.name);
			return config;
		},
		getNodeParameter: (name) => resolve(active.parameters[name]),
		continueOnFail: () => false,
		getExecutionCancelSignal: () => overrides.signal,
		helpers: {
			async httpRequestWithAuthentication(name, options) {
				equal(name, api.name);
				equal(
					resolve(api.authenticate.properties.headers.Authorization, { $credentials: config }),
					'Bearer fixture-key',
				);
				equal(options.disableFollowRedirect, true);
				equal(options.maxResponseBodyBytes, 2 * 1024 * 1024);
				equal(options.timeout, 8000);
				doesNotMatch(JSON.stringify(options), /fixture-key/);
				match(options.url, /^https:\/\/primitivesystems\.dev\/v1\//);
				const path = options.url.slice('https://primitivesystems.dev/v1'.length);
				requests.push([options.method, path]);
				if (path === '/me')
					return {
						statusCode: 200,
						body: { projectId, scopes: config.allowSubmission ? ['read', 'run'] : ['read'] },
					};
				if (path === '/jobs')
					return {
						statusCode: 200,
						body: { items: [{ name: job, activeVersionId: overrides.activeVersion ?? versionId }] },
					};
				if (options.method === 'POST') {
					equal(options.headers['Idempotency-Key'], 'n8n/' + workflow.id + '/' + requestKey);
					equal(options.body, { input });
					equal(path, '/jobs/inventory/runs');
				} else equal(path, '/runs/' + id);
				const r = queue.shift();
				if (r instanceof Error) throw r;
				ok(r);
				return r;
			},
		},
	};
	return {
		requests,
		execute: async () => {
			const [[item]] = await type.execute.call(ctx);
			equal(item.pairedItem, { item: 0 });
			doesNotMatch(JSON.stringify(item.json), /fixture-key|private metadata/);
			return item.json;
		},
	};
}
const response = (body, statusCode = 200) => ({ body, statusCode });

test('submit once and restore the serialized receipt in a new workflow execution', async () => {
	const first = fixture(submit, { credentials: enabled, responses: [response(accepted, 202)] });
	const result = await first.execute();
	equal(result, { receipt, status: 'queued' });
	equal(first.requests, [
		['GET', '/me'],
		['GET', '/jobs'],
		['POST', '/jobs/inventory/runs'],
	]);
	const saved = JSON.parse(JSON.stringify(result.receipt));
	const later = fixture(read, { receipt: saved, responses: [response(done)] });
	equal(await later.execute(), { receipt, status: 'succeeded', output: done.output });
	equal(later.requests, [
		['GET', '/me'],
		['GET', '/runs/' + id],
	]);
});

test('a lost reply stops after one POST and explicit replay keeps the original key', async () => {
	const first = fixture(submit, { credentials: enabled, responses: [new Error('fixture-key')] });
	await rejects(first.execute(), /Check Runs/);
	equal(first.requests.filter(([m]) => m === 'POST').length, 1);
	const replay = fixture(submit, { credentials: enabled, responses: [response(accepted, 202)] });
	equal((await replay.execute()).receipt, receipt);
});

test('a different workflow, key, target or version cannot use this receipt', async () => {
	for (const change of [
		{ workflowId: 'other' },
		{ requestKey: 'other' },
		{ job: 'other' },
		{ versionId: 'other' },
		{ projectId: 'other' },
		{ id: 'invalid' },
	]) {
		const f = fixture(read, { receipt: { ...receipt, ...change } });
		await rejects(f.execute(), /Receipt does not match/);
		equal(f.requests, []);
	}
});

test('spend requires a regular node, explicit permission, bounded input and active version', async () => {
	await rejects(fixture(submit).execute(), /Allow submission/);
	await rejects(
		fixture(submit, { type: 'n8n-nodes-primitive.primitiveTool', credentials: enabled }).execute(),
		/regular workflow/,
	);
	const large = fixture(
		{ ...submit, input: JSON.stringify({ text: 'é'.repeat(131072) }) },
		{ credentials: enabled },
	);
	await rejects(large.execute(), /256 KiB/);
	equal(large.requests, []);
	const stale = fixture(submit, { credentials: enabled, activeVersion: 'changed' });
	await rejects(stale.execute(), /active job version/);
	equal(stale.requests, [
		['GET', '/me'],
		['GET', '/jobs'],
	]);
});

test('read polling is bounded and preserves the receipt after a pending result', async () => {
	for (const maxChecks of [0, 1.5, 6]) {
		const f = fixture({ ...read, maxChecks });
		await rejects(f.execute(), /1 to 5/);
		equal(f.requests, []);
	}
	const f = fixture(
		{ ...read, maxChecks: 2 },
		{ responses: [response(accepted), response({ ...accepted, status: 'running' })] },
	);
	equal(await f.execute(), { receipt, status: 'running' });
	equal(f.requests.length, 3);
});

test('terminal status ends polling and only success exposes output', async () => {
	for (const status of ['failed', 'timed_out', 'cancelled']) {
		const f = fixture({ ...read, maxChecks: 5 }, { responses: [response({ ...done, status })] });
		equal(await f.execute(), { receipt, status });
		equal(f.requests.length, 2);
	}
	const mismatch = fixture(read, {
		responses: [response({ ...done, id: 'run_' + 'f'.repeat(32) })],
	});
	await rejects(mismatch.execute(), /Unexpected receipt/);
});

test('redirect, cancellation and rate limit stop without exposing upstream details', async () => {
	for (const status of [307, 429]) {
		const f = fixture(read, { responses: [response({ message: 'private metadata' }, status)] });
		await rejects(
			f.execute(),
			(e) => e.message.includes('HTTP ' + status) && !e.message.includes('private'),
		);
		equal(f.requests.length, 2);
	}
	const f = fixture(read, { signal: AbortSignal.abort() });
	await rejects(f.execute(), /canceled/);
	equal(f.requests, []);
});

test('installation as a private node uses a workflow-specific submission key', async () => {
	const otherFlow = fixture(submit, {
		type: 'CUSTOM.primitive',
		workflowId: 'second-workflow',
		credentials: enabled,
		responses: [response(accepted, 202)],
	});
	equal((await otherFlow.execute()).receipt.workflowId, 'second-workflow');
	const invalid = fixture({ ...submit, requestKey: 'x'.repeat(128) }, { credentials: enabled });
	await rejects(invalid.execute(), /workflow prefix/);
	equal(invalid.requests, []);
});

test('the manual inventory template calculates one CSV row and reads a saved result', async () => {
	const { INodesSchema, FilterValueSchema, AssignmentCollectionValueSchema, executeFilter } =
		require('n8n-workflow');
	const template = require('../inventory-summary.json');
	equal(template.active, false);
	const nodes = INodesSchema.parse(template.nodes);
	equal(nodes.map((n) => n.type), [
		'n8n-nodes-base.manualTrigger',
		'n8n-nodes-base.set',
		'CUSTOM.primitive',
		'n8n-nodes-base.if',
		'n8n-nodes-base.set',
		'n8n-nodes-base.convertToFile',
	]);
	const [, sample, reader, gate, summary, file] = nodes;
	ok(nodes.every((n) => !n.credentials));
	equal(nodes.filter((n) => n.disabled), [reader]);
	equal(reader.parameters.operation, 'get');
	equal(reader.parameters.maxChecks, 1);
	equal(file.parameters.operation, 'csv');
	equal(summary.parameters.includeOtherFields, false);
	const workflow = new Workflow({
		...template,
		id: workflowId,
		nodes,
		nodeTypes: { getByNameAndVersion: (name) => name === reader.type ? type : undefined },
	});
	for (const [i, node] of nodes.slice(0, -1).entries()) {
		equal(workflow.getChildNodes(node.name, 'main', 1), [nodes[i + 1].name]);
	}
	equal(template.connections[gate.name].main[1], []);
	const row = (json) => {
		const resolve = (node, value) => workflow.expression.resolveSimpleParameterValue(
			value, node.parameters, null, 0, 0, node.name, [{ json }], 'manual', {},
		);
		const filter = FilterValueSchema.parse(gate.parameters.conditions);
		for (const condition of filter.conditions)
			condition.leftValue = resolve(gate, condition.leftValue);
		if (!executeFilter(filter)) return null;
		const { assignments } = AssignmentCollectionValueSchema.parse(summary.parameters.assignments);
		return Object.fromEntries(assignments.map((a) => [a.name, resolve(summary, a.value)]));
	};
	const demo = JSON.parse(sample.parameters.jsonOutput);
	const expected = {
		source: 'sample',
		simulatedMonths: 100000,
		monthsOutOfStock: 49415,
		totalMissingUnits: 1319085,
		stockoutPercent: 49.415,
		meanMissingUnitsPerMonth: 13.19085,
	};
	equal(row(demo), expected);
	for (const status of ['running', 'failed', 'timed_out', 'cancelled'])
		equal(row({ ...demo, status }), null);
	for (const output of [null, { trials: 0 }, { trials: 1, stockouts: 2, totalShortfall: 3 }])
		equal(row({ ...demo, output }), null);
	const zero = row({ ...demo, output: { trials: 1, stockouts: 0, totalShortfall: 0 } });
	equal([zero.stockoutPercent, zero.meanMissingUnitsPerMonth], [0, 0]);

	const later = fixture(reader.parameters, {
		type: reader.type,
		responses: [response({ ...done, output: demo.output })],
	});
	equal(row(await later.execute()), { ...expected, source: 'saved run' });
	equal(later.requests, [['GET', '/me'], ['GET', '/runs/' + id]]);
});
