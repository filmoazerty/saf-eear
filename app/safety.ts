export type Contact = { id: string; name: string; phone: string };
export type Coordinates = { latitude: number; longitude: number };

export function parseContacts(raw: string | null): Contact[] {
  if (!raw) return [];
  try {
    const value: unknown = JSON.parse(raw);
    if (!Array.isArray(value)) return [];
    return value.filter((item): item is Contact => Boolean(item && typeof item === "object" && typeof item.id === "string" && typeof item.name === "string" && item.name.trim() && typeof item.phone === "string" && isValidPhone(item.phone)));
  } catch {
    return [];
  }
}

export function parseClickTarget(raw: string | null): number {
  const value = Number(raw);
  return Number.isInteger(value) && value >= 1 && value <= 8 ? value : 3;
}

export function parseClickDelay(raw: string | null): number {
  const value = Number(raw);
  return value === 1000 || value === 1600 || value === 2500 ? value : 1600;
}

export function isValidPhone(value: string): boolean {
  const phone = value.trim();
  return /^\+?[\d\s()-]+$/.test(phone) && (phone.match(/\d/g)?.length ?? 0) >= 6;
}

export function normalizePhone(value: string): string {
  return value.replace(/[\s()-]/g, "");
}

export function mapLink(position: Coordinates | null): string | null {
  if (!position || !Number.isFinite(position.latitude) || !Number.isFinite(position.longitude) || Math.abs(position.latitude) > 90 || Math.abs(position.longitude) > 180) return null;
  return `https://maps.google.com/?q=${position.latitude},${position.longitude}`;
}

export function createSOSMessage(message: string, position: Coordinates | null): string {
  const link = mapLink(position);
  return `${message}${link ? ` ${link}` : " (position indisponible)"}`;
}
