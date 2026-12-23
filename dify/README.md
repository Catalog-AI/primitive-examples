# Collect a Primitive job in Dify

**Start with the [importable workflow](workflows/README.md)** if you want to check one receipt without a custom plugin. It uses Dify’s built-in nodes. Keep the workflow private and use a dedicated synthetic project. Its traces may contain the full response even if you only return the status.

## Reuse a tool across workflows

[Primitive Runs](primitive_runs/README.md) adds a tool node that checks a saved receipt once and exposes a status variable for branching. JSON output is opt-in. The plugin requires no model, storage or write permissions.

This is a source example from Primitive Systems. It has been tested with the Dify plugin SDK and CLI. It has not been verified in a running Dify workspace or listed on the Marketplace. Keep your installation’s signature checks in place.

## Test and package

Use Python 3.12 and the [Dify plugin CLI](https://github.com/langgenius/dify-plugin-daemon/releases/tag/0.6.20) on your PATH as `dify`. Start in the examples repository root. The tests use the real Dify SDK with simulated API responses. They require no accounts or keys.

```sh
set -eu
root="$PWD"
build=$(mktemp -d)
python3.12 -m venv "$build/venv"
py="$build/venv/bin/python"
"$py" -m pip install -r dify/primitive_runs/requirements.txt
(cd dify/primitive_runs && "$py" -B ../tests/check_plugin.py -v)

package="$build/primitive_runs-0.0.1.difypkg"
dify plugin package dify/primitive_runs -o "$package"
dify plugin checksum "$package"
unzip -Z1 "$package"
unzip -q "$package" -d "$build/unpacked"
diff -r -x .difyignore dify/primitive_runs "$build/unpacked"
(cd "$build/unpacked" && "$py" -B "$root/dify/tests/check_plugin.py" -v)
printf 'Local package at %s\n' "$package"
```

Use a clean checkout for packaging. Inspect the file list before distributing the archive. Keep the virtual environment, tests, credentials and packages outside the plugin directory.

Local checks cover discovery, the credential field, tool invocation, output variables and error handling. Test the intended Dify installation separately with a non-sensitive run in an authorized project. Verify that the status branch works with output disabled before allowing result collection.
