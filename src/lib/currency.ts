/** BAM is pegged to EUR: 1 EUR = 1.95583 BAM */
const BAM_PER_EUR = 1.95583;

function getRsdEurRate(): number {
  const raw = process.env.RSD_EUR_RATE;
  if (raw) {
    const n = Number.parseFloat(raw);
    if (!Number.isNaN(n) && n > 0) return n;
  }
  return 1 / 117;
}

export function priceToEur(amount: number, currency: "BAM" | "RSD" | "EUR" | string): number {
  if (currency === "EUR") return amount;
  if (currency === "BAM") return amount / BAM_PER_EUR;
  return amount * getRsdEurRate();
}

export function formatEur(amount: number): string {
  return new Intl.NumberFormat("de-DE", {
    style: "currency",
    currency: "EUR",
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(amount);
}

export function formatBam(amount: number): string {
  return new Intl.NumberFormat("bs-BA", {
    style: "currency",
    currency: "BAM",
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(amount);
}

export function formatRsd(amount: number): string {
  return new Intl.NumberFormat("sr-RS", {
    style: "currency",
    currency: "RSD",
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(amount);
}
