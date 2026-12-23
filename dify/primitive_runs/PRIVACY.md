# Primitive Runs privacy

**Data processed.** This tool handles a project credential, a run identifier and a job record. Identifiers and request metadata can be linked to a project or person. The plugin does not ask for names, contact details or other personal information. Use only non-sensitive jobs that you have permission to read. Do not send personal records or secrets as job content.

**Where it goes.** The provider sends the key as a bearer credential over HTTPS to [Primitive Systems](https://primitivesystems.dev/privacy), operated by Agentic Commerce Inc. Saving a credential calls `GET /v1/me` to check read permission. Each invocation sends the run ID in `GET /v1/runs/{id}`. Primitive can see the plugin host's network address and processes access and usage records. The API returns the full run record to the plugin, including any available job output, even for a status check.

**What Dify receives.** The tool returns the run ID and status. Enabling output also returns the successful JSON value and its content expiry if available. Dify manages the credential and may retain inputs and outputs. Review the [Dify Cloud privacy policy](https://dify.ai/legal/privacy-policy) or the policies of your self-hosted instance and downstream services. Expiry in Primitive does not erase copies elsewhere.

**Storage and control.** The plugin adds no logging, persistent storage, telemetry or requests to other services. It does not fetch artifact bytes. Remove the credential in Dify and revoke the project key in Primitive to withdraw access. For questions use the [maintainer issue tracker](https://github.com/primitivesystemsdev/examples/issues). Never post keys or private run data.
