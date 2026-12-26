import { useEffect, useState } from "react";
import { Button, Text, View } from "react-native";

const messages = {
  checking: "Checking the saved request…",
  saving: "Saving November’s request…",
  empty: "No local queue yet. Save a request to start.",
  pending: "Saved. Close this tab, enter npm run work:november in the project folder, then reopen this page.",
  setup: "In another terminal in this project, enter npm run setup:worker once. Then choose Check saved request.",
  disabled: "Start the local preview with npm run web in the project folder.",
  unknown: "Couldn’t confirm the request. Check the same export again.",
};

async function getReport(save = false) {
  try {
    const response = await fetch("/report", save
      ? { method: "POST", headers: { "x-save-export": "november" } }
      : { method: "GET" });
    return await response.json();
  } catch {
    return { status: "unknown" };
  }
}

export default function ExportScreen() {
  const [report, setReport] = useState({ status: "checking" });

  useEffect(() => {
    let active = true;
    getReport().then(result => {
      if (active) setReport(result);
    });
    return () => { active = false; };
  }, []);

  async function refresh(save) {
    setReport({ status: save ? "saving" : "checking" });
    setReport(await getReport(save));
  }

  const busy = report.status === "checking" || report.status === "saving";
  return (
    <View style={{ flex: 1, justifyContent: "center", padding: 24, gap: 16 }}>
      <Text accessibilityRole="header" style={{ fontSize: 24 }}>November CSV</Text>
      <Text accessibilityLiveRegion="polite">
        {report.status === "succeeded"
          ? `Ready. The worker saved ${report.rows} rows.`
          : messages[report.status] ?? messages.unknown}
      </Text>
      <Button title="Save request" disabled={report.status !== "empty"} onPress={() => refresh(true)} />
      <Button title="Check saved request" disabled={busy} onPress={() => refresh(false)} />
    </View>
  );
}
