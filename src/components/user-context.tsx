"use client";

import { createContext, useContext } from "react";

export type CurrentUser = {
  id: string;
  name: string;
  role: "OWNER" | "MANAGER";
  locationId: string | null;
  location: { name: string; type: "WAREHOUSE" | "OUTLET" } | null;
};

const Ctx = createContext<CurrentUser | null>(null);
export const UserProvider = Ctx.Provider;

export function useUser() {
  const u = useContext(Ctx);
  if (!u) throw new Error("useUser outside the app layout");
  return u;
}
