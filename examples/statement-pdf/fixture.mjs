// One synthetic account, one report recipient and fifty sites.
const sites = Array.from({ length: 50 }, (_, i) => ({
  code: "WHX-" + String(i + 1).padStart(3, "0"),
  received: i === 49 ? 99999 : 440 + i * 53,
  picked: i === 49 ? 99999 : 1240 + i * 79,
  returns: i === 49 ? 99999 : i * 3,
}));
export const snapshot = { month: "2026-11", account: "AC-00102", sites };
