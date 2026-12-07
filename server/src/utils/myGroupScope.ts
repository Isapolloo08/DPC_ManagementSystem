import { db } from "../db/schema";

// The primary leader is stored as name/contact in the existing schema.
// Prefer the saved contact; use an exact name only for legacy rows without one.
// Assistant member IDs and enrollment IDs refer to members, never users.
export const MY_GROUP_LEADER_SCOPE = `EXISTS (
  SELECT 1 FROM users account
  LEFT JOIN members linked ON linked.user_id = account.id
  WHERE account.id = $1 AND (
    (
      NULLIF(LOWER(TRIM(g.leader_contact)), '') IN (
        NULLIF(LOWER(TRIM(account.email)), ''), NULLIF(LOWER(TRIM(account.username)), ''),
        NULLIF(LOWER(TRIM(linked.contact_email)), ''), NULLIF(LOWER(TRIM(linked.contact_phone)), '')
      )
      OR (
        NULLIF(TRIM(g.leader_contact), '') IS NULL
        AND NULLIF(LOWER(TRIM(g.leader_name)), '') IN (
          NULLIF(LOWER(TRIM(account.name)), ''),
          NULLIF(LOWER(TRIM(linked.first_name || ' ' || linked.last_name)), '')
        )
        AND NOT EXISTS (
          SELECT 1 FROM users other_account
          LEFT JOIN members other_linked ON other_linked.user_id = other_account.id
          WHERE other_account.id <> account.id
            AND LOWER(TRIM(g.leader_name)) IN (
              LOWER(TRIM(other_account.name)), LOWER(TRIM(other_linked.first_name || ' ' || other_linked.last_name))
            )
        )
      )
    )
    OR g.assistant_leader_id = linked.id
    OR (
      g.assistant_leader_id IS NULL AND (
        NULLIF(LOWER(TRIM(g.assistant_leader_contact)), '') IN (
          NULLIF(LOWER(TRIM(account.email)), ''), NULLIF(LOWER(TRIM(account.username)), ''),
          NULLIF(LOWER(TRIM(linked.contact_email)), ''), NULLIF(LOWER(TRIM(linked.contact_phone)), '')
        )
        OR (
          NULLIF(TRIM(g.assistant_leader_contact), '') IS NULL
          AND NULLIF(LOWER(TRIM(g.assistant_leader_name)), '') IN (
            NULLIF(LOWER(TRIM(account.name)), ''),
            NULLIF(LOWER(TRIM(linked.first_name || ' ' || linked.last_name)), '')
          )
          AND NOT EXISTS (
            SELECT 1 FROM users other_account
            LEFT JOIN members other_linked ON other_linked.user_id = other_account.id
            WHERE other_account.id <> account.id
              AND LOWER(TRIM(g.assistant_leader_name)) IN (
                LOWER(TRIM(other_account.name)), LOWER(TRIM(other_linked.first_name || ' ' || other_linked.last_name))
              )
          )
        )
      )
    )
  )
)`;

export const MY_GROUP_SCOPE = `(${MY_GROUP_LEADER_SCOPE} OR EXISTS (
  SELECT 1 FROM members linked
  JOIN bible_study_members enrollment ON enrollment.member_id = linked.id
  WHERE linked.user_id = $1 AND enrollment.group_id = g.id
    AND COALESCE(enrollment.status, 'active') = 'active'
))`;

/**
 * Fast, semantically equivalent resolver for MY_GROUP_SCOPE that avoids
 * nested O(G x U x M) correlated subqueries on every bible_study_groups row.
 */
export async function getMyGroupIds(userId: number): Promise<number[]> {
  const accountRows = await db.all<{
    email: string | null;
    username: string | null;
    name: string | null;
    member_id: number | null;
    contact_email: string | null;
    contact_phone: string | null;
    full_name: string | null;
  }>(
    `SELECT u.email, u.username, u.name,
            m.id AS member_id, m.contact_email, m.contact_phone,
            NULLIF(TRIM(COALESCE(m.first_name, '') || ' ' || COALESCE(m.last_name, '')), '') AS full_name
     FROM users u
     LEFT JOIN members m ON m.user_id = u.id
     WHERE u.id = $1`,
    [userId]
  );

  if (accountRows.length === 0) return [];

  const norm = (v?: string | null) => (v ? v.trim().toLowerCase() : "");
  const contacts = Array.from(
    new Set(
      accountRows
        .flatMap((r) => [norm(r.email), norm(r.username), norm(r.contact_email), norm(r.contact_phone)])
        .filter(Boolean)
    )
  );
  const names = Array.from(
    new Set(accountRows.flatMap((r) => [norm(r.name), norm(r.full_name)]).filter(Boolean))
  );
  const memberIds = Array.from(
    new Set(accountRows.map((r) => r.member_id).filter((id): id is number => typeof id === "number" && id > 0))
  );

  // 1. Direct fast matches: enrolled member, assistant_leader_id, or contact match
  const matchedIds = new Set<number>();

  const [enrolledRows, contactOrAssistantRows, legacyNameRows] = await Promise.all([
    memberIds.length > 0
      ? db.all<{ group_id: number }>(
          `SELECT DISTINCT bsm.group_id
           FROM bible_study_members bsm
           JOIN bible_study_groups g ON g.id = bsm.group_id
           WHERE bsm.member_id = ANY($1::int[])
             AND COALESCE(bsm.status, 'active') = 'active'
             AND COALESCE(g.status, 'active') = 'active'`,
          [memberIds]
        )
      : Promise.resolve([]),
    contacts.length > 0 || memberIds.length > 0
      ? db.all<{ id: number }>(
          `SELECT g.id
           FROM bible_study_groups g
           WHERE COALESCE(g.status, 'active') = 'active'
             AND (
               ($1::int[] IS NOT NULL AND g.assistant_leader_id = ANY($1::int[]))
               OR ($2::text[] IS NOT NULL AND (
                 LOWER(TRIM(COALESCE(g.leader_contact, ''))) = ANY($2::text[])
                 OR (g.assistant_leader_id IS NULL AND LOWER(TRIM(COALESCE(g.assistant_leader_contact, ''))) = ANY($2::text[]))
               ))
             )`,
          [memberIds.length > 0 ? memberIds : null, contacts.length > 0 ? contacts : null]
        )
      : Promise.resolve([]),
    names.length > 0
      ? db.all<{ id: number; leader_name: string | null; leader_contact: string | null; assistant_leader_id: number | null; assistant_leader_name: string | null; assistant_leader_contact: string | null }>(
          `SELECT g.id, g.leader_name, g.leader_contact, g.assistant_leader_id, g.assistant_leader_name, g.assistant_leader_contact
           FROM bible_study_groups g
           WHERE COALESCE(g.status, 'active') = 'active'
             AND (
               (NULLIF(TRIM(g.leader_contact), '') IS NULL AND LOWER(TRIM(COALESCE(g.leader_name, ''))) = ANY($1::text[]))
               OR (g.assistant_leader_id IS NULL AND NULLIF(TRIM(g.assistant_leader_contact), '') IS NULL AND LOWER(TRIM(COALESCE(g.assistant_leader_name, ''))) = ANY($1::text[]))
             )`,
          [names]
        )
      : Promise.resolve([]),
  ]);

  for (const r of enrolledRows) matchedIds.add(r.group_id);
  for (const r of contactOrAssistantRows) matchedIds.add(r.id);

  // 2. Only check name uniqueness if a legacy contact-less group actually matched by name
  const remainingLegacy = legacyNameRows.filter((g) => !matchedIds.has(g.id));
  if (remainingLegacy.length > 0) {
    const candidateNames = Array.from(
      new Set(
        remainingLegacy
          .flatMap((g) => [
            !g.leader_contact?.trim() ? norm(g.leader_name) : "",
            !g.assistant_leader_id && !g.assistant_leader_contact?.trim() ? norm(g.assistant_leader_name) : "",
          ])
          .filter((n) => n && names.includes(n))
      )
    );
    if (candidateNames.length > 0) {
      const conflicts = await db.all<{ conflict_name: string }>(
        `SELECT DISTINCT LOWER(TRIM(other_account.name)) AS conflict_name
         FROM users other_account
         WHERE other_account.id <> $1 AND LOWER(TRIM(other_account.name)) = ANY($2::text[])
         UNION
         SELECT DISTINCT LOWER(TRIM(COALESCE(other_linked.first_name, '') || ' ' || COALESCE(other_linked.last_name, ''))) AS conflict_name
         FROM members other_linked
         WHERE other_linked.user_id IS NOT NULL AND other_linked.user_id <> $1
           AND LOWER(TRIM(COALESCE(other_linked.first_name, '') || ' ' || COALESCE(other_linked.last_name, ''))) = ANY($2::text[])`,
        [userId, candidateNames]
      );
      const conflictSet = new Set(conflicts.map((c) => norm(c.conflict_name)));
      for (const g of remainingLegacy) {
        const leaderMatch = !g.leader_contact?.trim() && names.includes(norm(g.leader_name)) && !conflictSet.has(norm(g.leader_name));
        const asstMatch =
          !g.assistant_leader_id &&
          !g.assistant_leader_contact?.trim() &&
          names.includes(norm(g.assistant_leader_name)) &&
          !conflictSet.has(norm(g.assistant_leader_name));
        if (leaderMatch || asstMatch) matchedIds.add(g.id);
      }
    }
  }

  return Array.from(matchedIds);
}
