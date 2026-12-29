export type PackageCategory =
  | "Wildlife Safaris"
  | "Kilimanjaro Climbing"
  | "Zanzibar Holidays"
  | "Day Trips"
  | "Cultural Tours"
  | "Private Tours"
  | "Honeymoon";

export type BookingStatus =
  | "Pending"
  | "Under Review"
  | "Confirmed"
  | "Rejected"
  | "Cancelled"
  | "Completed";

export type InquiryStatus = "New" | "In Progress" | "Responded" | "Closed";
export type PaymentStatus = "Pending" | "Processing" | "Successful" | "Failed" | "Refunded";

export interface TimestampedDocument {
  id: string;
  createdAt: string;
  updatedAt: string;
}

export interface ProfileDocument extends TimestampedDocument {
  fullName: string;
  email: string;
  phoneNumber: string;
  country: string;
  profileImage: string | null;
}

export interface DestinationDocument extends TimestampedDocument {
  name: string;
  slug: string;
  category: string;
  shortDescription: string | null;
  fullDescription: string | null;
  location: string | null;
  region: string | null;
  country: string;
  latitude: number | null;
  longitude: number | null;
  bestTimeToVisit: string | null;
  recommendedDuration: string | null;
  mainImage: string | null;
  activities: string[];
  estimatedCost: number | null;
  currency: string;
  featured: boolean;
  published: boolean;
}

export interface TourPackageDocument extends TimestampedDocument {
  title: string;
  slug: string;
  category: PackageCategory;
  shortDescription: string | null;
  fullDescription: string | null;
  durationDays: number | null;
  durationNights: number | null;
  price: number | null;
  currency: string;
  priceType: "per person" | "per group" | "on request";
  minTravellers: number | null;
  maxTravellers: number | null;
  mainImage: string | null;
  includedServices: string[];
  excludedServices: string[];
  accommodationDetails: string | null;
  transportDetails: string | null;
  travelInterests: string[];
  featured: boolean;
  published: boolean;
}

export interface BookingDocument extends TimestampedDocument {
  bookingReference: string;
  customerId: string | null;
  name: string;
  email: string;
  phone: string | null;
  country: string | null;
  tourPackageId: string | null;
  destinationId: string | null;
  preferredTravelDate: string;
  adults: number;
  children: number;
  budget: number | null;
  accommodationPreference: string | null;
  specialRequests: string | null;
  estimatedTotalPrice: number | null;
  currency: string;
  status: BookingStatus;
  consentAt: string;
  idempotencyKey: string;
}

export interface PaymentDocument extends TimestampedDocument {
  bookingId: string;
  paymentReference: string;
  provider: string;
  transactionId: string;
  amount: number;
  currency: string;
  status: PaymentStatus;
  method: string | null;
  paidAt: string | null;
}

export interface NewsletterSubscriberDocument extends TimestampedDocument {
  email: string;
  consent: true;
  consentAt: string;
  unsubscribedAt: string | null;
}
