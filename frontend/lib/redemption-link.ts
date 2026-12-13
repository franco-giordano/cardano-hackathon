const redemptionPrefix = "/comercio/canje/";
const draftId = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

export function redemptionPath(id: string): string {
  return redemptionPrefix + id;
}

export function scannedRedemptionPath(text: string, origin: string): string | null {
  const url = URL.canParse(text) ? new URL(text) : null;
  if (!url || url.origin !== origin || !url.pathname.startsWith(redemptionPrefix)) return null;
  const id = url.pathname.slice(redemptionPrefix.length);
  return draftId.test(id) ? redemptionPath(id) : null;
}
