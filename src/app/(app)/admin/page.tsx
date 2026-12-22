import { requireRole, listOrgUsers, recentAudit, getOrg } from "@/lib/dal";
import { Card, PageHeader, Badge, Stat } from "@/components/ui";
import { withTenant } from "@/lib/db";
import { listAssignments } from "@/lib/review";
import { RetentionForm } from "@/components/admin/retention-form";
import { changeRole, toggleAssignment } from "./actions";

export default async function AdminPage() {
  const admin = await requireRole("ADMIN");
  const [org, users, log] = await Promise.all([getOrg(admin), listOrgUsers(admin), recentAudit(admin, 25)]);
  const { businesses, counselors } = await withTenant(admin.orgId, () => listAssignments(admin));

  return (
    <>
      <PageHeader eyebrow="Administration" title={org.name} description="Manage who counsels whom, user roles and how long client data is kept. Every document access is recorded in the audit log below." />
      <div className="mb-10 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Clients" value={businesses.length} />
        <Stat label="Counselors" value={counselors.length} />
        <Stat label="Users" value={users.length} />
        <Stat label="Retention" value={org.retentionDays ? `${org.retentionDays} days` : "Owner-controlled"} />
      </div>

      <h2 className="mb-3 text-base font-semibold tracking-tight">Data retention</h2>
      <Card className="mb-10 p-5">
        <p className="mb-3 text-sm text-ink-soft">A nightly job permanently deletes a client&apos;s business, plans, documents and exports once they have had no activity for this long. Owners can delete their own data at any time from their plans page.</p>
        <RetentionForm days={org.retentionDays} />
      </Card>

      <h2 className="mb-3 text-base font-semibold tracking-tight">Counselor assignments</h2>
      <Card className="mb-10 overflow-x-auto">
        {counselors.length === 0 ? (
          <p className="px-5 py-8 text-center text-sm text-muted">No counselors yet. Give someone the Counselor role below first.</p>
        ) : (
          <table className="w-full text-sm">
            <thead className="border-b border-line bg-paper/60 text-left text-[11px] uppercase tracking-[0.1em] text-muted">
              <tr>
                <th className="px-5 py-3 font-medium">Client</th>
                {counselors.map((c) => <th key={c.id} className="px-3 py-3 text-center font-medium normal-case tracking-normal">{c.name ?? c.email}{c.role === "ADMIN" && <span className="block text-[10px] uppercase text-muted">admin</span>}</th>)}
              </tr>
            </thead>
            <tbody>
              {businesses.length === 0 && <tr><td colSpan={counselors.length + 1} className="px-5 py-8 text-center text-muted">No clients yet.</td></tr>}
              {businesses.map((b) => {
                const assigned = new Set(b.counselors.map((x) => x.counselorId));
                const owner = b.members[0]?.user;
                return (
                  <tr key={b.id} className="border-b border-line last:border-0">
                    <td className="px-5 py-3"><span className="font-medium">{b.name}</span><span className="block text-xs text-muted">{owner?.name ?? owner?.email ?? "—"}</span></td>
                    {counselors.map((c) => {
                      const on = assigned.has(c.id);
                      return (
                        <td key={c.id} className="px-3 py-3 text-center">
                          <form action={toggleAssignment}>
                            <input type="hidden" name="businessId" value={b.id} />
                            <input type="hidden" name="counselorId" value={c.id} />
                            <input type="hidden" name="assigned" value={on ? "0" : "1"} />
                            <button aria-label={`${on ? "Unassign" : "Assign"} ${c.name ?? c.email} ${on ? "from" : "to"} ${b.name}`} aria-pressed={on}
                              className={on ? "h-7 rounded-md bg-ink px-3 text-xs font-medium text-white" : "h-7 rounded-md border border-line px-3 text-xs text-muted hover:bg-paper"}>
                              {on ? "Assigned" : "Assign"}
                            </button>
                          </form>
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </Card>

      <h2 className="mb-3 text-base font-semibold tracking-tight">Users</h2>
      <Card className="mb-10 overflow-hidden">
        <table className="w-full text-sm">
          <thead className="border-b border-line bg-paper/60 text-left text-[11px] uppercase tracking-[0.1em] text-muted">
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

      <h2 className="mb-3 text-base font-semibold tracking-tight">Recent audit log</h2>
      <Card className="overflow-hidden">
        <table className="w-full text-sm">
          <thead className="border-b border-line bg-paper/60 text-left text-[11px] uppercase tracking-[0.1em] text-muted">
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
