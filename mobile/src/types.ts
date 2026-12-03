export type VenueType = "mall" | "complex" | "college" | "hospital" | "government";

export interface Station {
  id: number;
  code: string;
  venueType: VenueType;
  nameAr: string;
  nameEn: string;
  nameKu: string;
  addressAr: string;
  addressEn: string;
  addressKu: string;
  lat: number;
  lng: number;
  slotsTotal: number;
  available: number;
  freeSlots: number;
  hours: string;
}

export interface Scooter {
  code: string;
  lat: number;
  lng: number;
  battery: number;
}

export interface Plan {
  code: string;
  featured: number;
  subscribable: number;
  priceIqd: number | null;
  unlockFeeIqd: number | null;
  perMinuteIqd: number | null;
  nameAr: string;
  nameEn: string;
  nameKu: string;
  descAr: string;
  descEn: string;
  descKu: string;
}

export interface Zone {
  id: number;
  nameAr: string;
  nameEn: string;
  nameKu: string;
  geojson: string | null;
}

export interface Site {
  settings: Record<string, string>;
  plans: Plan[];
  stations: Station[];
  zones: Zone[];
}

export interface Kyc {
  status: "approved" | "review" | "rejected";
  docType: string;
  reasonAr: string | null;
  reasonEn: string | null;
}

export interface Card {
  brand: string;
  last4: string;
  expMonth: number;
  expYear: number;
  holder: string;
}

export interface Reservation {
  scooterCode: string;
  lat: number;
  lng: number;
  battery: number;
  secondsLeft: number;
}

export interface Receipt {
  kind: "ride" | "charger";
  minutes: number;
  costIqd: number;
  parking?: "approved" | "rejected" | "review";
  zone?: string | null;
  reasonAr?: string | null;
  reasonEn?: string | null;
}

export interface ActiveRide {
  id: number;
  scooterCode: string;
  battery: number;
  planCode: string;
  startedAt: string;
  elapsedSeconds: number;
}

export interface ActiveRental {
  id: number;
  stationCode: string;
  stationNameAr: string;
  stationNameEn: string;
  stationNameKu: string;
  startedAt: string;
  elapsedSeconds: number;
}

export interface Subscription {
  id: number;
  planCode: string;
  planNameAr: string;
  planNameEn: string;
  planNameKu: string;
  status: "pending" | "active" | "cancelled" | "expired";
}

export interface Profile {
  user: { id: number; fullName: string; phone: string; email: string; status: "pending" | "verified" | "blocked" };
  subscriptions: Subscription[];
  balanceIqd: number;
  activeRide: ActiveRide | null;
  activeRental: ActiveRental | null;
  reservation: Reservation | null;
  kyc: Kyc | null;
  card: Card | null;
  receipt?: Receipt;
  token?: string;
}
