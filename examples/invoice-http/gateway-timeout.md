# Did my Node app save the job before the 504 Gateway Timeout?

If NGINX returns a 504 while your app is saving a job, the caller cannot tell
whether the save happened. Giving the retry a new ID can start a second job.
Looking up the old ID can show someone an earlier result.

## Try both outcomes locally

From the examples checkout, use macOS or Linux with Node 24.24.0+ on 24.x
or 26.15.1+ on 26.x.

```sh
node --test examples/invoice-http/gateway.test.mjs
```

The [test gateway](gateway.test.mjs) sends real HTTP over private UNIX sockets
to the [Node app](server.mjs). It injects a 504 at two exact points. First it
stops before forwarding the POST. Then it waits for the app to save the retry
and hides the 202. This exercise uses no NGINX process, TCP port or account.

Expect one passing test. A separate worker finishes one invoice for 250 cents.
Another account cannot read it. The test then tries 7 cents under the same ID.
That POST times out before reaching the app. A guessed GET still returns 250.
Replaying the 7-cent POST returns 409 and leaves the first result intact.

## Try a real NGINX timeout

The [NGINX example](nginx.mjs) saves an invoice and holds back the response
headers. NGINX waits ten seconds and returns 504. At that point, the app has
one pending job. How do you know which invoice it saved?

Use a trusted NGINX executable and the same checkout and Node versions as
above. We tested NGINX 1.31.11 on macOS. Review the script first. From the
repository root in Bash or Zsh, run it as an ordinary user.

```sh
node examples/invoice-http/nginx.mjs "$(command -v nginx)"
```

If NGINX is outside your PATH, supply its absolute path instead. The script
starts its own foreground process with a temporary configuration. It uses
private UNIX sockets, opens no TCP port and removes its temporary files on
normal exit. Leave any existing NGINX service alone.

Watch for the upstream timeout in the log, then the same POST returning 202.
Only then does a worker finish the 250-cent invoice. A different amount
under the same ID gets 409. GET still returns 250 and the next pickup is idle.

The ten seconds are a [proxy read timeout](https://nginx.org/en/docs/http/ngx_http_proxy_module.html#proxy_read_timeout).
They limit how long NGINX waits between upstream reads. The worker has its
own time limit. The delay here is deliberate, so the example tells you
nothing about normal processing speed.

To test a failure after a worker writes its output, [try the hosted CSV
example](../../docs/hosted-export.md#verify-the-retry-with-the-published-cli).
That separate exercise uses shared capacity and requires approval.

## Recover the request

1. Before sending, keep the invoice ID and original JSON bytes with the request.
2. After a 504, repeat that POST under the same signed-in account. A 503 from
   this app also leaves the save unconfirmed. Leave time between attempts and
   stop at your retry limit. A different account or ID can start another job.
3. Stop on 409. Only follow the status URL after a 202 with the expected path
   in both `Location` and `statusUrl`. Even a finished invoice returns 202 on replay.
4. On GET, 202 means pending and 200 carries the result. A 503 means unknown.
   The test deliberately makes two premature reads to show why they cannot
   confirm which input was saved.

## Would a worker help?

Check where the delay occurs. A gateway can stop waiting for the app before
the app finishes reading the request or saving it. A worker cannot shorten
that part. Move a slow calculation behind the 202 if the caller can come back
later. [Set the worker's time limit separately](../../docs/first-worker.md#run-a-15-minute-calculation). The test's time limits only
guard against a hung test.

Keep a sum this small inline. For longer work, [connect the handler](README.md#use-it-in-an-existing-node-server)
to server-side authentication. The app and worker share a private persistent
disk. A saved request prevents a duplicate queue entry. Retried work can
still repeat external effects such as sending email.

Using Apollo Client? [Recover a GraphQL mutation after a 504](../graphql-cut-plan/README.md)
walks through a disconnect during the retry and an HTTP 200 with a GraphQL error.
