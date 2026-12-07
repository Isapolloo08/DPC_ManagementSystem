import { parsePagination, validatePagination } from "../utils/pagination";
import { Router, Request, Response } from "express";
import bcrypt from "bcryptjs";
import { db } from "../db/schema";
import { authMiddleware, AuthRequest, requireRoles, logAuditAction } from "../middleware/auth";
import { cache, cacheMiddleware } from "../utils/cache";

const router = Router();

// List all roles (Cached for 10 minutes with ETag)
router.get("/roles", cacheMiddleware("roles", 600), async (req: Request, res: Response) => {
  try {
    const roles = await db.all(`
      SELECT r.*, COUNT(u.id) as user_count
      FROM roles r
      LEFT JOIN users u ON r.id = u.role_id
      GROUP BY r.id
      ORDER BY r.id ASC
    `);

    const roleDescriptions: Record<string, string> = {
      "Admin": "Root / Super Administrator: full system control, database recovery, server configuration, user account management, and security infrastructure.",
      "Pastor": "Senior Pastor & Church Executive: pastoral oversight, discipleship leadership, member directories, Sunday attendance, ministries, and events.",
      "Coordinator": "Ministry department leader: manages age-bracket ministries, events, volunteer assignments, and discipleship curriculum.",
      "Leader": "Small group / Ministry leader: leads Bible study groups, records discipleship progress, and facilitates group fellowship.",
      "Volunteer": "Ministry helper: facilitates Sunday check-ins, attendance tracking, and event logistics.",
      "Member": "Regular church attendee / covenant member: views community announcements, registers for events, and joins Bible studies."
    };

    const formatted = roles.map(r => ({
      ...r,
      user_count: Number(r.user_count || 0),
      description: roleDescriptions[r.name] || "Standard role access"
    }));

    res.json(formatted);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// List users with filtering (Accessible to authenticated staff/leaders for lookups)
router.get("/users", authMiddleware, validatePagination, async (req: AuthRequest, res: Response) => {
  try {
    const { role_id, role_name, search, page, limit } = req.query;

    let whereClause = " WHERE 1=1";
    const params: any[] = [];

    if (req.query.eligible_leaders === "true") whereClause += " AND r.name IN ('Coordinator', 'Leader', 'Pastor')";
    if (role_id) {
      params.push(role_id);
      whereClause += ` AND u.role_id = $${params.length}`;
    }

    if (role_name && typeof role_name === "string") {
      params.push(role_name);
      whereClause += String(role_name).toLowerCase() === 'admin' ? ` AND r.name IN ('Admin', 'IT Admin')` : ` AND LOWER(r.name) = LOWER($${params.length})`;
      if (String(role_name).toLowerCase() === 'admin') params.pop();
    }

    if (search && typeof search === "string") {
      params.push(`%${search}%`);
      const pIdx = params.length;
      whereClause += ` AND (u.name ILIKE $${pIdx} OR u.email ILIKE $${pIdx} OR (u.username IS NOT NULL AND u.username ILIKE $${pIdx}) OR r.name ILIKE $${pIdx} OR CONCAT_WS(' ', m.first_name, m.last_name) ILIKE $${pIdx} OR EXISTS (SELECT 1 FROM user_ministries um JOIN ministries min ON min.id = um.ministry_id WHERE um.user_id = u.id AND min.name ILIKE $${pIdx}))`;
    }

    const { enabled: isPaginated, page: requestedPage, limit: curLimit } = parsePagination(req.query);
    let curPage = requestedPage;
    let totalCount = 0;

    if (isPaginated) {
      const countRes = await db.get<{ total: string | number }>(`
        SELECT COUNT(*) as total
        FROM users u
        JOIN roles r ON u.role_id = r.id
        LEFT JOIN members m ON m.user_id = u.id
        ${whereClause}
      `, params);
      totalCount = parseInt(String(countRes?.total || 0), 10);
      curPage = Math.min(curPage, Math.max(1, Math.ceil(totalCount / curLimit)));
    }

    let query = `
      SELECT u.id, u.name, u.username, u.email, u.role_id, u.created_at,
             r.name as role_name,
             m.id as member_id, m.first_name as member_first_name, m.last_name as member_last_name,
             m.contact_phone, m.contact_email,
             m.status as member_status, m.birthdate as member_birthdate
      FROM users u
      JOIN roles r ON u.role_id = r.id
      LEFT JOIN members m ON m.user_id = u.id
      ${whereClause}
      ORDER BY u.role_id ASC, u.name ASC, u.id ASC
    `;

    let users: any[] = [];
    if (isPaginated) {
      const offset = (curPage - 1) * curLimit;
      const paginatedParams = [...params, curLimit, offset];
      query += ` LIMIT $${params.length + 1} OFFSET $${params.length + 2}`;
      users = await db.all(query, paginatedParams);
    } else {
      users = await db.all(query, params);
    }

    const userIds = users.map(u => u.id);
    let allUserMinistries: any[] = [];
    if (userIds.length > 0) {
      allUserMinistries = await db.all(`
        SELECT um.user_id, m.id, m.name, m.color
        FROM user_ministries um
        JOIN ministries m ON um.ministry_id = m.id
        WHERE um.user_id = ANY($1)
      `, [userIds]);
    }

    // Group user ministries in memory
    const ministriesByUser = new Map<number, any[]>();
    for (const um of allUserMinistries) {
      const uId = um.user_id;
      if (!ministriesByUser.has(uId)) ministriesByUser.set(uId, []);
      ministriesByUser.get(uId)!.push({ id: um.id, name: um.name, color: um.color });
    }

    const formatted = users.map((u) => ({
      ...u,
      contact_phone: u.contact_phone || null,
      contact_email: u.contact_email || u.email,
      ministries: ministriesByUser.get(u.id) || [],
      linked_member_name: u.member_first_name ? `${u.member_first_name} ${u.member_last_name}` : null
    }));

    if (isPaginated) {
      const counts = await db.all<{ role: string; count: string }>("SELECT LOWER(r.name) AS role, COUNT(*) AS count FROM users u JOIN roles r ON r.id = u.role_id GROUP BY r.name");
      const summary: Record<string, number> = { total: 0 };
      for (const row of counts) { const role = row.role === "it admin" ? "admin" : row.role; summary[role] = (summary[role] || 0) + Number(row.count); summary.total += Number(row.count); }
      res.json({
        summary,
        data: formatted,
        pagination: {
          total: totalCount,
          page: curPage,
          limit: curLimit,
          totalPages: Math.ceil(totalCount / curLimit) || 1
        }
      });
    } else {
      res.json(formatted);
    }
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Get user by ID (Admin and Pastor)
router.get("/users/:id", authMiddleware, requireRoles("Pastor"), async (req: AuthRequest, res: Response) => {
  try {
    const id = req.params.id;
    const user = await db.get(`
      SELECT u.id, u.name, u.username, u.email, u.role_id, u.created_at,
             r.name as role_name,
             m.id as member_id, m.first_name as member_first_name, m.last_name as member_last_name
      FROM users u
      JOIN roles r ON u.role_id = r.id
      LEFT JOIN members m ON m.user_id = u.id
      WHERE u.id = $1
    `, [id]);

    if (!user) return res.status(404).json({ error: "User not found" });

    const ministries = await db.all(`
      SELECT m.id, m.name, m.color
      FROM user_ministries um
      JOIN ministries m ON um.ministry_id = m.id
      WHERE um.user_id = $1
    `, [user.id]);

    res.json({
      ...user,
      ministries,
      linked_member_name: user.member_first_name ? `${user.member_first_name} ${user.member_last_name}` : null
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Create user (Admin and Pastor)
router.post("/users", authMiddleware, requireRoles("Pastor"), async (req: AuthRequest, res: Response) => {
  try {
    const { name, username, email, password, role_id, ministry_ids, member_id } = req.body;

    if (!name || !name.trim()) return res.status(400).json({ error: "Name is required" });
    const trimmedEmail = (email && typeof email === "string" && email.trim()) ? email.trim().toLowerCase() : null;
    if (trimmedEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      return res.status(400).json({ error: "Invalid email format" });
    }
    if (!password || password.length < 6) return res.status(400).json({ error: "Password must be at least 6 characters" });
    if (!role_id) return res.status(400).json({ error: "Role is required" });

    // Validate target role
    const targetRole = await db.get("SELECT id, name FROM roles WHERE id = $1", [Number(role_id)]);
    if (!targetRole) return res.status(400).json({ error: "Invalid role selected" });

    // Hierarchy protection: Pastor cannot create Admin or Pastor accounts
    if (req.user?.role_name === "Pastor" && (targetRole.name === "Admin" || targetRole.name === "Pastor" || targetRole.name === "IT Admin")) {
      return res.status(403).json({ error: "Access denied. Pastors can only create Coordinator, Leader, Volunteer, or Member accounts." });
    }

    const cleanUsername = (username && typeof username === "string" && username.trim()) 
      ? username.trim().toLowerCase().replace(/[^a-z0-9._-]/g, "")
      : (trimmedEmail ? trimmedEmail.split("@")[0].replace(/[^a-z0-9._-]/g, "") : name.trim().toLowerCase().replace(/[^a-z0-9]/g, "."));

    if (trimmedEmail) {
      const existingEmail = await db.get("SELECT id FROM users WHERE LOWER(email) = LOWER($1)", [trimmedEmail]);
      if (existingEmail) return res.status(400).json({ error: "A user with this email already exists" });
    }

    if (cleanUsername) {
      const existingUser = await db.get("SELECT id FROM users WHERE LOWER(username) = LOWER($1)", [cleanUsername]);
      if (existingUser) return res.status(400).json({ error: "A user with this username already exists" });
    }

    if (member_id) {
      const memberRow = await db.get<{ id: number; user_id: number | null }>(
        "SELECT id, user_id FROM members WHERE id = $1",
        [Number(member_id)]
      );
      if (!memberRow) return res.status(400).json({ error: "Selected church member was not found." });
      if (memberRow.user_id) {
        return res.status(409).json({ error: "This church member is already linked to an existing user account." });
      }
    }

    const passwordHash = bcrypt.hashSync(password, 10);

    const result = await db.run(`
      INSERT INTO users (name, username, email, password_hash, temp_password, role_id)
      VALUES ($1, $2, $3, $4, $5, $6)
      RETURNING id
    `, [name.trim(), cleanUsername || null, trimmedEmail || null, passwordHash, password.trim(), Number(role_id)]);

    const newUserId = result.lastInsertRowid;

    // Link ministries if coordinator/volunteer
    if (Array.isArray(ministry_ids)) {
      for (const mId of ministry_ids) {
        if (mId) {
          await db.run("INSERT INTO user_ministries (user_id, ministry_id) VALUES ($1, $2) ON CONFLICT DO NOTHING", [newUserId, Number(mId)]);
        }
      }
    }

    // Link member profile if provided
    if (member_id) {
      await db.run("UPDATE members SET user_id = $1 WHERE id = $2", [newUserId, Number(member_id)]);
    }

    await logAuditAction(req.user?.id || null, "CREATE", "users", newUserId, `Created user account '${name.trim()}' (${cleanUsername || trimmedEmail || newUserId}) with role ${targetRole.name}`);

    res.status(201).json({ id: newUserId, message: "User account created successfully" });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Update user (Admin and Pastor)
router.put("/users/:id", authMiddleware, requireRoles("Pastor"), async (req: AuthRequest, res: Response) => {
  try {
    const id = req.params.id;
    const { name, username, email, password, role_id, ministry_ids, member_id } = req.body;

    const current = await db.get(`
      SELECT u.*, r.name as role_name 
      FROM users u 
      JOIN roles r ON u.role_id = r.id 
      WHERE u.id = $1
    `, [id]);
    if (!current) return res.status(404).json({ error: "User not found" });

    // Hierarchy protection: Pastor cannot modify Admin or Pastor accounts
    if (req.user?.role_name === "Pastor") {
      if (current.role_name === "Admin" || current.role_name === "Pastor" || current.role_name === "IT Admin") {
        return res.status(403).json({ error: "Access denied. Pastors cannot modify Admin or Pastor accounts." });
      }
      if (role_id !== undefined) {
        const targetRole = await db.get("SELECT id, name FROM roles WHERE id = $1", [Number(role_id)]);
        if (targetRole && (targetRole.name === "Admin" || targetRole.name === "Pastor" || targetRole.name === "IT Admin")) {
          return res.status(403).json({ error: "Access denied. Pastors cannot promote users to Admin or Pastor." });
        }
      }
    }

    if (name !== undefined && !name.trim()) {
      return res.status(400).json({ error: "Name cannot be empty" });
    }

    let trimmedEmail = current.email;
    if (email !== undefined) {
      trimmedEmail = (email && typeof email === "string" && email.trim()) ? email.trim().toLowerCase() : null;
      if (trimmedEmail) {
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) return res.status(400).json({ error: "Invalid email format" });
        if (!current.email || trimmedEmail !== current.email.toLowerCase()) {
          const duplicate = await db.get("SELECT id FROM users WHERE LOWER(email) = LOWER($1) AND id != $2", [trimmedEmail, id]);
          if (duplicate) return res.status(400).json({ error: "Another user already has this email" });
        }
      }
    }

    let cleanUsername = current.username;
    if (username !== undefined) {
      cleanUsername = (username && typeof username === "string" && username.trim()) ? username.trim().toLowerCase().replace(/[^a-z0-9._-]/g, "") : null;
      if (cleanUsername && cleanUsername !== current.username) {
        const duplicateUsername = await db.get("SELECT id FROM users WHERE LOWER(username) = LOWER($1) AND id != $2", [cleanUsername, id]);
        if (duplicateUsername) return res.status(400).json({ error: "Another user already has this username" });
      }
    }

    let newHash = current.password_hash;
    let tempPass = current.temp_password;
    if (password !== undefined && password.trim().length > 0) {
      if (password.trim().length < 6) return res.status(400).json({ error: "Password must be at least 6 characters" });
      newHash = bcrypt.hashSync(password.trim(), 10);
      tempPass = password.trim();
    }

    await db.run(`
      UPDATE users
      SET name = $1, username = $2, email = $3, password_hash = $4, temp_password = $5, role_id = $6
      WHERE id = $7
    `, [
      name !== undefined ? name.trim() : current.name,
      cleanUsername || null,
      trimmedEmail || null,
      newHash,
      tempPass,
      role_id !== undefined ? Number(role_id) : current.role_id,
      id
    ]);

    // Update ministry assignments
    if (Array.isArray(ministry_ids)) {
      await db.run("DELETE FROM user_ministries WHERE user_id = $1", [id]);
      for (const mId of ministry_ids) {
        if (mId) {
          await db.run("INSERT INTO user_ministries (user_id, ministry_id) VALUES ($1, $2) ON CONFLICT DO NOTHING", [Number(id), Number(mId)]);
        }
      }
    }

    // Update linked member
    if (member_id !== undefined) {
      if (member_id) {
        const memberRow = await db.get<{ id: number; user_id: number | null }>(
          "SELECT id, user_id FROM members WHERE id = $1",
          [Number(member_id)]
        );
        if (!memberRow) return res.status(400).json({ error: "Selected church member was not found." });
        if (memberRow.user_id && Number(memberRow.user_id) !== Number(id)) {
          return res.status(409).json({ error: "This church member is already linked to another user account." });
        }
      }
      await db.run("UPDATE members SET user_id = NULL WHERE user_id = $1", [id]);
      if (member_id) {
        await db.run("UPDATE members SET user_id = $1 WHERE id = $2", [Number(id), Number(member_id)]);
      }
    }

    await logAuditAction(req.user?.id || null, "UPDATE", "users", Number(id), `Updated user account '${name || current.name}'`);
    res.json({ message: "User account updated successfully" });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Reveal password for a user (Requires Admin authentication)
router.post("/users/:id/reveal-password", authMiddleware, requireRoles("Pastor"), async (req: AuthRequest, res: Response) => {
  try {
    const targetUserId = req.params.id;
    const { admin_password } = req.body;

    if (!admin_password || !admin_password.trim()) {
      return res.status(400).json({ error: "Administrator authentication password is required to reveal credentials" });
    }

    // Verify requesting admin's current password
    const adminUser = await db.get("SELECT id, name, password_hash FROM users WHERE id = $1", [req.user?.id]);
    const isPasswordValid = adminUser && (
      adminUser.password_hash?.startsWith("$2")
        ? bcrypt.compareSync(admin_password.trim(), adminUser.password_hash)
        : admin_password.trim() === adminUser.password_hash
    );

    if (!isPasswordValid) {
      return res.status(400).json({ error: "Incorrect administrator password. Authentication failed." });
    }

    // Fetch target user credentials
    const targetUser = await db.get(`
      SELECT u.id, u.name, u.username, u.email, u.temp_password, u.password_hash, r.name as role_name
      FROM users u
      JOIN roles r ON u.role_id = r.id
      WHERE u.id = $1
    `, [targetUserId]);

    if (!targetUser) {
      return res.status(404).json({ error: "Target user account not found" });
    }

    // Hierarchy protection: Only Super Admin (Admin) can reveal credentials for Admin or Pastor accounts
    const isTargetPrivileged = targetUser.role_name === "Admin" || targetUser.role_name === "Pastor" || targetUser.role_name === "IT Admin";
    if (isTargetPrivileged && req.user?.role_name !== "Admin" && req.user?.role_name !== "IT Admin") {
      return res.status(403).json({ error: "Access denied. Only a Super Admin can reveal credentials for this account." });
    }

    const hasPlainPassword = !!(targetUser.temp_password && targetUser.temp_password.trim());
    const revealedPassword = hasPlainPassword ? targetUser.temp_password.trim() : null;

    await logAuditAction(
      req.user!.id,
      "SECURITY_VERIFY",
      "users",
      Number(targetUserId),
      `Admin '${adminUser.name}' authenticated to view credentials for '${targetUser.name}' (${targetUser.email})`
    );

    res.json({
      success: true,
      user_id: targetUser.id,
      name: targetUser.name,
      username: targetUser.username,
      email: targetUser.email,
      role_name: targetUser.role_name,
      hasPlainPassword,
      password: revealedPassword,
      message: hasPlainPassword
        ? "Credentials successfully verified and revealed."
        : "This account's password was securely hashed (Bcrypt) and is not stored in plaintext. You can assign or reset a new password."
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Quick Reset Password for a user (Admin and Pastor)
router.post("/users/:id/reset-password", authMiddleware, requireRoles("Pastor"), async (req: AuthRequest, res: Response) => {
  try {
    const targetUserId = req.params.id;
    const { admin_password, new_password } = req.body;

    if (!admin_password || !admin_password.trim()) {
      return res.status(400).json({ error: "Administrator authentication password is required" });
    }
    if (!new_password || new_password.trim().length < 6) {
      return res.status(400).json({ error: "New password must be at least 6 characters" });
    }

    // Verify requesting admin's current password
    const adminUser = await db.get("SELECT id, name, password_hash FROM users WHERE id = $1", [req.user?.id]);
    const isPasswordValid = adminUser && (
      adminUser.password_hash?.startsWith("$2")
        ? bcrypt.compareSync(admin_password.trim(), adminUser.password_hash)
        : admin_password.trim() === adminUser.password_hash
    );

    if (!isPasswordValid) {
      return res.status(400).json({ error: "Incorrect administrator password. Authentication failed." });
    }

    const targetUser = await db.get(`
      SELECT u.id, u.name, u.email, r.name as role_name 
      FROM users u 
      JOIN roles r ON u.role_id = r.id 
      WHERE u.id = $1
    `, [targetUserId]);

    if (!targetUser) {
      return res.status(404).json({ error: "Target user not found" });
    }

    // Hierarchy protection: Only Super Admin (Admin) can reset password for Admin or Pastor accounts
    const isTargetPrivileged = targetUser.role_name === "Admin" || targetUser.role_name === "Pastor" || targetUser.role_name === "IT Admin";
    if (isTargetPrivileged && req.user?.role_name !== "Admin" && req.user?.role_name !== "IT Admin") {
      return res.status(403).json({ error: "Access denied. Only a Super Admin can reset password for this account." });
    }

    const newHash = bcrypt.hashSync(new_password.trim(), 10);
    await db.run("UPDATE users SET password_hash = $1, temp_password = $2 WHERE id = $3", [newHash, new_password.trim(), targetUserId]);

    await logAuditAction(
      req.user!.id,
      "UPDATE",
      "users",
      Number(targetUserId),
      `Admin '${adminUser.name}' reset password for user '${targetUser.name}'`
    );

    res.json({
      success: true,
      message: `Password for ${targetUser.name} has been reset successfully.`,
      new_password: new_password.trim()
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Delete user (Admin and Pastor)
router.delete("/users/:id", authMiddleware, requireRoles("Pastor"), async (req: AuthRequest, res: Response) => {
  try {
    const id = req.params.id;

    if (Number(id) === 1) {
      return res.status(403).json({ error: "Cannot delete root system administrator (ID 1)" });
    }
    if (req.user && req.user.id === Number(id)) {
      return res.status(403).json({ error: "Cannot delete your own active user account" });
    }

    const current = await db.get(`
      SELECT u.*, r.name as role_name 
      FROM users u 
      JOIN roles r ON u.role_id = r.id 
      WHERE u.id = $1
    `, [id]);
    if (!current) return res.status(404).json({ error: "User not found" });

    // Hierarchy protection: Pastor cannot delete Admin or Pastor accounts
    const isTargetPrivileged = current.role_name === "Admin" || current.role_name === "Pastor" || current.role_name === "IT Admin";
    if (isTargetPrivileged && req.user?.role_name !== "Admin" && req.user?.role_name !== "IT Admin") {
      return res.status(403).json({ error: "Access denied. Pastors cannot delete Admin or Pastor accounts." });
    }

    await db.run("UPDATE members SET user_id = NULL WHERE user_id = $1", [id]);
    await db.run("DELETE FROM user_ministries WHERE user_id = $1", [id]);
    await db.run("DELETE FROM users WHERE id = $1", [id]);

    await logAuditAction(req.user?.id || null, "DELETE", "users", Number(id), `Deleted user account: ${current.name} (${current.email})`);
    res.json({ message: `User '${current.name}' deleted successfully` });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

export default router;
