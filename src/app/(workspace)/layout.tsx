import { getSessionUser } from "@/lib/dal";
import { AppHeader } from "@/components/app-header";

/** Full-bleed layout for the three-pane plan workspace. */
export default async function WorkspaceLayout({ children }: LayoutProps<"/">) {
  const user = await getSessionUser();
  return (
    <div className="flex h-screen flex-col overflow-hidden">
      <AppHeader user={user} wide />
      {children}
    </div>
  );
}
