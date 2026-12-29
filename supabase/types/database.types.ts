export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export type Database = {
  public: {
    Tables: {
      accommodations: {
        Row: {
          id: string;
          name: string;
          slug: string;
          type: "Hotel" | "Lodge" | "Camp" | "Guesthouse" | "Resort" | "Other";
          location: string | null;
          facilities: string[];
          description: string | null;
          estimated_price: number | null;
          currency: string;
          published: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: Partial<Omit<{ [K in keyof Database["public"]["Tables"]["accommodations"]["Row"]]: Database["public"]["Tables"]["accommodations"]["Row"][K] }, "id" | "created_at" | "updated_at">> & Pick<Database["public"]["Tables"]["accommodations"]["Row"], "name" | "slug">;
        Update: Partial<Database["public"]["Tables"]["accommodations"]["Row"]>;
        Relationships: [];
      };
      bookings: {
        Row: {
          id: string;
          booking_reference: string;
          customer_id: string | null;
          name: string;
          email: string;
          phone: string | null;
          country: string | null;
          tour_package_id: string | null;
          destination_id: string | null;
          preferred_travel_date: string | null;
          adults: number;
          children: number;
          accommodation_preference: string | null;
          budget: number | null;
          special_requests: string | null;
          estimated_total_price: number | null;
          currency: string;
          status: "Pending" | "Under Review" | "Confirmed" | "Rejected" | "Cancelled" | "Completed";
          consent_at: string;
          idempotency_key: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: Partial<Omit<Database["public"]["Tables"]["bookings"]["Row"], "id" | "created_at" | "updated_at">> & Pick<Database["public"]["Tables"]["bookings"]["Row"], "booking_reference" | "name" | "email" | "consent_at">;
        Update: Partial<Database["public"]["Tables"]["bookings"]["Row"]>;
        Relationships: [];
      };
      destinations: {
        Row: {
          id: string;
          name: string;
          slug: string;
          category: "National Park" | "Game Reserve" | "Beach" | "City" | "Mountain" | "Island" | "Cultural" | "Other";
          short_description: string | null;
          full_description: string | null;
          location: string | null;
          region: string | null;
          country: string;
          latitude: number | null;
          longitude: number | null;
          best_time_to_visit: string | null;
          recommended_duration: string | null;
          main_image: string | null;
          activities: string[];
          estimated_cost: number | null;
          currency: string;
          featured: boolean;
          published: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: Partial<Omit<Database["public"]["Tables"]["destinations"]["Row"], "id" | "created_at" | "updated_at">> & Pick<Database["public"]["Tables"]["destinations"]["Row"], "name" | "slug">;
        Update: Partial<Database["public"]["Tables"]["destinations"]["Row"]>;
        Relationships: [];
      };
      tour_packages: {
        Row: {
          id: string;
          title: string;
          slug: string;
          category: "Wildlife Safaris" | "Kilimanjaro Climbing" | "Zanzibar Holidays" | "Day Trips" | "Cultural Tours" | "Private Tours" | "Honeymoon";
          short_description: string | null;
          full_description: string | null;
          duration_days: number | null;
          duration_nights: number | null;
          price: number | null;
          currency: string;
          price_type: "per person" | "per group" | "on request";
          min_travellers: number | null;
          max_travellers: number | null;
          main_image: string | null;
          included_services: string[];
          excluded_services: string[];
          accommodation_details: string | null;
          transport_details: string | null;
          travel_interests: string[];
          featured: boolean;
          published: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: Partial<Omit<Database["public"]["Tables"]["tour_packages"]["Row"], "id" | "created_at" | "updated_at">> & Pick<Database["public"]["Tables"]["tour_packages"]["Row"], "title" | "slug" | "category">;
        Update: Partial<Database["public"]["Tables"]["tour_packages"]["Row"]>;
        Relationships: [];
      };
      profiles: {
        Row: {
          id: string;
          full_name: string | null;
          email: string | null;
          phone_number: string | null;
          country: string | null;
          profile_image: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: Partial<Database["public"]["Tables"]["profiles"]["Row"]> & Pick<Database["public"]["Tables"]["profiles"]["Row"], "id">;
        Update: Partial<Database["public"]["Tables"]["profiles"]["Row"]>;
        Relationships: [];
      };
    };
    Views: Record<string, never>;
    Functions: {
      is_admin: {
        Args: Record<string, never>;
        Returns: boolean;
      };
    };
    Enums: {
      app_role: "customer" | "admin";
      package_category: "Wildlife Safaris" | "Kilimanjaro Climbing" | "Zanzibar Holidays" | "Day Trips" | "Cultural Tours" | "Private Tours" | "Honeymoon";
      booking_status: "Pending" | "Under Review" | "Confirmed" | "Rejected" | "Cancelled" | "Completed";
      inquiry_status: "New" | "In Progress" | "Responded" | "Closed";
      custom_request_status: "New" | "In Progress" | "Responded" | "Approved" | "Rejected" | "Closed";
      payment_status: "Pending" | "Processing" | "Successful" | "Failed" | "Refunded";
    };
    CompositeTypes: Record<string, never>;
  };
};
