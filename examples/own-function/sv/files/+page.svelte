<script>
  let { form } = $props();
</script>

<svelte:head><title>Local invoice report</title></svelte:head>

<main>
  <h1>Local invoice report</h1>
  <p>Save three sample invoices for 50, 75 and 125 cents. You can close the app after saving.</p>
  <form method="POST" action="?/save"><button>Save request</button></form>
  <p>Run this from the app directory, even if the dev server has stopped.</p>
  <pre>node ../invoice-worker/first-job/worker.mjs work-next --id svelte-demo-1</pre>
  <form method="POST" action="?/check"><button>Check result</button></form>
  <p role="status">{form?.message ?? "Checking never submits a job."}</p>
</main>

<style>
  main { max-width: 42rem; margin: 8vh auto; padding: 1rem; font: 1rem/1.55 system-ui; }
  button { font: inherit; padding: .4rem .9rem; cursor: pointer; }
  pre { padding: .75rem; white-space: pre-wrap; overflow-wrap: anywhere; background: #eee; color: #222; }
</style>
