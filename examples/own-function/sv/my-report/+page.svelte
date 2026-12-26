<script>
  let { data, form } = $props();
</script>

<svelte:head><title>My local report</title></svelte:head>

<main>
  <h1>My local report</h1>
  <p>Request <code>{data.id}</code> uses the reviewed <code>../my-report/sample.json</code>.</p>
  <p>Already tried saving? Check the result. Checking never submits work.</p>
  <form method="POST" action="?/check"><button>Check result</button></form>
  <p role="status">{form?.message ?? "Ready to check."}</p>
  <form method="POST" action="?/save"><button>Save request</button></form>
</main>
