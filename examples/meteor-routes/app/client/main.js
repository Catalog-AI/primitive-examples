import { Meteor } from "meteor/meteor";

Meteor.startup(() => {
  const buttons = [...document.querySelectorAll("button[data-count]")];
  const summary = document.querySelector("#summary");
  const detail = document.querySelector("#detail");

  for (const button of buttons) {
    const count = Number(button.dataset.count);
    const plan = button.hasAttribute("data-plan");
    button.addEventListener("click", async () => {
      for (const item of buttons) item.disabled = true;
      summary.textContent = (plan ? "Planning " : "Checking ") + count + " stops…";
      detail.textContent = "Waiting for the Meteor server.";
      try {
        const reply = await Meteor.callAsync(plan ? "routes.plan" : "routes.check", count);
        if (reply.status === "pending") {
          summary.textContent = count + " stops · saved";
          detail.textContent = "Start the worker if it is stopped. Then check this route.";
          return;
        }
        const { original, blocks, order } = reply.trip;
        summary.textContent = count + " stops · " + blocks + " blocks instead of " + original;
        detail.textContent = order.join(" → ");
      } catch (error) {
        summary.textContent = "Route unavailable";
        detail.textContent = error.reason || "Check this route when the server is back.";
      } finally {
        for (const item of buttons) item.disabled = false;
      }
    });
  }
});
