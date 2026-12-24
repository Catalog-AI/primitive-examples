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
  const [phase, setPhase] = useState<"new" | "busy" | "check">("new")
  const [message, setMessage] = useState("Already submitted? Check the receipt.")

  async function run(action: "submit" | "read") {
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
      const status = isAxiosError(error) && error.response?.status
      if (status === 401 || status === 403) {
        setMessage("Check your sign-in and the operator’s approval.")
      } else if (status === 404 || status === 409) {
        setMessage("Check the signed-in owner, original queue and request ID.")
      } else {
        setMessage("Outcome unknown. Check the receipt when the API is back.")
      }
    } finally {
      setPhase("check")
    }
  }

  return (
    <section className="mt-4 space-y-2">
      <h2>March invoice match</h2>
      <p>Match 125 cents against invoices of 50 and 75 cents.</p>
      <button
        type="button"
        className="mr-4 underline disabled:opacity-50"
        disabled={phase !== "new"}
        onClick={() => run("submit")}
      >
        Submit approved report
      </button>
      <button
        type="button"
        className="underline disabled:opacity-50"
        disabled={phase === "busy"}
        onClick={() => run("read")}
      >
        Check receipt
      </button>
      <p role="status">{message}</p>
    </section>
  )
}
