import { redirect } from "next/navigation";
import { getUser } from "@/lib/auth";

// Land each role on the screen they use most.
export default async function Home() {
  const user = await getUser();
  if (!user) redirect("/login");
  if (user.role === "OWNER") redirect("/dashboard");
  redirect(user.location?.type === "WAREHOUSE" ? "/transfers" : "/pos");
}
