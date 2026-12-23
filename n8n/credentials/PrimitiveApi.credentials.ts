import type {
	IAuthenticateGeneric,
	ICredentialTestRequest,
	ICredentialType,
	INodeProperties,
	Icon,
} from 'n8n-workflow';

export class PrimitiveApi implements ICredentialType {
	name = 'primitiveApi';
	displayName = 'Primitive API';
	icon: Icon = { light: 'file:../icons/primitive.svg', dark: 'file:../icons/primitive.dark.svg' };
	documentationUrl = 'https://primitivesystems.dev/docs';
	restrictToSupportedNodes = true as const;

	properties: INodeProperties[] = [
		{
			displayName: 'API Key',
			name: 'apiKey',
			type: 'string',
			typeOptions: { password: true },
			default: '',
			required: true,
			description: 'Project key with read scope. Add run scope only to submit jobs.',
		},
		{
			displayName: 'Project ID',
			name: 'projectId',
			type: 'string',
			default: '',
			required: true,
			placeholder: 'prj_…',
		},
		{
			displayName: 'Job Name',
			name: 'job',
			type: 'string',
			default: '',
			required: true,
			placeholder: 'inventory',
		},
		{
			displayName: 'Version ID',
			name: 'versionId',
			type: 'string',
			default: '',
			required: true,
			placeholder: 'ver_…',
			description: 'Reviewed version of this job',
		},
		{
			displayName: 'Allow Submission',
			name: 'allowSubmission',
			type: 'boolean',
			default: false,
			description: 'Whether to allow starting a run that may spend project credit',
		},
	];

	authenticate: IAuthenticateGeneric = {
		type: 'generic',
		properties: { headers: { Authorization: '=Bearer {{$credentials.apiKey}}' } },
	};

	test: ICredentialTestRequest = {
		request: {
			baseURL: 'https://primitivesystems.dev',
			url: '/v1/me',
			method: 'GET',
			disableFollowRedirect: true,
			timeout: 8000,
		},
	};
}
