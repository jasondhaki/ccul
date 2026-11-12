import NextAuth, { CredentialsSignin } from "next-auth";
import Credentials from "next-auth/providers/credentials";
import { recordLoginAttempt, revalidateSessionUser, SESSION_MAX_AGE_SECONDS, verifyCredentials } from "@/lib/auth/credentials";
import { LOGIN_PATH } from "@/lib/auth/routes";
import type { SessionUser } from "@/types/auth";

class InvalidLogin extends CredentialsSignin {
  code = "invalid";
}
class InactiveAccount extends CredentialsSignin {
  code = "inactive";
}

export const {
  handlers: { GET, POST },
  auth,
  signIn,
  signOut,
} = NextAuth({
  trustHost: true,
  session: { strategy: "jwt", maxAge: SESSION_MAX_AGE_SECONDS },
  pages: { signIn: LOGIN_PATH },
  providers: [
    Credentials({
      credentials: { username: {}, password: {} },
      async authorize(credentials, request) {
        const result = await verifyCredentials(credentials);
        await recordLoginAttempt(result, {
          username: String(credentials?.username ?? "").slice(0, 100),
          ipAddress: request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? null,
          userAgent: request.headers.get("user-agent"),
        });
        if (result.ok) return { id: result.user.id, name: result.user.fullNameEn, sessionUser: result.user };
        throw result.reason === "INACTIVE" ? new InactiveAccount() : new InvalidLogin();
      },
    }),
  ],
  callbacks: {
    async jwt({ token, user }) {
      if (user?.sessionUser) return { ...token, user: user.sessionUser, loginAt: Date.now() };
      // Every later request: re-check status + tokenVersion against the DB (instant revocation).
      const fresh = await revalidateSessionUser(token);
      return fresh ? { ...token, user: fresh } : null;
    },
    session({ session, token }) {
      return { ...session, user: { ...session.user, ...(token.user as SessionUser) } };
    },
  },
});

/** The signed-in staff member, re-validated against the DB, or null. */
export async function getSessionUser(): Promise<SessionUser | null> {
  const session = await auth();
  return session?.user?.id ? session.user : null;
}
