import React from "react";
export function PrivacyNotice() {
  return (
    <section className="panel">
      <h2>Local research platform privacy notice</h2>
      <p>
        ChainMed stores account names, email addresses, password hashes,
        sessions, optional photos, care-incident reports and contact details,
        operational updates and audit evidence to coordinate care and
        demonstrate accountability.
      </p>
      <p>
        Community members see their reports; care staff see assigned reports.
        System administrators manage operations and access. Administrators and
        auditors can inspect audit evidence, findings and current actor display
        names. Auditors decide investigation closure.
      </p>
      <p>
        The blockchain registry stores encoded audit-event IDs, SHA-256 digests
        and timestamps; anchoring events identify the writer address. Readable
        care descriptions, contact details, photos and passwords are not stored
        on-chain.
      </p>
      <p>
        This local application has no automatic retention expiry or user-facing
        account/evidence deletion workflow. Data remains in the local database,
        photo storage, backups and persistent blockchain until the local
        operator manages it. Replaced photos are retained on local disk and are
        no longer served by the application. Blockchain commitments are
        append-only. No legal-compliance claim is made.
      </p>
      <p>
        Use fictional information for the university demonstration. This
        platform does not dispatch emergency services.
      </p>
    </section>
  );
}
