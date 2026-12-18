import { HttpError } from "./http";

export type Actor = { role: "OWNER" | "MANAGER"; locationId: string | null };

/**
 * Which location a read applies to. A manager is pinned to their own location whatever the request asks for
 * (asking for another one is a 403, not silently ignored). The owner may pick any; undefined means "all".
 * Every API that reads per-location data goes through this, so the rule lives in one place.
 */
export function scopeLocation(actor: Actor, requested?: string | null): string | undefined {
  if (actor.role === "OWNER") return requested || undefined;
  if (requested && requested !== actor.locationId) throw new HttpError(403, "You can only access your own location");
  return actor.locationId!;
}

/** Same as scopeLocation, for actions that must happen at one location (a sale, a cash count): the owner has to name it. */
export function requireLocation(actor: Actor, requested?: string | null): string {
  const id = scopeLocation(actor, requested);
  if (!id) throw new HttpError(400, "locationId is required");
  return id;
}

export function requireOwner(actor: Actor) {
  if (actor.role !== "OWNER") throw new HttpError(403, "Only the owner can do this");
}
