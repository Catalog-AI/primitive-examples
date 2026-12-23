import { useState } from "react";
import { Form, useLocation, useNavigation } from "react-router";
import type { Route } from "./+types/palette";

export { action, headers, loader } from "./palette.server";

const sample = "#201844 #fa653c #f4c154 #f7f3e4 #008764 #9da6ee";

function Strip({ colors }: { colors: string[] }) {
  return (
    <div className="strip" aria-hidden="true">
      {colors.map((background, i) => <span key={i} style={{ background }} />)}
    </div>
  );
}

export default function Palette({ loaderData, actionData }: Route.ComponentProps) {
  const retry = actionData && "input" in actionData ? actionData.input : undefined;
  const [input, setInput] = useState(typeof retry === "string" ? retry : sample);
  const { search } = useLocation();
  const busy = useNavigation().state !== "idle";

  if (loaderData.status === "form") {
    const preview = input.split(/\s+/).filter(c => /^#[0-9a-f]{6}$/i.test(c)).slice(0, 24);
    return (
      <>
        <h1>Check your palette</h1>
        <p>Test every text and background pair. For each one below 4.5:1, find a new text color with the smallest RGB change.</p>
        <Strip colors={preview} />
        <Form method="post">
          <label htmlFor="colors">Paste 2 to 24 unique hex colors, separated by spaces or new lines.</label>
          <textarea name="colors" id="colors" maxLength={256} value={input}
            onChange={e => setInput(e.target.value)} rows={3} spellCheck={false} required />
          {actionData && <p role="alert">{actionData.error}</p>}
          <button disabled={busy}>{busy ? "Saving…" : "Queue report"}</button>
        </Form>
      </>
    );
  }

  if (loaderData.status === "unavailable") {
    return (
      <>
        <h1>Report unavailable</h1>
        <p>Reopen this link in the original browser. If the worker files are busy, try again later.</p>
        <a href="/">Check another palette</a>
      </>
    );
  }

  if (loaderData.status === "pending") {
    return (
      <>
        <h1>Report queued</h1>
        <p>Bookmark this page. You can close the tab while the worker runs.</p>
        <p>Run <code>npm run work</code> in another terminal in the project folder. Each run picks up one waiting report.</p>
        <a href={search}>Check status</a>
      </>
    );
  }

  const { colors, changes } = loaderData.report;
  const total = colors.length * (colors.length - 1);
  return (
    <>
      <a href="/">Check another palette</a>
      <h1>Contrast report</h1>
      <Strip colors={colors} />
      <p>{total - changes.length} of {total} text and background pairs meet 4.5:1.</p>
      {changes.length > 0 && (
        <table>
          <caption>Suggested text changes for the other pairs</caption>
          <thead>
            <tr><th>Text</th><th>Surface</th><th>Ratio</th><th>New text</th><th>Preview</th></tr>
          </thead>
          <tbody>
            {changes.map(({ paper, text, before, replacement }) => (
              <tr key={paper + text}>
                <td>{text}</td><td>{paper}</td><td>{Math.floor(before * 100) / 100}:1</td>
                <td>{replacement}</td>
                <td style={{ background: paper, color: replacement }}>Aa</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}
