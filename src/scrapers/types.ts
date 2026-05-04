export type ScrapedItem = {
  externalId: string;
  platform: "OLX" | "KP";
  title: string;
  price: number | null;
  currency: "BAM" | "RSD" | "EUR";
  condition: string | null;
  location: string | null;
  imageUrls: string[];
  originalUrl: string;
  metadata: Record<string, unknown> | null;
};
