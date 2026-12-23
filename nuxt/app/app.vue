<template>
  <main>
    <h1>Feed price audit API</h1>
    <p>The local test starts this server and a simulated job service.</p>
    <ol>
      <li><code>POST /api/session</code> starts a synthetic session.</li>
      <li><code>POST /api/audits</code> submits or recovers its saved snapshot.</li>
      <li><code>GET /api/audits/:id</code> checks the saved receipt for this session.</li>
    </ol>
  </main>
</template>
