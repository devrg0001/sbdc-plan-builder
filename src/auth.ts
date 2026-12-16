import NextAuth, { type DefaultSession } from "next-auth";
import Google from "next-auth/providers/google";
import type { EmailConfig } from "next-auth/providers/email";
import type { Provider } from "next-auth/providers";
import { PrismaAdapter } from "@auth/prisma-adapter";
import { prisma } from "@/lib/db";
import type { Role } from "@/generated/prisma/enums";
import { clientIp, magicLinkAllowed, RateLimited, recordMagicLink } from "@/lib/rate-limit";

declare module "next-auth" {
  interface Session {
    user: { id: string; role: Role; orgId: string | null } & DefaultSession["user"];
  }
  interface User {
    role?: Role;
    orgId?: string | null;
  }
}

/**
 * Magic-link email. If EMAIL_SERVER is set, sends via SMTP (nodemailer).
 * Otherwise (dev), stores the link in the DevMail table, viewable at /dev/mailbox.
 */
const magicLink: EmailConfig = {
  id: "email",
  type: "email",
  name: "Email",
  from: process.env.EMAIL_FROM ?? "SBDC Plan Builder <no-reply@example.org>",
  maxAge: 30 * 60,
  async sendVerificationRequest({ identifier, url, provider, request }) {
    // Backstop for direct POSTs to the Auth.js endpoint; the sign-in form checks first with a friendly message.
    const ip = request ? clientIp(request.headers) : "unknown";
    if (!(await magicLinkAllowed(identifier, ip)).ok) throw new RateLimited("Too many sign-in links requested");
    await recordMagicLink(identifier, ip);
    const subject = "Your sign-in link for the SBDC Plan Builder";
    if (!process.env.EMAIL_SERVER) {
      if (process.env.NODE_ENV === "production") throw new Error("EMAIL_SERVER is required in production");
      await prisma.devMail.create({ data: { to: identifier, subject, url } });
      return;
    }
    const { createTransport } = await import("nodemailer");
    const transport = createTransport(process.env.EMAIL_SERVER);
    await transport.sendMail({
      to: identifier,
      from: provider.from,
      subject,
      text: `Sign in to the SBDC Plan Builder:\n${url}\n\nThis link expires in 30 minutes. If you did not request it, ignore this email.`,
    });
  },
};

const providers: Provider[] = [magicLink];
if (process.env.AUTH_GOOGLE_ID && process.env.AUTH_GOOGLE_SECRET) providers.push(Google);

export const { handlers, auth, signIn, signOut } = NextAuth({
  adapter: PrismaAdapter(prisma),
  session: { strategy: "database", maxAge: 8 * 60 * 60 },
  providers,
  pages: { signIn: "/signin", verifyRequest: "/signin/check-email" },
  callbacks: {
    session({ session, user }) {
      session.user.id = user.id;
      session.user.role = (user.role ?? "OWNER") as Role;
      session.user.orgId = user.orgId ?? null;
      return session;
    },
  },
  events: {
    // New self-registered users join the default SBDC center as owners. Counselors/admins are promoted by an admin.
    async createUser({ user }) {
      const slug = process.env.DEFAULT_ORG_SLUG ?? "demo-sbdc";
      const org = await prisma.organization.findUnique({ where: { slug } });
      if (org && user.id) await prisma.user.update({ where: { id: user.id }, data: { orgId: org.id, role: "OWNER" } });
    },
    async signIn({ user }) {
      if (!user.id) return;
      const u = await prisma.user.findUnique({ where: { id: user.id }, select: { orgId: true } });
      await prisma.auditLog.create({ data: { orgId: u?.orgId, actorId: user.id, action: "auth.sign_in", targetType: "user", targetId: user.id } });
    },
  },
});
