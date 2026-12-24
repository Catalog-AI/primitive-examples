import { isAxiosError } from "axios"
import { useState } from "react"

import { ReportsService } from "@/client"

const path = { key: "march" }
const body = { invoices: [50, 75], payment: 125 }
const revision =
  "c30f883cd0d825adebbfa73f635be3e89ac3d5fa3bfb42c727e70d6f8bd30407"
const inputSha256 =
  "db9a9e44052b8ed579e7166d357fa98fde984fea07fc7d48c1010d4ba6d49879"

export default function MarchReport() {
  const [phase, setPhase] = useState<"start" | "ready" | "busy" | "check">(
    "start",
  )
  const [message, setMessage] = useState("Check for a saved report first.")

  async function run(action: "submit" | "read") {
    let next: "ready" | "check" = "check"
    setPhase("busy")
    setMessage("Waiting for the API…")
    try {
      const { data } =
        action === "submit"
          ? await ReportsService.submit({ path, body })
          : await ReportsService.read({ path })

      if (
        data.id !== path.key ||
        data.revision !== revision ||
        data.inputSha256 !== inputSha256
      ) {
        setMessage("Receipt mismatch. Stop and review the original request.")
      } else if (data.state === "pending") {
        setMessage("Pending. Check again after the worker runs.")
      } else if (data.state === "succeeded" && data.result.minimumInvoices === 2) {
        setMessage("Matched 125 cents with 2 invoices.")
      } else {
        setMessage("Unexpected result. Stop and review the report.")
      }
    } catch (error) {
      const response = isAxiosError(error) ? error.response : undefined
      const status = response?.status
      if (
        action === "read" &&
        (phase === "start" || phase === "ready") &&
        status === 404 &&
        response?.headers["cache-control"] === "no-store"
      ) {
        next = "ready"
        setMessage(
          "No receipt for this user. Submit only for an approved first attempt. If a reply was lost, stop and check the user and queue.",
        )
      } else if (status === 401 || status === 403) {
        setMessage(
          action === "read"
            ? "Check your sign-in and report access."
            : "Check your sign-in and the operator’s approval.",
        )
      } else if (status === 404 || status === 409) {
        setMessage("Check the signed-in owner, original queue and request ID.")
      } else {
        setMessage("Outcome unknown. Check the receipt when the API is back.")
      }
    } finally {
      setPhase(next)
    }
  }

  return (
    <section className="mt-4 space-y-2">
      <h2>March invoice match</h2>
      <p>Match 125 cents against invoices of 50 and 75 cents.</p>
      <button
        type="button"
        className="mr-4 underline disabled:opacity-50"
        disabled={phase === "busy"}
        onClick={() => run("read")}
      >
        Check receipt
      </button>
      <button
        type="button"
        className="underline disabled:opacity-50"
        disabled={phase !== "ready"}
        onClick={() => run("submit")}
      >
        Submit approved report
      </button>
      <p role="status">{message}</p>
    </section>
  )
}
