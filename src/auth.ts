import type { NextFunction, Response } from "express";
import { auth } from "./firebase.js";
import type { AuthenticatedRequest, AuthUser } from "./types.js";

const mockEnabled = process.env.MOCK_BACKEND === "true" && process.env.NODE_ENV !== "production";

export async function authenticate(
  request: AuthenticatedRequest,
  response: Response,
  next: NextFunction,
) {
  const header = request.header("authorization");
  if (!header?.startsWith("Bearer ")) {
    response.status(401).json({ error: "Authentication required" });
    return;
  }
  const token = header.slice("Bearer ".length);

  if (mockEnabled && token.startsWith("mock:")) {
    const [, uid, claimedRole] = token.split(":");
    if (!uid || !["customer", "admin"].includes(claimedRole)) {
      response.status(401).json({ error: "Invalid mock token" });
      return;
    }
    request.user = { uid, role: claimedRole as AuthUser["role"] };
    next();
    return;
  }

  if (!auth) {
    response.status(503).json({ error: "Firebase Authentication is not configured" });
    return;
  }

  try {
    const decoded = await auth.verifyIdToken(token, true);
    const firebaseClaims = decoded.firebase as Record<string, unknown> | undefined;
    request.user = {
      uid: decoded.uid,
      email: decoded.email,
      emailVerified: decoded.email_verified,
      mfaVerified: typeof firebaseClaims?.sign_in_second_factor === "string",
      role: decoded.admin === true ? "admin" : "customer",
    };
    next();
  } catch {
    response.status(401).json({ error: "Invalid or expired authentication token" });
  }
}

export async function optionalAuthenticate(
  request: AuthenticatedRequest,
  response: Response,
  next: NextFunction,
) {
  if (!request.header("authorization")) {
    next();
    return;
  }
  await authenticate(request, response, next);
}

export function requireAdmin(
  request: AuthenticatedRequest,
  response: Response,
  next: NextFunction,
) {
  if (request.user?.role !== "admin") {
    response.status(403).json({ error: "Admin access required" });
    return;
  }
  if (!mockEnabled && !request.user.mfaVerified) {
    response.status(403).json({ error: "Admin MFA is required" });
    return;
  }
  next();
}

export function requireVerifiedEmail(
  request: AuthenticatedRequest,
  response: Response,
  next: NextFunction,
) {
  if (!request.user?.email) {
    response.status(403).json({ error: "Verified email is required" });
    return;
  }
  next();
}
