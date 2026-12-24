# Queue and reopen an approved invoice match in Django admin

Already have a staff approval screen? Add two actions to the existing
`ModelAdmin`. The first schedules the approved calculation after commit.
The second reads its Django Tasks result, including after a restart.
Neither action changes your business records.

Use Django 6.1.4, the default database and standard model permissions.
Follow the [existing project setup](README.md#connect-an-existing-development-project)
through the `TASKS` setting. Use a **fresh**, dedicated queue. Skip the
example enqueue. Keep the backend's one synthetic request
and code revision. Only grant approval after checking that input.

## Connect one existing review

This example expects one immutable approved row with a unique
`reference` of `march-close`, a JSON `batch` of
`{"invoices": [50, 75], "payment": 125}` and two user references,
`owner` and `approved_by`. Both must be the designated reviewer.
Use a development copy. Never take approval or ownership from the action form.

In the project's settings, bind this queue to the existing test reviewer's
primary key. The value below is an example. Use the real Python type of
that test user's key. Keep this mapping stable for the life of the queue.

```python
TASKS["invoices"]["OPTIONS"]["REVIEWER_PK"] = 2
```

The backend's owner 1 is a local queue slot. It does not identify a Django
user. Keep the file private because direct file and CLI access bypass admin.
For custom object permissions, extend the permission check inside
`after_commit` before using these actions.

In your admin module import the actions and add them to the existing action
list. Keep your other actions and registration.

```python
from django.contrib import admin
from django_invoice.admin_report import queue_match, read_match


class InvoiceReviewAdmin(admin.ModelAdmin):
    actions = (queue_match, read_match)
```

1. As the approving staff member with change permission, select just that
   row and run **Queue my approved invoice match**. On commit the callback
   reloads the owner, approval and batch and checks change permission again.
2. Choose **Read my saved invoice match** on the same row. If you missed
   the first reply, use this action before considering another submission.
   Expect `READY`. A 404 means no saved match and a 503 means the receipt
   could not be verified. Check the original queue path in either case.
3. From the folder containing `manage.py`, run
   `python -EBS -m first_worker.app_jobs work "$queue"` with the same
   absolute file path on the fresh, dedicated queue. This runs the next
   pending job. If other requests are waiting, use the targeted
   `work_invoice` command described in the checkout's `request.md` instead.
4. Read again for `SUCCESSFUL` and `{"minimumInvoices": 2}`. Reading
   requires current view permission. Another staff account with identical
   model permissions still gets 403.
