<script>
  let { data, form } = $props();
</script>

<svelte:head><title>Local invoice report</title></svelte:head>

<main>
  <h1>Local invoice report</h1>
  {#if data.worker === "missing"}
    <p>Already saved a request? Restore the original worker and queue. Do not start over.</p>
    <p>First visit? From the app directory in Bash or Zsh, create the sample next to the app.
      This downloads a package from npm. Use a private folder and Node 24.24+ on 24.x.</p>
    <pre>(cd .. &amp;&amp; npx --workspaces=false --ignore-scripts @primitivesystemsdev/first-worker@0.28.0 --init --example)</pre>
    <p>Review <code>../invoice-worker/report.mts</code> and <code>../invoice-worker/first-job/job.json</code>, then reload.</p>
  {:else if data.worker === "incompatible"}
    <p>Check the existing <code>../invoice-worker</code>. Keep its files and queue intact.</p>
  {:else}
    <p>Save three sample invoices for 50, 75 and 125 cents. You can close the app after saving.</p>
    <form method="POST" action="?/save"><button>Save request</button></form>
    <p>Run this from the app directory, even if the dev server has stopped.</p>
    <pre>node ../invoice-worker/first-job/worker.mjs work-next --id svelte-demo-1</pre>
    <form method="POST" action="?/check"><button>Check result</button></form>
    <p role="status">{form?.message ?? "Checking never submits a job."}</p>
  {/if}
</main>

<style>
  main { max-width: 42rem; margin: 8vh auto; padding: 1rem; font: 1rem/1.55 system-ui; }
  button { font: inherit; padding: .4rem .9rem; cursor: pointer; }
  pre { padding: .75rem; white-space: pre-wrap; overflow-wrap: anywhere; background: #eee; color: #222; }
</style>
