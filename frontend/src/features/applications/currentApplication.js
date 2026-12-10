/** The application that matters most now: one under review first, then one to correct, then the newest. */
export function pickCurrentApplication(applications = []) {
  const byNewest = [...applications].sort((a, b) => String(b.submitted_at).localeCompare(String(a.submitted_at)));
  return (
    byNewest.find((a) => a.status === 'pending') ??
    byNewest.find((a) => a.status === 'correction_requested') ??
    byNewest[0] ??
    null
  );
}
