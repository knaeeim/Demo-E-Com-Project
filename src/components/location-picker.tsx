"use client";

import { useApi } from "@/lib/client";
import { Select } from "./ui";
import { useUser } from "./user-context";

type Location = { id: string; name: string; type: "WAREHOUSE" | "OUTLET" };

export function useLocations() {
  return useApi<{ locations: Location[] }>("/api/locations").data?.locations ?? [];
}

/**
 * Owner picks a location; a manager just sees their own (the API pins them to it anyway).
 * `allowAll` adds an "All locations" option (value "").
 */
export function LocationPicker({ value, onChange, outletsOnly, allowAll }: { value: string; onChange: (id: string) => void; outletsOnly?: boolean; allowAll?: boolean }) {
  const user = useUser();
  const locations = useLocations().filter((l) => !outletsOnly || l.type === "OUTLET");
  if (user.role !== "OWNER") return null;
  return (
    <Select aria-label="Location" value={value} onChange={(e) => onChange(e.target.value)} className="w-52">
      {allowAll ? <option value="">All locations</option> : <option value="" disabled>Choose an outlet</option>}
      {locations.map((l) => (
        <option key={l.id} value={l.id}>
          {l.name}
        </option>
      ))}
    </Select>
  );
}
