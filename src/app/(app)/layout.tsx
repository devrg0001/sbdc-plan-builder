import { getSessionUser } from "@/lib/dal";
import { Disclaimer } from "@/components/ui";
import { AppHeader } from "@/components/app-header";

export default async function AppLayout({ children }: LayoutProps<"/">) {
  const user = await getSessionUser();
  return (
    <div className="bg-grain flex min-h-full flex-1 flex-col">
      <AppHeader user={user} />
      <main className="animate-rise mx-auto w-full max-w-6xl flex-1 px-6 py-10">{children}</main>
      <footer className="mx-auto w-full max-w-6xl px-6 pb-8"><Disclaimer className="border-t border-line pt-5" /></footer>
    </div>
  );
}
