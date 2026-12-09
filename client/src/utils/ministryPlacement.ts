export interface MinistryLike {
  id: number;
  name: string;
  min_age?: number | null;
  max_age?: number | null;
}

function normalizeStatus(status?: string | null): "single" | "married" | "widowed" | "separated" {
  const s = String(status || "Single").trim().toLowerCase();
  if (s === "married") return "married";
  if (s === "widowed") return "widowed";
  if (s === "separated") return "separated";
  return "single";
}

function isYoungAdultMinistry(m: MinistryLike): boolean {
  return m.name.toLowerCase().includes("young adult");
}

function isJuniorAdultMinistry(m: MinistryLike): boolean {
  return m.name.toLowerCase().includes("junior adult");
}

function isOldAdultMinistry(m: MinistryLike): boolean {
  const n = m.name.toLowerCase();
  return n.includes("old adult") || n.includes("senior");
}

/**
 * DPC Church Ministry Placement Policy:
 * - Married (any age) -> Junior Adult (<56) or Old Adult (56+)
 * - Widowed / Separated WITH children -> Junior Adult (<56) or Old Adult (56+)
 * - Single (any age >= 22, even 39 or 60) -> Young Adult
 * - Widowed / Separated WITHOUT children (age >= 22) -> Young Adult
 * - Below 22 (not Married and not Widowed/Separated with children) -> Kinder/Elementary/Highschool/Youth by age
 */
export function resolveSuggestedMinistry<T extends MinistryLike>({
  age,
  civilStatus,
  hasChildren,
  ministries,
}: {
  age: number;
  civilStatus?: string | null;
  hasChildren?: boolean | null;
  ministries: T[];
}): T | null {
  if (!ministries || ministries.length === 0) return null;

  const status = normalizeStatus(civilStatus);
  const qualifiesForFamilyAdult =
    status === "married" ||
    ((status === "widowed" || status === "separated") && Boolean(hasChildren));

  const youngAdult = ministries.find(isYoungAdultMinistry) || null;
  const juniorAdult = ministries.find(isJuniorAdultMinistry) || null;
  const oldAdult = ministries.find(isOldAdultMinistry) || null;

  const oldAdultMinAge = oldAdult?.min_age ?? 56;
  const youngAdultMinAge = youngAdult?.min_age ?? 22;

  if (qualifiesForFamilyAdult) {
    if (age >= oldAdultMinAge && oldAdult) return oldAdult;
    if (juniorAdult) return juniorAdult;
    if (oldAdult) return oldAdult;
  }

  if (age >= youngAdultMinAge && youngAdult) {
    return youngAdult;
  }

  const youthAndKids = ministries.filter(
    (m) => !isJuniorAdultMinistry(m) && !isOldAdultMinistry(m)
  );
  const ageMatch = youthAndKids.find((m) => {
    const min = m.min_age ?? 0;
    const max = m.max_age ?? 999;
    return age >= min && age <= max;
  });
  if (ageMatch) return ageMatch;

  const sorted = [...youthAndKids].sort((a, b) => (a.min_age ?? 0) - (b.min_age ?? 0));
  if (sorted.length > 0 && age < (sorted[0].min_age ?? 0)) {
    return sorted[0];
  }

  return youngAdult || ministries[ministries.length - 1] || null;
}

export function formatMinistryBracketLabel(m: MinistryLike): string {
  const name = m.name.toLowerCase();
  if (name.includes("young adult")) return "22+ · Single";
  if (name.includes("junior adult")) return "Married / w/ Kids · <56";
  if (name.includes("old adult") || name.includes("senior")) return "Married / w/ Kids · 56+";
  if (m.min_age != null) return `${m.min_age}-${m.max_age || "+"} yrs`;
  return "All Ages";
}
