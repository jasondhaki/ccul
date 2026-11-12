import type { Language, Role, StaffStatus } from "@prisma/client";

/** The authenticated staff member as seen by server code. Always re-validated against the DB. */
export interface SessionUser {
  id: string;
  username: string;
  fullNameEn: string;
  fullNameBn: string | null;
  role: Role;
  status: StaffStatus;
  assignedAreaId: string | null;
  preferredLanguage: Language;
  tokenVersion: number;
}

declare module "next-auth" {
  interface Session {
    user: SessionUser;
  }
  interface User {
    sessionUser?: SessionUser;
  }
}

declare module "@auth/core/jwt" {
  interface JWT {
    user?: SessionUser;
    /** Epoch ms of the credential sign-in; sessions end 8h later regardless of activity. */
    loginAt?: number;
  }
}
