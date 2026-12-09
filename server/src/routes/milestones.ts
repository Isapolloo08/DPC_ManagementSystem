import { Router, Request, Response } from "express";
import { db, cleanDbConnectionString } from "../db/schema";
import { createCloudClient, getCloudDbUrl } from "../db/cloudSyncService";
import { authMiddleware, AuthRequest, requireRoles, logAuditAction } from "../middleware/auth";
import { emitRealtimeEvent } from "../socket";

const router = Router();

/**
 * Best-effort real-time mirror of church_milestones to the configured Cloud DB
 * (e.g. Neon / Render) when running on an Electron Local Master instance.
 * Safe offline: never fails the local admin request if cloud is unreachable.
 */
async function mirrorMilestonesToCloud(): Promise<boolean> {
  try {
    const cloudUrl = await getCloudDbUrl();
    if (!cloudUrl) return false;

    const activeUrl = cleanDbConnectionString(process.env.DATABASE_URL || "");
    if (activeUrl && activeUrl === cloudUrl) return true;

    const localRows = await db.all<{
      id: number;
      year: number | null;
      title: string;
      description: string;
      photo_url: string | null;
      photo_alt: string | null;
      photo_caption: string | null;
      is_present: boolean;
      is_published: boolean;
      sort_order: number;
      created_at: string;
      updated_at: string;
    }>(
      `SELECT id, year, title, description, photo_url, photo_alt, photo_caption,
              is_present, is_published, sort_order, created_at, updated_at
       FROM church_milestones
       ORDER BY id ASC`
    );

    const cloudSql = createCloudClient(cloudUrl);
    try {
      await cloudSql.begin(async (tx: any) => {
        await tx.unsafe(`
          CREATE TABLE IF NOT EXISTS church_milestones (
            id SERIAL PRIMARY KEY,
            year INTEGER,
            title VARCHAR(200) NOT NULL,
            description TEXT NOT NULL,
            photo_url TEXT,
            photo_alt VARCHAR(255),
            photo_caption VARCHAR(300),
            is_present BOOLEAN NOT NULL DEFAULT FALSE,
            is_published BOOLEAN NOT NULL DEFAULT TRUE,
            sort_order INTEGER NOT NULL DEFAULT 0,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
          )
        `);
        await tx.unsafe("DELETE FROM church_milestones");
        for (const row of localRows) {
          await tx.unsafe(
            `INSERT INTO church_milestones (
               id, year, title, description, photo_url, photo_alt, photo_caption,
               is_present, is_published, sort_order, created_at, updated_at
             )
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
            [
              row.id,
              row.year,
              row.title,
              row.description,
              row.photo_url,
              row.photo_alt,
              row.photo_caption,
              Boolean(row.is_present),
              Boolean(row.is_published),
              row.sort_order ?? 0,
              row.created_at,
              row.updated_at,
            ]
          );
        }
        await tx.unsafe(
          "SELECT setval(pg_get_serial_sequence('church_milestones', 'id'), COALESCE((SELECT MAX(id) FROM church_milestones), 1), true)"
        );
      });
      console.log(`[milestones] Mirrored ${localRows.length} milestone(s) to Cloud DB.`);
      return true;
    } finally {
      await cloudSql.end({ timeout: 5 }).catch(() => {});
    }
  } catch (err: any) {
    console.warn("[milestones] Cloud mirror skipped:", err?.message || err);
    return false;
  }
}

const SAFE_PHOTO_URL_RE = /^(https?:\/\/|\/|data:image\/(png|jpe?g|webp|gif);base64,)/i;
const MAX_PHOTO_URL_LENGTH = 6 * 1024 * 1024; // 6 MB base64 cap

function parseId(value: unknown): number | null {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : null;
}

function parseNullableString(value: unknown, maxLen: number): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  const trimmed = String(value).trim();
  if (!trimmed) return null;
  return trimmed.slice(0, maxLen);
}

export interface ValidatedMilestoneInput {
  year?: number | null;
  title?: string;
  description?: string;
  photo_url?: string | null;
  photo_alt?: string | null;
  photo_caption?: string | null;
  is_present?: boolean;
  is_published?: boolean;
  sort_order?: number;
}

export function validateMilestoneInput(
  body: Record<string, unknown>,
  partial = false
): { error: string | null; data?: ValidatedMilestoneInput } {
  const title = body.title !== undefined ? String(body.title ?? "").trim() : undefined;
  if (!partial && (!title || title.length > 200)) {
    return { error: "Milestone title is required (max 200 characters)." };
  }
  if (partial && title !== undefined && (!title || title.length > 200)) {
    return { error: "Milestone title cannot be empty (max 200 characters)." };
  }

  const description = body.description !== undefined ? String(body.description ?? "").trim() : undefined;
  if (!partial && (!description || description.length > 4000)) {
    return { error: "Milestone description is required (max 4000 characters)." };
  }
  if (partial && description !== undefined && (!description || description.length > 4000)) {
    return { error: "Milestone description cannot be empty (max 4000 characters)." };
  }

  const isPresent = body.is_present !== undefined ? Boolean(body.is_present) : partial ? undefined : false;
  const isPublished = body.is_published !== undefined ? Boolean(body.is_published) : partial ? undefined : true;

  let year: number | null | undefined = undefined;
  if (isPresent === true) {
    year = null;
  } else if (body.year !== undefined) {
    if (body.year === null || body.year === "") {
      year = null;
    } else {
      const parsedYear = Number(body.year);
      if (!Number.isInteger(parsedYear) || parsedYear < 1800 || parsedYear > 2200) {
        return { error: "Year must be a valid 4-digit year between 1800 and 2200." };
      }
      year = parsedYear;
    }
  }

  let photoUrl: string | null | undefined = undefined;
  if (body.photo_url !== undefined) {
    if (body.photo_url === null || String(body.photo_url).trim() === "") {
      photoUrl = null;
    } else {
      const rawUrl = String(body.photo_url).trim();
      if (rawUrl.length > MAX_PHOTO_URL_LENGTH) {
        return { error: "Photo is too large. Please choose a smaller image (under 4 MB)." };
      }
      if (!SAFE_PHOTO_URL_RE.test(rawUrl)) {
        return { error: "Photo URL must start with https://, http://, /, or be a valid uploaded image." };
      }
      photoUrl = rawUrl;
    }
  }

  const photoAlt = parseNullableString(body.photo_alt, 255);
  const photoCaption = parseNullableString(body.photo_caption, 300);

  let sortOrder: number | undefined = undefined;
  if (body.sort_order !== undefined && body.sort_order !== null && body.sort_order !== "") {
    const parsedOrder = Number(body.sort_order);
    if (!Number.isInteger(parsedOrder) || parsedOrder < -100000 || parsedOrder > 100000) {
      return { error: "Invalid sort_order value." };
    }
    sortOrder = parsedOrder;
  }

  return {
    error: null,
    data: {
      year,
      title,
      description,
      photo_url: photoUrl,
      photo_alt: photoAlt,
      photo_caption: photoCaption,
      is_present: isPresent,
      is_published: isPublished,
      sort_order: sortOrder,
    },
  };
}

const ORDER_BY_SQL = "ORDER BY is_present ASC, sort_order ASC, year ASC NULLS LAST, id ASC";

// Public endpoint (no auth required, CORS open globally) for the DPC Landing Page
router.get("/", async (_req: Request, res: Response) => {
  try {
    const items = await db.all(
      `SELECT id, year, title, description, photo_url, photo_alt, photo_caption,
              is_present, is_published, sort_order, created_at, updated_at
       FROM church_milestones
       WHERE is_published = TRUE
       ${ORDER_BY_SQL}`
    );
    return res.json(items);
  } catch {
    return res.status(500).json({ error: "Unable to load church milestones." });
  }
});

// Admin endpoints (protected with Admin / IT Admin / Pastor staff auth)
router.get("/admin", authMiddleware, requireRoles("Admin", "IT Admin", "Pastor"), async (_req: AuthRequest, res: Response) => {
  try {
    const items = await db.all(
      `SELECT id, year, title, description, photo_url, photo_alt, photo_caption,
              is_present, is_published, sort_order, created_at, updated_at
       FROM church_milestones
       ${ORDER_BY_SQL}`
    );
    return res.json(items);
  } catch {
    return res.status(500).json({ error: "Unable to load church milestones." });
  }
});

router.post("/", authMiddleware, requireRoles("Admin", "IT Admin", "Pastor"), async (req: AuthRequest, res: Response) => {
  const parsed = validateMilestoneInput(req.body || {}, false);
  if (parsed.error || !parsed.data) {
    return res.status(400).json({ error: parsed.error });
  }
  const d = parsed.data;
  try {
    let sortOrder = d.sort_order;
    if (sortOrder === undefined) {
      const maxRow = await db.get<{ next_order: number }>(
        "SELECT COALESCE(MAX(sort_order), 0) + 10 AS next_order FROM church_milestones"
      );
      sortOrder = Number(maxRow?.next_order || 10);
    }

    const created = await db.get(
      `INSERT INTO church_milestones (
         year, title, description, photo_url, photo_alt, photo_caption,
         is_present, is_published, sort_order
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       RETURNING id, year, title, description, photo_url, photo_alt, photo_caption,
                 is_present, is_published, sort_order, created_at, updated_at`,
      [
        d.is_present ? null : (d.year ?? null),
        d.title,
        d.description,
        d.photo_url ?? null,
        d.photo_alt ?? null,
        d.photo_caption ?? null,
        Boolean(d.is_present),
        d.is_published ?? true,
        sortOrder,
      ]
    );

    await logAuditAction(
      req.user?.id || null,
      "CREATE_MILESTONE",
      "church_milestones",
      created?.id || null,
      `Created church milestone: ${d.title}`
    );
    await mirrorMilestonesToCloud();
    emitRealtimeEvent("milestones:changed", { id: created?.id });
    return res.status(201).json(created);
  } catch {
    return res.status(500).json({ error: "Unable to create milestone." });
  }
});

router.put("/:id", authMiddleware, requireRoles("Admin", "IT Admin", "Pastor"), async (req: AuthRequest, res: Response) => {
  const id = parseId(req.params.id);
  if (!id) return res.status(400).json({ error: "Invalid milestone ID." });

  const parsed = validateMilestoneInput(req.body || {}, true);
  if (parsed.error || !parsed.data) {
    return res.status(400).json({ error: parsed.error });
  }
  const d = parsed.data;

  try {
    const existing = await db.get<{ id: number; title: string }>(
      "SELECT id, title FROM church_milestones WHERE id = $1",
      [id]
    );
    if (!existing) return res.status(404).json({ error: "Milestone not found." });

    const updates: string[] = [];
    const params: unknown[] = [];
    const addField = (col: string, val: unknown) => {
      if (val !== undefined) {
        params.push(val);
        updates.push(`${col} = $${params.length}`);
      }
    };

    addField("year", d.year);
    addField("title", d.title);
    addField("description", d.description);
    addField("photo_url", d.photo_url);
    addField("photo_alt", d.photo_alt);
    addField("photo_caption", d.photo_caption);
    addField("is_present", d.is_present);
    addField("is_published", d.is_published);
    addField("sort_order", d.sort_order);

    if (!updates.length) return res.status(400).json({ error: "No changes provided." });
    params.push(id);

    const updated = await db.get(
      `UPDATE church_milestones
       SET ${updates.join(", ")}, updated_at = CURRENT_TIMESTAMP
       WHERE id = $${params.length}
       RETURNING id, year, title, description, photo_url, photo_alt, photo_caption,
                 is_present, is_published, sort_order, created_at, updated_at`,
      params
    );

    await logAuditAction(
      req.user?.id || null,
      "UPDATE_MILESTONE",
      "church_milestones",
      id,
      `Updated church milestone: ${d.title || existing.title}`
    );
    await mirrorMilestonesToCloud();
    emitRealtimeEvent("milestones:changed", { id });
    return res.json(updated);
  } catch {
    return res.status(500).json({ error: "Unable to update milestone." });
  }
});

router.delete("/:id", authMiddleware, requireRoles("Admin", "IT Admin", "Pastor"), async (req: AuthRequest, res: Response) => {
  const id = parseId(req.params.id);
  if (!id) return res.status(400).json({ error: "Invalid milestone ID." });

  try {
    const existing = await db.get<{ id: number; title: string }>(
      "SELECT id, title FROM church_milestones WHERE id = $1",
      [id]
    );
    if (!existing) return res.status(404).json({ error: "Milestone not found." });

    await db.run("DELETE FROM church_milestones WHERE id = $1", [id]);
    await logAuditAction(
      req.user?.id || null,
      "DELETE_MILESTONE",
      "church_milestones",
      id,
      `Deleted church milestone: ${existing.title}`
    );
    await mirrorMilestonesToCloud();
    emitRealtimeEvent("milestones:changed", { id });
    return res.json({ message: "Milestone deleted." });
  } catch {
    return res.status(500).json({ error: "Unable to delete milestone." });
  }
});

export default router;
