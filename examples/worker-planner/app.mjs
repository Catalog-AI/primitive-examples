import { App } from "@modelcontextprotocol/ext-apps";
import { readPlan } from "./schemas.mjs";
import { createView } from "./view.mjs";

const app = new App({ name: "primitive-worker-planner", version: "1.0.0" }, {});
const view = createView(document);

function setTheme(context) {
  if (context?.theme === "light" || context?.theme === "dark") {
    document.documentElement.dataset.theme = context.theme;
  }
}

app.onhostcontextchanged = setTheme;
app.ontoolinput = () => view.clear("Comparing worker counts…");
app.ontoolcancelled = () => view.clear("Comparison cancelled.");
app.ontoolresult = response => {
  const result = !response.isError && readPlan(response.structuredContent);
  if (result) view.show(result);
  else view.clear("No comparison available. Check the tool response.");
};

app.connect().then(() => setTheme(app.getHostContext())).catch(() => {
  view.clear("Couldn’t open the chart. See the tool’s text response.");
});
