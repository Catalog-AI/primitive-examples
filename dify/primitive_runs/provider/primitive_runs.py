from dify_plugin import ToolProvider
from dify_plugin.errors.tool import ToolProviderCredentialValidationError

from primitive_api import PrimitiveError, validate_key


class PrimitiveRunsProvider(ToolProvider):
    def _validate_credentials(self, credentials):
        try:
            validate_key(credentials.get("api_key"))
        except PrimitiveError as error:
            raise ToolProviderCredentialValidationError(str(error)) from None
