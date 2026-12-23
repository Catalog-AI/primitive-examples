from dify_plugin import Tool

from primitive_api import get_run


class GetRunTool(Tool):
    def _invoke(self, tool_parameters):
        result = get_run(
            self.runtime.credentials.get("api_key"),
            tool_parameters.get("run_id"),
            tool_parameters.get("include_output", False),
        )
        yield self.create_variable_message("status", result["status"])
        yield self.create_json_message(result)
