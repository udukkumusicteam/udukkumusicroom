export type PortalRecord = {
  id: string;
  createdAt: string;
  fields: Record<string, string>;
};

export type PortalData = Record<string, PortalRecord[]>;

export const PORTAL_STORAGE_KEY = 'udukku-portal-demo-v1';

export const emptyPortalData: PortalData = {
  Participants: [], Batches: [], Sessions: [], Attendance: [], Cashback: [],
  Payments: [], Community: [], Analytics: [], Settings: [],
};

export function readPortalData(): PortalData {
  if (typeof window === 'undefined') return emptyPortalData;
  try {
    const raw = window.localStorage.getItem(PORTAL_STORAGE_KEY);
    if (!raw) return emptyPortalData;
    const parsed = JSON.parse(raw) as Partial<PortalData>;
    return Object.fromEntries(Object.keys(emptyPortalData).map(key => [key, Array.isArray(parsed[key]) ? parsed[key] : []])) as PortalData;
  } catch {
    return emptyPortalData;
  }
}

export function writePortalData(data: PortalData): void {
  window.localStorage.setItem(PORTAL_STORAGE_KEY, JSON.stringify(data));
}
