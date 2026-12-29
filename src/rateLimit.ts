import { createHash } from "node:crypto";
import type { Request, Response, NextFunction } from "express";
import { firestore, firebaseReady } from "./firebase.js";

const buckets = new Map<string, { count: number; resetAt: number }>();

export function submissionRateLimit(limit = 5, windowMs = 60 * 60 * 1000) {
  return async (request: Request, response: Response, next: NextFunction) => {
    const ip = request.ip || request.socket.remoteAddress || "unknown";
    const email = typeof request.body?.email === "string" ? request.body.email.toLowerCase() : "";
    const key = createHash("sha256").update(`${ip}:${email}:${request.path}`).digest("hex");
    const now = Date.now();
    if (firebaseReady) {
      try {
        const ref = firestore!.collection("submissionRateLimits").doc(key);
        const allowed = await firestore!.runTransaction(async (transaction) => {
          const snapshot = await transaction.get(ref);
          const current = snapshot.data();
          const resetAt = Number(current?.resetAt ?? 0);
          const count = resetAt <= now ? 0 : Number(current?.count ?? 0);
          if (count >= limit) return false;
          transaction.set(ref, { count: count + 1, resetAt: now + windowMs, updatedAt: new Date().toISOString() });
          return true;
        });
        if (!allowed) {
          response.status(429).json({ error: "Too many requests; try again later" });
          return;
        }
        next();
        return;
      } catch (error) {
        next(error);
        return;
      }
    }
    let bucket = buckets.get(key);
    if (!bucket || bucket.resetAt <= now) {
      bucket = { count: 0, resetAt: now + windowMs };
      buckets.set(key, bucket);
    }
    bucket.count++;
    if (bucket.count > limit) {
      response.status(429).json({ error: "Too many requests; try again later" });
      return;
    }
    next();
  };
}
