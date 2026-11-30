import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { NextFunction, Request, Response } from 'express';
import { SignJWT, jwtVerify } from 'jose';
import type { AuthUser, UserRole } from '../src/types/heatshield';
import { ROLE_LABELS, resolveRoleFromGroups } from '../src/utils/rbac';
import type { HeatShieldStore } from './store';

declare global {
  namespace Express {
    interface Request {
      authUser?: AuthUser;
    }
  }
}

const TOKEN_ISSUER = 'heatshield-local-auth';
const PROCESS_EPHEMERAL_SECRET = crypto.randomBytes(32);
let cachedLocalSecret: Uint8Array | null = null;

function getSigningSecret(): Uint8Array {
  const configured = process.env.JWT_SIGNING_SECRET?.trim();
  if (configured && configured.length >= 16) {
    return new TextEncoder().encode(configured);
  }
  if (process.env.NODE_ENV === 'test') {
    return PROCESS_EPHEMERAL_SECRET;
  }
  if (cachedLocalSecret) {
    return cachedLocalSecret;
  }

  const dataFile = process.env.HEATSHIELD_DATA_FILE?.trim();
  const dataDir = dataFile ? path.dirname(path.resolve(dataFile)) : path.resolve(process.cwd(), 'data');
  const secretPath = path.join(dataDir, '.jwt-secret');
  try {
    fs.mkdirSync(dataDir, { recursive: true });
    if (fs.existsSync(secretPath)) {
      const existing = fs.readFileSync(secretPath, 'utf-8').trim();
      if (existing.length >= 32) {
        cachedLocalSecret = new TextEncoder().encode(existing);
        return cachedLocalSecret;
      }
    }
    const generated = crypto.randomBytes(32).toString('hex');
    fs.writeFileSync(secretPath, generated, { encoding: 'utf-8', mode: 0o600 });
    cachedLocalSecret = new TextEncoder().encode(generated);
    return cachedLocalSecret;
  } catch {
    return PROCESS_EPHEMERAL_SECRET;
  }
}

export interface AuthPublicConfig {
  provider: 'local-jwt';
  selfSignupDefaultRole: UserRole;
  geminiServerConfigured: boolean;
}

export function getPublicAuthConfig(): AuthPublicConfig {
  return {
    provider: 'local-jwt',
    selfSignupDefaultRole: 'Worker',
    geminiServerConfigured: Boolean(process.env.GEMINI_API_KEY?.trim()),
  };
}

export async function signUserJwt(user: {
  sub: string;
  email: string;
  name: string;
  role: UserRole;
}): Promise<string> {
  return new SignJWT({
    email: user.email,
    name: user.name,
    role: user.role,
    groups: [user.role],
  })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(user.sub)
    .setIssuer(TOKEN_ISSUER)
    .setIssuedAt()
    .setExpirationTime('12h')
    .sign(getSigningSecret());
}

/**
 * Signed test JWT helper strictly for automated test suites (NODE_ENV=test).
 */
export async function signTestJwt(params: {
  sub: string;
  email: string;
  name: string;
  groups: UserRole[] | string[];
}): Promise<string> {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Test token minting is disabled in production.');
  }
  const role = resolveRoleFromGroups(params.groups);
  return signUserJwt({
    sub: params.sub,
    email: params.email,
    name: params.name,
    role,
  });
}

export async function verifyBearerToken(
  authHeader: string | undefined,
  store?: HeatShieldStore,
): Promise<AuthUser | null> {
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return null;
  }
  const token = authHeader.slice('Bearer '.length).trim();
  if (!token || token.startsWith('heatshield-secure-token-')) {
    return null;
  }

  try {
    const { payload } = await jwtVerify(token, getSigningSecret(), {
      issuer: TOKEN_ISSUER,
    });
    const sub = String(payload.sub || '');
    if (!sub) return null;

    // Look up live persisted role from server store when user record exists
    const storedAccount = store ? await store.getUserBySub(sub) : null;
    const groups = storedAccount
      ? [storedAccount.role]
      : Array.isArray(payload.groups)
        ? payload.groups.map(String)
        : payload.role
          ? [String(payload.role)]
          : [];
    const role = resolveRoleFromGroups(groups);
    const email = storedAccount?.email ?? String(payload.email || `${sub}@heatshield.local`);
    const name = storedAccount?.name ?? String(payload.name || email.split('@')[0]);

    return {
      sub,
      email,
      name,
      role,
      roleLabel: ROLE_LABELS[role],
      groups: [role],
    };
  } catch {
    return null;
  }
}

export function createAuthMiddleware(store: HeatShieldStore) {
  return async function requireAuth(req: Request, res: Response, next: NextFunction) {
    const user = await verifyBearerToken(req.headers.authorization, store);
    if (!user) {
      return res.status(401).json({
        error: 'Authentication required. Sign in to HeatShield and provide a valid session token.',
      });
    }
    req.authUser = user;
    return next();
  };
}

export function requireRole(...allowedRoles: UserRole[]) {
  return (req: Request, res: Response, next: NextFunction) => {
    const user = req.authUser;
    if (!user) {
      return res.status(401).json({ error: 'Authentication required.' });
    }
    if (!allowedRoles.includes(user.role)) {
      return res.status(403).json({
        error: `Forbidden: role "${user.role}" does not have permission for this operation.`,
      });
    }
    return next();
  };
}
