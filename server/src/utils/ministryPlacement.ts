export interface MinistryLike {
  id: number;
  name: string;
  min_age?: number | null;
  max_age?: number | null;
}

export interface MinistryPlacementInput<T extends MinistryLike = MinistryLike> {
  age: number;
  civilStatus?: string | null;
  hasChildren?: boolean | null;
  ministries: T[];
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
}: MinistryPlacementInput<T>): T | null {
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

  // Below Young Adult threshold (kids & youth): match non-family age brackets
  const youthAndKids = ministries.filter(
    (m) => !isJuniorAdultMinistry(m) && !isOldAdultMinistry(m)
  );
  const ageMatch = youthAndKids.find((m) => {
    const min = m.min_age ?? 0;
    const max = m.max_age ?? 999;
    return age >= min && age <= max;
  });
  if (ageMatch) return ageMatch;

  // Fallback for very young children (< min_age of Kinder)
  const sorted = [...youthAndKids].sort((a, b) => (a.min_age ?? 0) - (b.min_age ?? 0));
  if (sorted.length > 0 && age < (sorted[0].min_age ?? 0)) {
    return sorted[0];
  }

  return youngAdult || ministries[ministries.length - 1] || null;
}

/**
 * Determines whether an active member should be flagged as aging out / needing
 * ministry transition under DPC's age + civil status + children rules.
 */
export function evaluateMinistryTransition<T extends MinistryLike>({
  age,
  civilStatus,
  hasChildren,
  currentMinistryId,
  ministries,
}: MinistryPlacementInput<T> & {
  currentMinistryId: number | null | undefined;
}): { isAgingOut: boolean; suggestedMinistry: T | null } {
  const suggested = resolveSuggestedMinistry({
    age,
    civilStatus,
    hasChildren,
    ministries,
  });

  if (!suggested || !currentMinistryId || suggested.id === currentMinistryId) {
    return { isAgingOut: false, suggestedMinistry: null };
  }

  const current = ministries.find((m) => m.id === currentMinistryId);
  if (!current) {
    return { isAgingOut: false, suggestedMinistry: null };
  }

  // Never downgrade an adult who is already manually placed in Junior/Old Adult
  // unless they are moving upward from Junior Adult -> Old Adult at 56+.
  if (isOldAdultMinistry(current)) {
    return { isAgingOut: false, suggestedMinistry: null };
  }
  if (isJuniorAdultMinistry(current) && !isOldAdultMinistry(suggested)) {
    return { isAgingOut: false, suggestedMinistry: null };
  }

  // Young Adult only transitions upward when civil status qualifies for Junior/Old Adult.
  if (isYoungAdultMinistry(current)) {
    const shouldMoveUp = isJuniorAdultMinistry(suggested) || isOldAdultMinistry(suggested);
    return { isAgingOut: shouldMoveUp, suggestedMinistry: shouldMoveUp ? suggested : null };
  }

  // Youth & Kids: transition when age exceeds current max_age or civil status moves them to Junior/Old Adult
  const exceededMax = current.max_age !== null && current.max_age !== undefined && age > current.max_age;
  const movedByMarriage = isJuniorAdultMinistry(suggested) || isOldAdultMinistry(suggested);
  if (exceededMax || movedByMarriage) {
    return { isAgingOut: true, suggestedMinistry: suggested };
  }

  return { isAgingOut: false, suggestedMinistry: null };
}
