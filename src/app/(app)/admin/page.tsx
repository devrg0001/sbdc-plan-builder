import { requireRole, listOrgUsers, recentAudit, getOrg } from "@/lib/dal";
import { Card, PageHeader, Badge } from "@/components/ui";
import { changeRole } from "./actions";

export default async function AdminPage() {
  const admin = await requireRole("ADMIN");
  const [org, users, log] = await Promise.all([getOrg(admin), listOrgUsers(admin), recentAudit(admin, 25)]);

  return (
    <>
      <PageHeader eyebrow="Administration" title={org.name}>
        <div className="text-sm text-muted">
          Data retention: <span className="font-medium text-ink">{org.retentionDays ? `${org.retentionDays} days after inactivity` : "until deleted"}</span>
        </div>
      </PageHeader>

      <h2 className="mb-3 text-sm font-semibold">Users</h2>
      <Card className="mb-10 overflow-hidden">
        <table className="w-full text-sm">
          <thead className="border-b border-line bg-paper/60 text-left text-xs uppercase tracking-wider text-muted">
            <tr><th className="px-5 py-3 font-medium">Name</th><th className="px-5 py-3 font-medium">Email</th><th className="px-5 py-3 font-medium">Role</th></tr>
          </thead>
          <tbody>
            {users.map((u) => (
              <tr key={u.id} className="border-b border-line last:border-0">
                <td className="px-5 py-3">{u.name ?? "—"}</td>
                <td className="px-5 py-3 text-ink-soft">{u.email}</td>
                <td className="px-5 py-3">
                  {u.id === admin.id ? (
                    <Badge>Admin (you)</Badge>
                  ) : (
                    <form action={changeRole} className="flex items-center gap-2">
                      <input type="hidden" name="userId" value={u.id} />
                      <select name="role" defaultValue={u.role} className="h-8 rounded-md border border-line bg-surface px-2 text-sm">
                        <option value="OWNER">Owner</option>
                        <option value="COUNSELOR">Counselor</option>
                        <option value="ADMIN">Admin</option>
                      </select>
                      <button className="h-8 rounded-md border border-line px-3 text-xs font-medium hover:bg-paper">Save</button>
                    </form>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>

      <h2 className="mb-3 text-sm font-semibold">Recent audit log</h2>
      <Card className="overflow-hidden">
        <table className="w-full text-sm">
          <thead className="border-b border-line bg-paper/60 text-left text-xs uppercase tracking-wider text-muted">
            <tr><th className="px-5 py-3 font-medium">When</th><th className="px-5 py-3 font-medium">Who</th><th className="px-5 py-3 font-medium">Action</th><th className="px-5 py-3 font-medium">Target</th></tr>
          </thead>
          <tbody>
            {log.length === 0 && <tr><td colSpan={4} className="px-5 py-8 text-center text-muted">No activity yet.</td></tr>}
            {log.map((e) => (
              <tr key={e.id} className="border-b border-line last:border-0">
                <td className="px-5 py-2.5 text-ink-soft">{e.createdAt.toLocaleString()}</td>
                <td className="px-5 py-2.5">{e.actor?.email ?? "system"}</td>
                <td className="px-5 py-2.5 font-mono text-xs">{e.action}</td>
                <td className="px-5 py-2.5 text-muted">{e.targetType}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </>
  );
}
