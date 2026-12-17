import type { SessionUser } from '@ik/contracts';

declare global {
  namespace Express {
    interface Request {
      requestId: string;
      user?: SessionUser;
      sessionId?: string;
    }
  }
}
export {};
