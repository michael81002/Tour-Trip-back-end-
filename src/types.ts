import type { Request } from "express";

export type AppRole = "customer" | "admin";

export interface AuthUser {
  uid: string;
  email?: string;
  emailVerified?: boolean;
  mfaVerified?: boolean;
  role: AppRole;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

export type AuthenticatedRequest = Request;

export const contentCollections = [
  "destinations",
  "tourPackages",
  "accommodations",
  "blogPosts",
  "testimonials",
  "gallery",
  "faqs",
  "websiteSettings",
  "packageDestinations",
  "packageItineraries",
  "blogPostDestinations",
] as const;

export type ContentCollection = typeof contentCollections[number];
