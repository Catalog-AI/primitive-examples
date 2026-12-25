import { useLayoutEffect, useRef, useState } from "react";
import { createReportReader, type ReportState } from "./report-reader";

type Props = {
  read: (exportId: string, init: RequestInit) => Promise<Response>;
  viewerKey: string | null;
  exportId: string;
};

const messages: Record<ReportState["kind"], string> = {
  idle: "",
  checking: "Checking your report…",
  pending: "Your report isn't ready yet. Check again later.",
  "sign-in": "Sign in to check your report.",
  unavailable: "This report isn't available.",
  review: "This report needs review before it can be downloaded.",
  expired: "This report has expired.",
  unconfirmed: "We couldn't confirm your report. Check again later.",
  ready: "Your report is ready.",
};

export function ReportDownload(props: Props) {
  // A new viewer or report mounts a fresh instance, so an earlier result can't render.
  return <ReportCheck key={JSON.stringify([props.viewerKey, props.exportId])} {...props} />;
}

function ReportCheck({ read, viewerKey, exportId }: Props) {
  const [state, setState] = useState<ReportState>({ kind: "idle" });
  const reader = useRef<ReturnType<typeof createReportReader> | null>(null);

  useLayoutEffect(() => () => reader.current?.reset(), []);

  function check() {
    reader.current?.reset();
    // Created per click to use the latest adapter, even if its identity changes on every render.
    reader.current = createReportReader(read, setState);
    void reader.current.check(exportId);
  }

  return (
    <div>
      <button type="button" disabled={!viewerKey || !exportId || state.kind === "checking"} onClick={check}>
        Check report
      </button>
      {state.kind === "checking" && (
        <button type="button" onClick={() => reader.current?.reset()}>Stop checking</button>
      )}
      <p role="status">{messages[!viewerKey ? "sign-in" : !exportId ? "unavailable" : state.kind]}</p>
      {state.kind === "ready" && <DownloadLink csv={state.csv} />}
    </div>
  );
}

function DownloadLink({ csv }: { csv: Blob }) {
  const link = useRef<HTMLAnchorElement>(null);
  useLayoutEffect(() => {
    const anchor = link.current;
    if (!anchor) return;
    const url = URL.createObjectURL(csv);
    anchor.href = url;
    return () => {
      anchor.removeAttribute("href");
      URL.revokeObjectURL(url);
    };
  }, [csv]);

  return <a ref={link} download="inventory.csv">Download CSV</a>;
}
