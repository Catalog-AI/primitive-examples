CREATE TABLE invoice_reports (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    owner_key text NOT NULL,
    request_id text NOT NULL,
    revision text NOT NULL,
    payload text NOT NULL,
    result text,
    UNIQUE (owner_key, request_id)
);

CREATE INDEX invoice_reports_ready ON invoice_reports (revision, id)
    WHERE result IS NULL;
