CREATE TABLE invoice_report_approvals (
    owner_id uuid NOT NULL REFERENCES "user" (id) ON DELETE CASCADE,
    request_id text NOT NULL,
    revision text NOT NULL,
    batch jsonb NOT NULL,
    revoked_at timestamptz,
    PRIMARY KEY (owner_id, request_id)
);
