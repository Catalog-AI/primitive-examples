import type {
	IExecuteFunctions,
	INodeExecutionData,
	INodeType,
	INodeTypeDescription,
} from 'n8n-workflow';
import { NodeConnectionTypes, NodeOperationError } from 'n8n-workflow';
import { executeRun } from './run';

export class Primitive implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'Primitive',
		name: 'primitive',
		icon: { light: 'file:../../icons/primitive.svg', dark: 'file:../../icons/primitive.dark.svg' },
		group: ['transform'],
		version: 1,
		usableAsTool: true,
		subtitle: '={{$parameter["operation"]}}',
		description: 'Submit a reviewed Primitive job or check its saved receipt',
		defaults: { name: 'Primitive' },
		inputs: [NodeConnectionTypes.Main],
		outputs: [NodeConnectionTypes.Main],
		credentials: [{ name: 'primitiveApi', required: true }],
		properties: [
			{
				displayName: 'Operation',
				name: 'operation',
				type: 'options',
				noDataExpression: true,
				options: [
					{
						name: 'Get Run',
						value: 'get',
						description: 'Read a saved receipt in the same workflow',
						action: 'Get a run',
					},
					{
						name: 'Submit Job',
						value: 'submit',
						description: 'Start the job selected by the credential',
						action: 'Submit a job',
					},
				],
				default: 'get',
			},
			{
				displayName: 'Request Key',
				name: 'requestKey',
				type: 'string',
				default: '',
				required: true,
				placeholder: 'inventory/revision-42',
				description:
					'Stable key saved with the approved input revision. For a read, load it from the trusted request record.',
			},
			{
				displayName:
					'Submission may spend project credit. Save the same request key and input before running this node.',
				name: 'spendNotice',
				type: 'notice',
				default: '',
				displayOptions: { show: { operation: ['submit'] } },
			},
			{
				displayName: 'Input',
				name: 'input',
				type: 'json',
				default: '{}',
				required: true,
				description: 'Non-sensitive JSON object up to 256 KiB',
				displayOptions: { show: { operation: ['submit'] } },
			},
			{
				displayName: 'Receipt',
				name: 'receipt',
				type: 'json',
				default: '={{ $json.receipt }}',
				required: true,
				description: 'Load the complete receipt from your protected request record',
				displayOptions: { show: { operation: ['get'] } },
			},
			{
				displayName: 'Maximum Checks',
				name: 'maxChecks',
				required: true,
				type: 'number',
				typeOptions: { minValue: 1, maxValue: 5, numberPrecision: 0 },
				default: 1,
				description:
					'Check once by default. If still pending, additional checks are two seconds apart.',
				displayOptions: { show: { operation: ['get'] } },
			},
		],
	};

	async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
		if (this.getInputData().length !== 1) {
			throw new NodeOperationError(
				this.getNode(),
				'Provide one request at a time. Use Loop Over Items with batch size 1.',
			);
		}
		try {
			const json = await executeRun(this);
			return [[{ json, pairedItem: { item: 0 } }]];
		} catch (error) {
			const failure =
				error instanceof NodeOperationError
					? error
					: new NodeOperationError(this.getNode(), 'Could not process the Primitive request');
			if (this.continueOnFail()) {
				return [[{ json: { error: failure.message }, pairedItem: { item: 0 } }]];
			}
			throw failure;
		}
	}
}
