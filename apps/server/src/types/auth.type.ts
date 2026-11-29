import { Role } from '@prisma/client';

export interface RequestUser {
  sub: string;
  role: Role;
}

export interface SessionClaims {
  tv: number;
  sa?: number;
  mse?: number;
  iat?: number;
}

declare global {
  namespace Express {
    interface Request {
      user?: RequestUser;
      sessionClaims?: SessionClaims;
    }
  }
}
