// Copy beside inventory-summary.json and the reviewed forecast-worker directory.
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { readJobResult, readJobStatusChecked } from './forecast-worker/first-job/client.mjs';

function stop(message) {
	console.error(message);
	process.exit(1);
}

const [id, option] = process.argv.slice(2);
if (
	!id ||
	process.stdin.isTTY ||
	process.argv.length > 4 ||
	(option !== undefined && option !== '--init')
)
	stop('Use node local-inventory.mjs ID [--init] < original-input.json');

const chunks = [];
let size = 0;
for await (const chunk of process.stdin) {
	size += chunk.length;
	if (size > 262144) stop('Expected at most 256 KiB of original input.');
	chunks.push(chunk);
}
const checked = await readJobStatusChecked(id, Buffer.concat(chunks));
if (!checked.ok) {
	stop(
		checked.outcome === 'conflict'
			? 'That ID has a different input or job definition.'
			: 'Cannot confirm the request. Check the original queue, ID and input.',
	);
}
if (checked.receipt.status !== 'succeeded') stop('Still pending. Check again after pickup.');

const result = await readJobResult(checked.receipt);
if (!result.ok) stop('Could not read the saved result.');
// Only copy the three counts. Never put the request, receipt or other fields into n8n.
const { trials, stockouts, totalShortfall } = result.value ?? {};
if (
	![trials, stockouts, totalShortfall].every(Number.isSafeInteger) ||
	trials < 1 ||
	trials > 1_000_000 ||
	stockouts < 0 ||
	stockouts > trials ||
	totalShortfall < stockouts ||
	totalShortfall > 600 * stockouts
)
	stop('Expected a completed stock forecast.');
const row = JSON.stringify({ status: 'succeeded', output: { trials, stockouts, totalShortfall } });

if (option === '--init') {
	// Only import the reviewed nodes and expressions. Ignore whitespace in the JSON file.
	const { default: template } = await import('./inventory-summary.json', { with: { type: 'json' } });
	const digest = createHash('sha256').update(JSON.stringify(template)).digest('hex');
	if (digest !== '7f2509a71d9f9e44779e52e7f432138b56825ffe0f3a1093fafa1879de8b3a6d')
		stop('Get the original inventory-summary.json from the same revision as this helper.');

	// Bypass the private reader entirely. Keep the inventory check and CSV formulas.
	const [start, sample, reader, gate, summary, file] = template.nodes;
	template.name = 'Local stock forecast to CSV';
	template.nodes = [start, sample, gate, summary, file];
	delete template.connections[sample.name];
	sample.name = 'Paste local forecast';
	sample.notes = 'Replace the entire JSON with the next checked local forecast before running again.';
	sample.parameters.jsonOutput = row;
	template.connections[start.name].main[0][0].node = sample.name;
	template.connections[sample.name] = template.connections[reader.name];
	delete template.connections[reader.name];
	summary.parameters.assignments.assignments.find((field) => field.name === 'source').value = 'local';
	try {
		const output = new URL('./inventory-local.json', import.meta.url);
		writeFileSync(output, JSON.stringify(template, null, 2) + '\n', {
			flag: 'wx',
			mode: 0o600,
		});
	} catch (error) {
		if (error.code === 'EEXIST') stop('File exists. Omit --init to get the next row.');
		throw error;
	}
}
console.log(row);
