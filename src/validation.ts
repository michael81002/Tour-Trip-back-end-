import { z } from "zod";

export const emailSchema = z.string().email().max(254).transform((value) => value.trim().toLowerCase());
export const bookingSchema = z.object({
  name: z.string().trim().min(1).max(150),
  email: emailSchema,
  phone: z.string().trim().max(50).optional(),
  country: z.string().trim().max(100).optional(),
  tourPackageId: z.string().uuid().optional(),
  destinationId: z.string().uuid().optional(),
  preferredTravelDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  adults: z.number().int().min(1),
  children: z.number().int().min(0).default(0),
  accommodationPreference: z.string().trim().max(200).optional(),
  budget: z.number().nonnegative().optional(),
  specialRequests: z.string().trim().max(3000).optional(),
  consent: z.literal(true),
}).refine((value) => Boolean(value.tourPackageId) !== Boolean(value.destinationId), {
  message: "Choose exactly one tour package or destination",
});

export const inquirySchema = z.object({
  name: z.string().trim().min(1).max(150),
  email: emailSchema,
  phone: z.string().trim().max(50).optional(),
  country: z.string().trim().max(100).optional(),
  subject: z.string().trim().max(200).optional(),
  message: z.string().trim().min(1).max(5000),
});

export const customRequestSchema = z.object({
  name: z.string().trim().min(1).max(150),
  email: emailSchema,
  phone: z.string().trim().max(50).optional(),
  country: z.string().trim().max(100).optional(),
  preferredDestinationIds: z.array(z.string().uuid()).max(20).default([]),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  travellers: z.number().int().min(1),
  budget: z.number().nonnegative().optional(),
  currency: z.string().trim().min(3).max(10).default("TZS"),
  accommodation: z.string().trim().max(300).optional(),
  activities: z.array(z.string().trim().max(100)).max(30).default([]),
  requirements: z.string().trim().max(5000).optional(),
  consent: z.literal(true),
}).refine((value) => !value.startDate || !value.endDate || value.startDate <= value.endDate, {
  message: "End date must be on or after start date",
});

export const newsletterSchema = z.object({
  email: emailSchema,
  consent: z.literal(true),
});

export const bookingStatus = [
  "Pending",
  "Under Review",
  "Confirmed",
  "Rejected",
  "Cancelled",
  "Completed",
] as const;

export const allowedTransitions: Record<string, string[]> = {
  Pending: ["Under Review", "Confirmed", "Rejected", "Cancelled"],
  "Under Review": ["Confirmed", "Rejected", "Cancelled"],
  Confirmed: ["Completed", "Cancelled"],
  Rejected: [],
  Cancelled: [],
  Completed: [],
};

export function parseDateInTanzania(value: string): boolean {
  const parsed = new Date(`${value}T00:00:00.000Z`);
  if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) return false;
  const today = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Dar_es_Salaam",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
  return value > today;
}
