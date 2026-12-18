import { redirect } from "next/navigation";
import { Sidebar } from "@/components/sidebar";
import { UserProvider } from "@/components/user-context";
import { getUser } from "@/lib/auth";

// Every page inside (app) needs a signed-in user. The APIs check again on their own; this is for navigation.
export default async function AppLayout({ children }: LayoutProps<"/">) {
  const user = await getUser();
  if (!user) redirect("/login");
  const current = { id: user.id, name: user.name, role: user.role, locationId: user.locationId, location: user.location };
  return (
    <UserProvider value={current}>
      <div className="flex min-h-screen">
        <Sidebar user={current} />
        <main className="min-w-0 flex-1 px-8 py-8">
          <div className="mx-auto max-w-[1440px]">{children}</div>
        </main>
      </div>
    </UserProvider>
  );
}
