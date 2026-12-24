from django.tasks import task

from .backend import reviewed_function

# The standard-library worker calls this same function on the saved batch.
match = task(reviewed_function(), backend="invoices")
