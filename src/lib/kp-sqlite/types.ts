export type KpStoredListing = {
  externalId: string;
  title: string;
  description: string | null;
  price: number | null;
  currency: "RSD" | "EUR";
  condition: string | null;
  location: string | null;
  category: string | null;
  postedAt: string | null;
  postedAtSource: string | null;
  imageUrls: string[];
  originalUrl: string;
  sellerUsername: string;
  sellerId: string;
  scrapedAt: string;
  isActive: boolean;
};

export type KpListing = {
  id: string;
  title: string;
  description: string | null;
  price: number | null;
  priceEur: number | null;
  currency: "RSD" | "EUR";
  condition: string | null;
  location: string | null;
  category: string | null;
  postedAt: string | null;
  postedAtSource: string | null;
  imageUrls: string[];
  originalUrl: string;
  sellerUsername: string;
  scrapedAt: string;
};
