// @vitest-environment jsdom
import { StrictMode } from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ReportDownload } from "./ReportDownload";

const read = vi.fn<(exportId: string, init: RequestInit) => Promise<Response>>();
const liveUrls = new Set<string>();
let created = 0;

const csv = () => new Response("position,stock\n0,300\n", {
  headers: { "Content-Type": "text/csv; charset=utf-8" },
});
const view = (viewerKey: string | null = "user-a", exportId = "export-1") => (
  <StrictMode><ReportDownload read={read} viewerKey={viewerKey} exportId={exportId} /></StrictMode>
);
const clickCheck = () => fireEvent.click(screen.getByRole("button", { name: "Check report" }));

const changes = [
  { change: "user", viewerKey: "user-b", exportId: "export-1", message: "" },
  { change: "report", viewerKey: "user-a", exportId: "export-2", message: "" },
  { change: "sign-out", viewerKey: null, exportId: "export-1", message: "Sign in to check your report." },
];

beforeEach(() => {
  read.mockReset();
  liveUrls.clear();
  created = 0;
  vi.stubGlobal("URL", class extends URL {
    static createObjectURL() {
      const url = `blob:test-${++created}`;
      liveUrls.add(url);
      return url;
    }
    static revokeObjectURL(url: string) { liveUrls.delete(url); }
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("downloads only after a click and revokes the URL on unmount", async () => {
  read.mockResolvedValue(csv());
  const { unmount } = render(view());
  expect(read).not.toHaveBeenCalled();

  clickCheck();
  const link = await screen.findByRole("link", { name: "Download CSV" });
  expect(read).toHaveBeenCalledTimes(1);
  expect(read).toHaveBeenCalledWith("export-1", expect.objectContaining({ method: "GET" }));
  expect(link.getAttribute("download")).toBe("inventory.csv");
  expect([...liveUrls]).toEqual([link.getAttribute("href")]);

  unmount();
  expect(liveUrls.size).toBe(0);
});

it.each(changes)("drops an in-flight result on $change change", async ({ viewerKey, exportId, message }) => {
  let respond!: (response: Response) => void;
  const pending = new Promise<Response>(resolve => { respond = resolve; });
  read.mockReturnValue(pending);
  const { rerender } = render(view());
  clickCheck();
  rerender(view(viewerKey, exportId));
  expect(read.mock.lastCall?.[1].signal?.aborted).toBe(true);

  await act(async () => {
    respond(csv());
    await pending;
  });
  expect(screen.getByRole("status").textContent).toBe(message);
  expect(screen.queryByRole("link")).toBeNull();
  expect(created).toBe(0);
  expect(read).toHaveBeenCalledTimes(1);
});

it.each(changes)("removes a ready result on $change change", async ({ viewerKey, exportId, message }) => {
  read.mockResolvedValue(csv());
  const { rerender } = render(view());
  clickCheck();
  await screen.findByRole("link");

  rerender(view(viewerKey, exportId));
  expect(screen.queryByRole("link")).toBeNull();
  expect(screen.getByRole("status").textContent).toBe(message);
  expect(liveUrls.size).toBe(0);
  expect(read).toHaveBeenCalledTimes(1);
});

it("shows review on 409 without retrying", async () => {
  read.mockResolvedValue(new Response(null, { status: 409 }));
  render(view());
  clickCheck();
  await screen.findByText(/needs review/);
  expect(read).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole("link")).toBeNull();
});

it("doesn't start a request without a viewer or export", () => {
  const { rerender } = render(view(null));
  clickCheck();
  rerender(view("user-a", ""));
  clickCheck();
  expect(read).not.toHaveBeenCalled();
});

it("lets the user check a pending export again without sending two overlapping reads", async () => {
  let finish!: () => void;
  const pending = new Promise<Response>(resolve => {
    finish = () => resolve(new Response(null, { status: 202 }));
  });
  read.mockReturnValueOnce(pending).mockResolvedValueOnce(csv());
  render(view());
  clickCheck();
  clickCheck();
  expect(read).toHaveBeenCalledTimes(1);
  await act(async () => {
    finish();
    await pending;
  });
  expect(screen.getByRole("status").textContent).toContain("Check again later");
  expect(screen.queryByRole("link")).toBeNull();
  clickCheck();
  await screen.findByRole("link");
  expect(read.mock.calls.map(([id, init]) => [id, init.method])).toEqual([
    ["export-1", "GET"], ["export-1", "GET"],
  ]);
});

it("stops a slow check without cancelling or submitting work", async () => {
  let finish!: (reply: Response) => void;
  const slow = new Promise<Response>(resolve => { finish = resolve; });
  read.mockReturnValueOnce(slow);
  render(view());
  clickCheck();
  fireEvent.click(screen.getByRole("button", { name: "Stop checking" }));
  expect(read.mock.calls[0][1].signal?.aborted).toBe(true);
  await act(async () => {
    finish(csv());
    await slow;
  });
  expect(read).toHaveBeenCalledTimes(1);
  expect(read.mock.calls[0][1].method).toBe("GET");
  expect(screen.getByRole("status").textContent).toBe("");
  expect(screen.queryByRole("link")).toBeNull();
  expect(created).toBe(0);
});
