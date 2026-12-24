"""One private queue, one approved request, no task names read from storage."""

import hashlib
import json

from django.core.exceptions import PermissionDenied
from django.db import connection
from django.tasks import DEFAULT_TASK_QUEUE_NAME, TaskResult, TaskResultStatus
from django.tasks.backends.base import BaseTaskBackend
from django.tasks.exceptions import InvalidTask, TaskResultDoesNotExist, TaskResultMismatch

from first_worker.app_jobs import jobs

OWNER = 1
KEY = "march-close"
BATCH = jobs.encode({"invoices": [50, 75], "payment": 125})
REVISION = "c30f883cd0d825adebbfa73f635be3e89ac3d5fa3bfb42c727e70d6f8bd30407"


def reviewed_function():
    if jobs.REVISION != REVISION:
        raise InvalidTask("Review the changed calculation before using this backend.")
    jobs.check_source()
    from first_worker.app_jobs.calculation import calculate

    return calculate


class InvoiceBackend(BaseTaskBackend):
    supports_get_result = True

    def validate_task(self, task):
        super().validate_task(task)
        if (
            self.alias != "invoices" or task.backend != self.alias
            or task.queue_name != DEFAULT_TASK_QUEUE_NAME or task.takes_context
            or task.func is not reviewed_function()
        ):
            raise InvalidTask("Only the reviewed invoice calculation is supported.")

    def enqueue(self, task, args, kwargs):
        self.validate_task(task)
        if self.options.get("APPROVE_DEMO") is not True:
            raise PermissionDenied("This demo has no approval.")
        if connection.in_atomic_block:
            raise InvalidTask("Enqueue with transaction.on_commit().")
        try:
            matches = len(args) == 1 and not kwargs and jobs.encode(args[0]) == BATCH
        except (TypeError, ValueError):
            matches = False
        if not matches:
            raise InvalidTask("Pass the reviewed batch as the only positional argument.")
        queue = jobs.Jobs(self.options["DATABASE"])
        try:
            receipt = queue.submit(OWNER, KEY, json.loads(BATCH))
        except jobs.Conflict:
            raise InvalidTask("The request ID already belongs to different work.") from None
        return self._result(task, receipt)

    def get_result(self, result_id):
        if result_id != KEY:
            raise TaskResultDoesNotExist(result_id)
        receipt = jobs.Jobs(self.options["DATABASE"]).read(OWNER, KEY)
        if receipt is None:
            raise TaskResultDoesNotExist(result_id)
        from .tasks import match

        return self._result(match, receipt)

    def _result(self, task, receipt):
        if (
            receipt["revision"] != REVISION
            or receipt["inputSha256"] != hashlib.sha256(BATCH.encode()).hexdigest()
        ):
            raise TaskResultMismatch("The saved report is for different work.")
        done = receipt["state"] == "succeeded"
        result = TaskResult(
            task=task, id=receipt["id"], backend=self.alias,
            args=[json.loads(BATCH)], kwargs={},
            status=TaskResultStatus.SUCCESSFUL if done else TaskResultStatus.READY,
            enqueued_at=None, started_at=None, last_attempted_at=None, finished_at=None,
            errors=[], worker_ids=[],
        )
        if done:
            # Django 6.1.4's ImmediateBackend populates this frozen field the same way.
            object.__setattr__(result, "_return_value", receipt["result"])
        return result
