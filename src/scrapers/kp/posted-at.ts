/** Parse KP relative posted labels (e.g. "pre 3 dana", "juče") to an ISO timestamp. */
export function parseKpPostedAtSource(
  source: string,
  reference: Date = new Date(),
): { postedAt: string | null; postedAtSource: string } {
  const postedAtSource = source.replace(/\s+/g, " ").trim();
  if (!postedAtSource) {
    return { postedAt: null, postedAtSource };
  }

  const normalized = postedAtSource
    .toLowerCase()
    .replace(/č/g, "c")
    .replace(/ć/g, "c")
    .replace(/š/g, "s")
    .replace(/ž/g, "z")
    .replace(/đ/g, "dj");

  const at = new Date(reference);

  if (normalized === "danas") {
    return { postedAt: at.toISOString(), postedAtSource };
  }

  if (normalized === "juce" || normalized === "jucer") {
    at.setDate(at.getDate() - 1);
    return { postedAt: at.toISOString(), postedAtSource };
  }

  const minuteMatch = normalized.match(/^pre\s+(\d+)\s+minut/);
  if (minuteMatch) {
    at.setMinutes(at.getMinutes() - Number.parseInt(minuteMatch[1], 10));
    return { postedAt: at.toISOString(), postedAtSource };
  }

  const hourMatch = normalized.match(/^pre\s+(\d+)\s+sati?/);
  if (hourMatch) {
    at.setHours(at.getHours() - Number.parseInt(hourMatch[1], 10));
    return { postedAt: at.toISOString(), postedAtSource };
  }

  const dayMatch = normalized.match(/^pre\s+(\d+)\s+dan/);
  if (dayMatch) {
    at.setDate(at.getDate() - Number.parseInt(dayMatch[1], 10));
    return { postedAt: at.toISOString(), postedAtSource };
  }

  const weekMatch = normalized.match(/^pre\s+(\d+)\s+nedelj/);
  if (weekMatch) {
    at.setDate(at.getDate() - Number.parseInt(weekMatch[1], 10) * 7);
    return { postedAt: at.toISOString(), postedAtSource };
  }

  const monthMatch = normalized.match(/^pre\s+(\d+)\s+mesec/);
  if (monthMatch) {
    at.setMonth(at.getMonth() - Number.parseInt(monthMatch[1], 10));
    return { postedAt: at.toISOString(), postedAtSource };
  }

  const yearMatch = normalized.match(/^pre\s+(\d+)\s+godin/);
  if (yearMatch) {
    at.setFullYear(at.getFullYear() - Number.parseInt(yearMatch[1], 10));
    return { postedAt: at.toISOString(), postedAtSource };
  }

  return { postedAt: null, postedAtSource };
}
