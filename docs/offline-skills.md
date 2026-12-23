# Transfer one worker skill offline

When signed in, use the pinned GitHub CLI instructions for [Node](plugins.md#build-a-first-csv-export-worker) or [FastAPI](plugins.md#try-a-first-fastapi-worker). To transfer a guide to a new project without a GitHub login, keep these instructions available offline. You need Bash or Zsh, `shasum`, `unzip` and `cmp`.

## Choose one guide

On a connected machine, check [the skills-v1.6.1 release](https://github.com/primitivesystemsdev/examples/releases/tag/skills-v1.6.1). Stop if the tag or selected asset is missing.

| Task | ZIP to transfer | Set `skill` to |
| --- | --- | --- |
| Run a TypeScript function or retry a CSV export | `first-node-csv-worker-1.6.1.zip` | `first-node-csv-worker` |
| Finish a Python forecast after FastAPI stops | `first-fastapi-worker-1.6.1.zip` | `first-fastapi-worker` |

Check the repository owner, release and source before trusting the download. Run `shasum -a 256` with the ZIP filename. Compare its digest with its row in `SKILLS-SHA256SUMS`. The separate `SHA256SUMS` covers the plugin. Record the approved digest through a trusted channel independent of the transfer. A digest confirms matching bytes. A checksum traveling with a ZIP cannot establish who published it.

## Verify before copying

Place just that ZIP beside the project folder. From the project root, set the skill and replace the placeholder with the approved 64 lowercase hex digits. Keep this shell open. Stop on any error.

```sh
skill=first-node-csv-worker
expected=REPLACE_WITH_APPROVED_ZIP_SHA256
archive="$PWD/../$skill-1.6.1.zip"
check_worker_zip() {
  printf '%s  %s\n' "$expected" "$archive" | shasum -a 256 -c - &&
  test "$(unzip -Z1 "$archive")" = "$(printf '%s\n' "$skill/LICENSE" "$skill/SKILL.md")" || {
    echo "Check the archive, skill name and digest." >&2
    return 1
  }
}
check_worker_zip &&
unzip -p "$archive" "$skill/LICENSE" "$skill/SKILL.md"
```

Expect `OK`, the license and the guide. Review both. The ZIP contains no worker runtime. Commands such as `npx` and `uvx` may download and run separate code. Review those dependencies and get permission before running them.

## Add the reviewed copy

This creates a new `.agents` directory. If it exists or setup stops partway through, leave it intact and inspect it before continuing.

```sh
(
  umask 077 &&
  check_worker_zip &&
  mkdir .agents &&
  mkdir .agents/skills &&
  unzip -qn "$archive" -d .agents/skills
)
```

Require `Both files match.` before use. To check later, repeat the first block with the same ZIP and trusted digest, then run only this check.

```sh
(
  set -eu -o pipefail
  check_worker_zip
  cd "./.agents/skills/$skill"
  test "$(LC_ALL=C ls -1A)" = "$(printf 'LICENSE\nSKILL.md')"
  for file in LICENSE SKILL.md; do
    test -f "$file" && test ! -L "$file" || exit 1
    unzip -p "$archive" "$skill/$file" | cmp - "$file"
  done
  echo 'Both files match.'
)
```

Clients that read `.agents/skills/` can use this project copy. In a Git project, GitHub CLI 2.94.0 can show placement with `gh skill list --scope project --agent codex --json skillName,pinned`. Expect the selected name and `pinned: false`. This copy has no GitHub tracking metadata or automatic updates. For a newer version, review its release and compare any local edits before replacing files.
