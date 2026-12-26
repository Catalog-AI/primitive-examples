"""Python 3.11+ standard library only. The CLI sends requests only with --run-free-sample."""

import contextlib
import hashlib
import http.client
import json
import os
import re
import ssl
import sys
import tempfile
import time
import uuid

HOST, JOB = "primitivesystems.dev", "/v1/jobs/worker-crash/runs"
TOKEN = re.compile(r"[A-Za-z0-9_.-]{16,256}")
ACTIVE = ("queued", "starting", "running", "retry_wait", "cancel_requested")
TIMEOUT, POLLS, PAUSE, JSON_CAP, FILE_CAP = 15, 100, 5, 65536, 1048576
EXPECTED_CSV = ("id,total\n" + "".join(f"{i},{i * 10}\n" for i in range(1, 201))).encode()
OFFLINE_NOTE = (
    "Offline by default. Use --check-local to retry a synthetic CSV write in temporary SQLite files. "
    "With permission, --run-free-sample sends one 200-row synthetic job to Primitive, verifies "
    "the download and requests trial deletion. Append --save-csv report.csv to keep the verified CSV. "
    "Saving needs macOS or Linux, local hard links, a folder that only you can write to and a new .csv "
    "name without a path. Start the name with an ASCII letter or digit and use only ASCII letters, "
    "digits, dots, underscores and hyphens, up to 128 characters."
)
CSV_NAME = re.compile(r"[A-Za-z0-9][A-Za-z0-9._-]{0,123}\.csv")


# Messages are fixed strings plus an HTTP status or poll count. Paths, IDs, the token,
# upstream bodies and raw exceptions never reach CLI output.
class TrialError(Exception):
    def __init__(self, reason, status=None, stage="trial"):
        super().__init__(reason)
        self.status, self.stage, self.revoked = status, stage, False
        self.cleanup_limited = False


def check(valid, reason):
    if not valid:
        raise TrialError(reason)


def exact(value, expected):
    return type(value) is type(expected) and value == expected


def count(value, low, high):
    return type(value) is int and low <= value <= high


def is_id(value, prefix):
    return type(value) is str and re.fullmatch(prefix + r"_[a-f0-9]{32}", value) is not None


def obj(value):
    return value if type(value) is dict else {}


def items(value):
    return value if type(value) is list else []


def failure_message(error):
    known = isinstance(error, TrialError)
    status = error.status if known else None
    if known and error.revoked:
        cleanup = "Deletion requested and token revocation confirmed."
    elif known and error.stage == "admission":
        cleanup = "The client did not accept a trial token."
    else:
        cleanup = "Cleanup remains unconfirmed."
    if status == 429 or (known and error.cleanup_limited):
        return (
            "Free trial verification incomplete (HTTP 429). A request or capacity limit was reached. "
            f"{cleanup} Stop submitting jobs. Do not open a new trial, switch keys or buy credits to "
            "retry. Run python3 python/test_free_export.py for simulated API checks and "
            "report them as offline results. The hosted check is incomplete."
        )
    code = f" (HTTP {status})" if type(status) is int else ""
    reason = f" {error}." if known else ""
    return (
        f"Free trial verification incomplete{code}.{reason} {cleanup} Do not resubmit blindly. "
        "Check service status and trial capacity. Unclaimed access expires within one hour."
    )


def https_send(method, path, headers, body, cap):
    """Send one request to the fixed origin with verified TLS, no proxy and no redirect handling."""
    context = ssl.SSLContext(ssl.PROTOCOL_TLS_CLIENT)
    context.load_default_certs()
    connection = http.client.HTTPSConnection(HOST, 443, timeout=TIMEOUT, context=context)
    deadline = time.monotonic() + TIMEOUT
    try:
        connection.request(method, path, body=body, headers=headers)
        reply, data = connection.getresponse(), bytearray()
        while len(data) <= cap and (part := reply.read1(cap + 1 - len(data))):
            data += part
            if time.monotonic() > deadline:
                raise TimeoutError("request deadline")
        return reply.status, bytes(data)
    finally:
        connection.close()


def parse(data):
    try:
        value = json.loads(data.decode("utf-8"))
    except (ValueError, RecursionError):
        raise TrialError("Response was not valid JSON") from None
    check(type(value) is dict, "Response was not a JSON object")
    return value


def progress(text):
    """Print one progress line when stderr is a terminal."""
    if sys.stderr.isatty():
        print(text, file=sys.stderr, flush=True)


def warn(text):
    """Print one line to stderr. A closed stderr must not stop a save or send text to stdout."""
    with contextlib.suppress(Exception):
        sys.stderr.write(text + "\n")
        sys.stderr.flush()


def run_free_sample(send=None, wait=None, clock=time.monotonic, show=None):
    """Run one hosted sample and return checks that contain no IDs and no token."""
    return run_free_sample_with_csv(send, wait, clock, show)[0]


def run_free_sample_with_csv(send=None, wait=None, clock=time.monotonic, show=None):
    """Return the printable checks and the verified bytes, only after token revocation."""
    send, wait = send or https_send, wait or time.sleep
    token, routes = None, {JOB}

    def note(text):
        # A broken display must never interrupt the run or its cleanup.
        try:
            if show:
                show(text)
        except Exception:
            pass

    def call(method, path, body=None, key=None, anonymous=False, cap=JSON_CAP):
        headers = {}
        if token and not anonymous:
            check(path in routes, "Refused to send the token to an unpinned route")
            headers["Authorization"] = "Bearer " + token
        if body is not None:
            headers["Content-Type"] = "application/json"
        if key:
            headers["Idempotency-Key"] = key
        try:
            status, data = send(method, path, headers, body, cap)
        except (OSError, http.client.HTTPException, ValueError):
            raise TrialError("Network or TLS failure") from None
        if status == 429:
            raise TrialError("Rate or capacity limit", 429, "admission" if path == "/v1/trials" else "trial")
        check(len(data) <= cap, "Response exceeded its size limit")
        return status, data

    def fetch(method, path, expected=200, **options):
        status, data = call(method, path, **options)
        if status != expected:
            raise TrialError("Unexpected HTTP status", status)
        return parse(data)

    note("Starting the hosted sample. This can take a few minutes.")
    try:
        trial = fetch("POST", "/v1/trials", 201, body=b"{}")
        check(is_id(trial.get("id"), "tr") and type(trial.get("token")) is str
              and TOKEN.fullmatch(trial["token"]), "Unexpected trial response")
    except TrialError as error:
        error.stage = "admission"
        raise
    token, trial_path = trial["token"], "/v1/trials/" + trial["id"]
    routes.add(trial_path)

    def verify():
        check(exact(trial.get("chargeMicroUsd"), 0) and count(trial.get("remaining"), 1, 10),
              "A free run is unavailable")
        submission = {"body": b'{"input":{"rows":200}}', "key": str(uuid.uuid4())}
        first = fetch("POST", JOB, 202, **submission)
        check(is_id(first.get("id"), "run") and first.get("job") == "worker-crash"
              and is_id(first.get("versionId"), "ver")
              and isinstance(first.get("createdAt"), str) and first["createdAt"], "Unexpected receipt")

        def same_run(response):
            return all(response.get(k) == first[k] for k in ("id", "job", "versionId", "createdAt"))
        # The second POST is a deliberate replay with the same key and body, never a second job.
        replay = fetch("POST", JOB, 202, **submission)
        check(same_run(replay), "Replay changed the run")
        note("Replay returned the same run. Waiting for it to finish.")
        run_path = "/v1/runs/" + first["id"]
        routes.update({run_path, run_path + "/evidence"})
        for poll in range(POLLS):
            run = fetch("GET", run_path)
            check(same_run(run), "Unexpected run")
            if exact(run.get("status"), "succeeded"):
                break
            check(run.get("status") in ACTIVE, "Run ended without success")
            if poll + 1 < POLLS:
                if (poll + 1) % 10 == 0:
                    note(f"Still active after {poll + 1} checks.")
                wait(PAUSE)
        check(exact(run.get("status"), "succeeded") and exact(run.get("costMicroUsd"), 0),
              "A free result was not confirmed")
        note("Verifying the run evidence and file.")
        proof = fetch("GET", run_path + "/evidence")
        check(exact(proof.get("runId"), first["id"]) and exact(proof.get("status"), "succeeded")
              and exact(proof.get("costMicroUsd"), 0), "Evidence mismatch")
        codes = [obj(attempt).get("exitCode") for attempt in items(proof.get("attempts"))]
        check(exact(proof.get("attemptCount"), 2) and len(codes) == 2
              and exact(codes[0], 42) and exact(codes[1], 0), "Expected a crash and one retry")
        v = obj(proof.get("verification"))
        check(v.get("effect") == "fixture.export_committed"
              and exact(v.get("verdict"), "one_confirmed") and exact(v.get("observedCount"), 1)
              and exact(v.get("coverage"), "complete") and exact(v.get("missing"), []),
              "A single write could not be verified")
        files = items(run.get("artifacts"))
        file = obj(files[0] if len(files) == 1 else None)
        check(is_id(file.get("id"), "art") and file["id"] == obj(run.get("output")).get("artifactId")
              and file.get("name") == "report.csv" and file.get("contentType") == "text/csv"
              and count(file.get("size"), 1, FILE_CAP) and type(file.get("digest")) is str,
              "Unexpected file metadata")
        download = f"/v1/artifacts/{file['id']}/download"
        routes.add(download)
        denied, anonymous = call("GET", download, anonymous=True)
        check(denied in (401, 403, 404, 410) and EXPECTED_CSV not in anonymous,
              "Private download check failed")
        status, data = call("GET", download, cap=file["size"])
        check(status == 200, "Download failed")
        sha256 = hashlib.sha256(data).hexdigest()
        check(len(data) == file["size"] and exact(file["digest"], sha256), "Download integrity check failed")
        # A worker can publish the right hash for the wrong rows, so compare the whole known report.
        check(data == EXPECTED_CSV, "Unexpected CSV rows")
        timing = {k: run[k] for k in ("queueMs", "executionMs") if count(run.get(k), 0, 10**9)}
        return {
            **({"backend": "fixture"} if trial.get("backend") == "fixture" else {}),
            "rows": 200, "attempts": codes, "replayMatched": True, "writes": 1, "bytes": len(data),
            "sha256": sha256, "anonymousStatus": denied, "costMicroUsd": 0, **timing,
            "elapsedMs": round((clock() - start) * 1000),
        }, data

    start, error, result = clock(), None, None
    try:
        result = verify()
    except TrialError as caught:
        error = caught
    finally:
        note("Requesting trial deletion.")
        try:
            removed = fetch("DELETE", trial_path)
            check(exact(removed.get("status"), "deleting") and exact(removed.get("id"), trial["id"]),
                  "Deletion not confirmed")
            expired, _ = call("GET", trial_path)
            check(expired == 401, "Token revocation not confirmed")
            revoked = True
        except TrialError as caught:
            error, revoked = error or caught, False
            error.cleanup_limited = caught.status == 429
        token = None
    if error:
        error.revoked = revoked
        raise error
    receipt, data = result
    return {**receipt, "deletionRequested": True, "tokenRevoked": True}, data


def destination_problem(name):
    """Check the folder and CSV name without creating anything. Return a fixed message or None."""
    if sys.platform not in ("darwin", "linux"):
        return "Saving a CSV requires macOS or Linux."
    try:
        os.getcwd()  # Fails if the folder was deleted.
        folder = os.stat(".")
        private = folder.st_uid == os.geteuid() and not folder.st_mode & 0o022
        if not private or not os.access(".", os.W_OK | os.X_OK):
            return "Saving a CSV requires a writable folder that you own and no one else can write to."
    except OSError:
        return "Cannot check this folder."
    try:
        os.lstat(name)  # Finds dangling links too.
    except FileNotFoundError:
        return None
    except OSError:
        return "Cannot check the CSV name."
    return "The CSV name is already in use."


def save_csv(name, data):
    """Write a private temporary file, then link it. The link fails if the name is taken."""
    temp = f".save-csv-{uuid.uuid4()}.tmp"
    fd = os.open(temp, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    try:
        with open(fd, "wb") as file:
            if file.write(data) != len(data):
                raise OSError("Incomplete CSV")
            file.flush()
            os.fsync(file.fileno())
        os.link(temp, name)
    finally:
        try:
            os.unlink(temp)
        except OSError:
            warn("A private .save-csv-*.tmp file may remain in this directory.")


def open_export_db(path):
    import sqlite3  # Loaded here so hosted runs never depend on it.
    return contextlib.closing(sqlite3.connect(path))


def save_export(path, request_id, csv):
    """Commit one CSV per request ID. Reject a known ID that arrives with a different CSV."""
    with open_export_db(path) as db, db:  # The second "db" commits, or rolls back on error.
        db.execute("CREATE TABLE IF NOT EXISTS exports (request_id TEXT PRIMARY KEY NOT NULL, csv BLOB NOT NULL)")
        added = db.execute(
            "INSERT INTO exports VALUES (?, ?) ON CONFLICT(request_id) DO NOTHING",
            (request_id, csv),
        ).rowcount
        saved = db.execute("SELECT csv FROM exports WHERE request_id = ?", (request_id,)).fetchone()
        check(saved == (csv,), "Request ID was reused with different input")
    return "saved" if added else "already saved"


def run_local_check():
    """Compare two ways to retry a write that was committed but never acknowledged."""
    def write_twice(path, first_id, retry_id):
        save_export(path, first_id, EXPECTED_CSV)  # Committed, but we ignore the reply as if it were lost.
        save_export(path, retry_id, EXPECTED_CSV)  # The caller cannot tell, so it tries again.
        with open_export_db(path) as db:
            return [csv for (csv,) in db.execute("SELECT csv FROM exports")]

    with tempfile.TemporaryDirectory(prefix="export-retry-") as folder:
        same = write_twice(os.path.join(folder, "same.db"), "export-1", "export-1")
        changed = write_twice(os.path.join(folder, "changed.db"), "export-1", "export-2")
    check((len(same), len(changed)) == (1, 2), "Unexpected number of saved exports")
    check(all(csv == EXPECTED_CSV for csv in same + changed), "Unexpected saved bytes")
    return {
        "exercise": "local-retry", "rows": same[0].count(b"\n") - 1, "bytes": len(same[0]),
        "sha256": hashlib.sha256(same[0]).hexdigest(),
        "sameIdWrites": len(same), "changedIdWrites": len(changed),
    }


def main(argv=None):
    args = sys.argv[1:] if argv is None else argv
    if args == ["--check-local"]:
        try:
            print(json.dumps(run_local_check()))
            return 0
        except (Exception, KeyboardInterrupt):
            print("Local check incomplete. Nothing was sent. Temporary files may remain.", file=sys.stderr)
            return 1
    saving = (len(args) == 3 and args[:2] == ["--run-free-sample", "--save-csv"]
              and CSV_NAME.fullmatch(args[2]) is not None)
    if args != ["--run-free-sample"] and not saving:
        print(OFFLINE_NOTE)
        return 0 if args in ([], ["-h"], ["--help"]) else 2
    try:
        problem = destination_problem(args[2]) if saving else None
        if problem:
            warn(problem + " No request was sent.")
            return 1
        receipt, data = run_free_sample_with_csv(show=progress)
    except (Exception, KeyboardInterrupt) as error:
        warn(failure_message(error))
        return 1

    code = 0
    try:
        # Flush now, so a broken pipe or full disk is reported before the save.
        text = json.dumps(receipt, indent=2) + "\n"
        if sys.stdout.write(text) != len(text):
            raise OSError("Incomplete receipt")
        sys.stdout.flush()
    except (Exception, KeyboardInterrupt) as error:
        code, stopped = 1, isinstance(error, KeyboardInterrupt)
        # Discard buffered text so Python does not fail again when it flushes at exit.
        with contextlib.suppress(Exception), open(os.devnull, "wb") as sink:
            os.dup2(sink.fileno(), sys.stdout.fileno())
        warn("Hosted verification succeeded but the JSON receipt may be missing or incomplete. Do not rerun."
             + (" No CSV was saved." if saving and stopped else ""))
        if stopped:
            return code
    if saving:
        try:
            save_csv(args[2], data)
            warn("Saved the verified CSV in the current directory.")
        except (Exception, KeyboardInterrupt):
            warn("Hosted verification succeeded but the CSV save was not confirmed. Do not trust a file with "
                 "that name. Check for a leftover .save-csv-*.tmp file. Do not rerun the command. "
                 "It would open another trial.")
            return 1
    return code


if __name__ == "__main__":
    sys.exit(main())
