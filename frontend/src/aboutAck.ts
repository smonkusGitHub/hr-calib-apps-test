/**
 * Persistent acknowledgement that a manager has read the About leader guide.
 *
 * Bump ABOUT_GUIDE_VERSION when the guide changes enough that managers should
 * re-read. Future admin/configure can clear acknowledgements (or bump this
 * version server-side) so the gate reappears without asking every session.
 */

export const ABOUT_GUIDE_VERSION = "2026.1";

const STORAGE_KEY = "cpaCalibration.aboutAck";

export type AboutAckRecord = {
  version: string;
  acknowledgedAt: string;
};

function canUseStorage(): boolean {
  return typeof window !== "undefined" && typeof window.localStorage !== "undefined";
}

export function isWorkView(view: string): boolean {
  return view === "matrix" || view === "compare" || view === "curve" || view === "dashboard";
}

export function readAboutAck(version: string = ABOUT_GUIDE_VERSION): boolean {
  if (!canUseStorage()) return false;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return false;
    const parsed = JSON.parse(raw) as AboutAckRecord;
    return parsed?.version === version && Boolean(parsed.acknowledgedAt);
  } catch {
    return false;
  }
}

export function writeAboutAck(version: string = ABOUT_GUIDE_VERSION): AboutAckRecord {
  const record: AboutAckRecord = {
    version,
    acknowledgedAt: new Date().toISOString(),
  };
  if (canUseStorage()) {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(record));
  }
  return record;
}

/** Clear acknowledgement so the gate shows again (admin reset / guide refresh). */
export function clearAboutAck(): void {
  if (!canUseStorage()) return;
  window.localStorage.removeItem(STORAGE_KEY);
}
