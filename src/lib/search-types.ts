export type PriceStats = {
  count: number;
  min: number | null;
  max: number | null;
  avg: number | null;
  median: number | null;
  p25: number | null;
  p75: number | null;
};

export type GroupStat = {
  label: string;
  count: number;
  share: number;
  minPrice: number | null;
  maxPrice: number | null;
  medianPrice: number | null;
  avgPrice: number | null;
};

export type PriceBucket = {
  min: number;
  max: number;
  count: number;
};

export type OlxLiveListing = {
  id: string;
  title: string;
  priceBam: number | null;
  priceEur: number | null;
  currency: "BAM";
  condition: "NEW" | "USED" | null;
  location: string | null;
  imageUrls: string[];
  originalUrl: string;
  categoryPath: string | null;
  views: number | null;
  refreshedAtSource: string | null;
  sellerName: string | null;
  sellerType: string | null;
  isShop: boolean;
  hasDelivery: boolean;
  isPromoted: boolean;
};

export type OlxLiveAnalytics = {
  total: number;
  priced: number;
  unpriced: number;
  overall: PriceStats;
  locationStats: GroupStat[];
  conditionStats: GroupStat[];
  sellerStats: GroupStat[];
  categoryStats: GroupStat[];
  priceBuckets: PriceBucket[];
  lowPriceListings: OlxLiveListing[];
  highPriceListings: OlxLiveListing[];
  signals: string[];
};

export type OlxLiveSearchResponse = {
  query: string;
  searchUrl: string;
  fetchedAt: string;
  results: OlxLiveListing[];
  analytics: OlxLiveAnalytics;
};

export type { KpListing } from "@/lib/kp-sqlite/types";

export type KpAnalytics = {
  total: number;
  priced: number;
  unpriced: number;
  overall: PriceStats;
  locationStats: GroupStat[];
  conditionStats: GroupStat[];
  priceBuckets: PriceBucket[];
  lowPriceListings: import("@/lib/kp-sqlite/types").KpListing[];
  highPriceListings: import("@/lib/kp-sqlite/types").KpListing[];
  signals: string[];
};

export type CompareSearchResponse = {
  query: string;
  fetchedAt: string;
  olx: OlxLiveSearchResponse;
  kp:
    | {
        sellerUrl: string;
        dataAge: string | null;
        inventoryCount: number;
        results: import("@/lib/kp-sqlite/types").KpListing[];
        analytics: KpAnalytics;
      }
    | { error: string };
  comparison: {
    olxMedianEur: number | null;
    kpMedianEur: number | null;
    deltaEur: number | null;
  };
};
