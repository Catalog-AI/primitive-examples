import type { IDataObject, IExecuteFunctions, IHttpRequestOptions } from 'n8n-workflow';
import {
	NodeOperationError,
	sleepUnlessExecutionCancelled,
	throwIfExecutionCancelled,
} from 'n8n-workflow';

const pending = ['queued', 'starting', 'running', 'retry_wait', 'cancel_requested'];
const terminal = ['succeeded', 'failed', 'cancelled', 'timed_out'];
const runPattern = /^run_[0-9a-f]{32}$/;

export async function executeRun(ctx: IExecuteFunctions): Promise<IDataObject> {
	const stop = (message: string): never => {
		throw new NodeOperationError(ctx.getNode(), message, { itemIndex: 0 });
	};
	const parse = (name: string): IDataObject => {
		const raw = ctx.getNodeParameter(name, 0);
		let value: unknown = raw;
		if (typeof raw === 'string') {
			try {
				value = JSON.parse(raw);
			} catch {
				return stop('Provide a valid JSON object');
			}
		}
		if (!value || typeof value !== 'object' || Array.isArray(value))
			return stop('Provide a JSON object');
		return value as IDataObject;
	};
	async function request(
		path: string,
		post?: Pick<IHttpRequestOptions, 'headers' | 'body'>,
	): Promise<IDataObject> {
		throwIfExecutionCancelled(ctx);
		const hint = post ? ' Check Runs before retrying the same input and key.' : '';
		const options: IHttpRequestOptions = {
			method: post ? 'POST' : 'GET',
			url: 'https://primitivesystems.dev/v1' + path,
			timeout: 8000,
			disableFollowRedirect: true,
			returnFullResponse: true,
			maxResponseBodyBytes: 2 * 1024 * 1024,
			abortSignal: ctx.getExecutionCancelSignal(),
			json: true,
			ignoreHttpStatusErrors: true,
			...post,
		};
		let result;
		try {
			result = await ctx.helpers.httpRequestWithAuthentication.call(ctx, 'primitiveApi', options);
		} catch {
			return stop('Could not confirm the Primitive response.' + hint);
		}
		if (result.statusCode !== (post ? 202 : 200)) {
			const code = Number.isInteger(result.statusCode) ? ` (HTTP ${result.statusCode})` : '';
			return stop('Primitive request failed' + code + '.' + hint);
		}
		if (!result.body || typeof result.body !== 'object' || Array.isArray(result.body))
			return stop('Invalid Primitive response.' + hint);
		return result.body;
	}

	const workflowId = ctx.getWorkflow().id;
	const op = ctx.getNodeParameter('operation', 0);
	const requestKey = ctx.getNodeParameter('requestKey', 0);
	if (!workflowId) return stop('Save the workflow before running this node');
	if (op !== 'submit' && op !== 'get') return stop('Select a supported operation');
	if (typeof requestKey !== 'string' || !/^[\w.:/-]+$/.test(requestKey))
		return stop('Supply a stable request key');
	const idempotencyKey = 'n8n/' + workflowId + '/' + requestKey;
	if (!/^[\w.:/-]{1,128}$/.test(idempotencyKey))
		return stop('Use at most 128 plain characters including the workflow prefix');
	const { projectId, job, versionId, allowSubmission } = await ctx.getCredentials('primitiveApi');
	if (
		typeof projectId !== 'string' ||
		!/^prj_[0-9a-f]{32}$/.test(projectId) ||
		typeof versionId !== 'string' ||
		!/^ver_[0-9a-f]{32}$/.test(versionId) ||
		typeof job !== 'string' ||
		!/^[A-Za-z0-9_-]{1,128}$/.test(job)
	)
		return stop('Check the project, job and version in the credential');
	const binding = { workflowId, projectId, job, versionId, requestKey };
	let checks = 1;
	let runId: string | undefined;
	let post;
	if (op === 'submit') {
		if (!ctx.getNode().type.endsWith('.primitive'))
			return stop('Submission is only available in a regular workflow node');
		if (allowSubmission !== true)
			return stop('Allow submission in the credential after checking the project budget');
		const input = parse('input');
		const serialized = JSON.stringify(input, (_, value: unknown) => {
			if (typeof value === 'number' && !Number.isFinite(value))
				return stop('Use finite JSON numbers');
			return value;
		});
		if (!serialized.startsWith('{')) return stop('Provide a JSON object');
		if (Buffer.byteLength(serialized) > 256 * 1024) return stop('Input exceeds 256 KiB');
		post = {
			headers: { 'Idempotency-Key': idempotencyKey },
			body: { input: JSON.parse(serialized) },
		};
	} else {
		const receipt = parse('receipt');
		if (
			Object.entries(binding).some(([field, value]) => receipt[field] !== value) ||
			typeof receipt.id !== 'string' ||
			!runPattern.test(receipt.id)
		)
			return stop('Receipt does not match this workflow, request or job');
		runId = receipt.id;
		const count = ctx.getNodeParameter('maxChecks', 0);
		if (typeof count !== 'number' || !Number.isInteger(count) || count < 1 || count > 5)
			return stop('Choose 1 to 5 checks');
		checks = count;
	}
	const me = await request('/me');
	const scopes: unknown = me.scopes;
	if (
		me.projectId !== projectId ||
		!Array.isArray(scopes) ||
		!scopes.includes('read') ||
		(post && !scopes.includes('run'))
	)
		return stop('Check the project ID and key scopes');
	if (post) {
		const { items } = await request('/jobs');
		if (
			!Array.isArray(items) ||
			!items.some((j) => j?.name === job && j.activeVersionId === versionId)
		)
			return stop('Check the active job version');
	}
	for (let attempt = 1; attempt <= checks; attempt++) {
		if (attempt > 1) await sleepUnlessExecutionCancelled(ctx, 2000);
		const run = await request(post ? '/jobs/' + job + '/runs' : '/runs/' + runId, post);
		const { id, status } = run;
		if (
			typeof id !== 'string' ||
			!runPattern.test(id) ||
			(runId && runId !== id) ||
			run.job !== job ||
			run.versionId !== versionId ||
			typeof status !== 'string' ||
			![...pending, ...terminal].includes(status)
		)
			return stop('Unexpected receipt. Check Runs before continuing.');
		const receipt = { ...binding, id };
		if (post) return { receipt, status };
		if (status === 'succeeded') {
			if (run.output === undefined) return stop('Successful run is missing its output');
			return { receipt, status, output: run.output };
		}
		if (terminal.includes(status) || attempt === checks) return { receipt, status };
	}
	return stop('No run checked');
}
