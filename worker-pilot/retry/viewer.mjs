import { exportCsv, replayCrash } from "./retry.mjs";

const get = id => document.getElementById(id);
const toggle = get("toggle");
const download = get("download");
let step = 1;

function display() {
  for (const mode of ["same", "changed"]) {
    const { attempts, keys } = replayCrash(mode, step);
    const last = attempts.at(-1);
    const line = get(mode + "-attempt");
    line.textContent = step === 1 ? "First write committed. The worker exited with code 42." :
      last.inserted ? "Attempt 2 saved a second copy under a new ID." :
        "Attempt 2 found the original ID and skipped the write.";
    const count = get(mode + "-count");
    count.textContent = keys.length === 1 ? "1 record" : keys.length + " records";
    count.parentElement.classList.toggle("duplicate", keys.length > 1);
    get(mode + "-keys").replaceChildren(...keys.map(key => {
      const item = document.createElement("li");
      const code = document.createElement("code");
      code.textContent = key;
      item.append(code);
      return item;
    }));
  }
  toggle.textContent = step === 1 ? "Run both retries" : "Rewind to the crash";
  get("announcement").textContent = step === 1 ?
    "Paused at the crash. Each run has one saved record." :
    "Both retries finished. Same ID left one record. New ID left two.";
}

toggle.addEventListener("click", () => {
  step = step === 1 ? 2 : 1;
  display();
});
display();
get("walk").hidden = false;

function saveFile() {
  const link = document.createElement("a");
  let url;
  try {
    url = URL.createObjectURL(new Blob([exportCsv()], { type: "text/csv;charset=utf-8" }));
    link.download = "report-2026-11.csv";
    link.href = url;
    link.hidden = true;
    document.body.append(link);
    link.click();
    get("download-note").textContent = "Check your downloads for report-2026-11.csv.";
  } catch {
    get("download-note").textContent = "Couldn’t prepare a file here. Use the local worker below to check the same data.";
  } finally {
    link.remove();
    if (url) setTimeout(() => URL.revokeObjectURL(url), 10000);
  }
}

if (typeof URL.createObjectURL === "function" && typeof URL.revokeObjectURL === "function" &&
    typeof Blob === "function" && "download" in document.createElement("a")) {
  download.addEventListener("click", saveFile);
  download.hidden = false;
} else {
  get("download-note").textContent = "File downloads are unavailable here. You can check the same data with the local worker below.";
}
