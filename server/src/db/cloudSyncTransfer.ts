import type { TableSyncConfig, SyncProgressUpdate } from "./cloudSyncService";

export interface SyncSql {
  unsafe(query: string, params?: any[]): Promise<any[]>;
}

const quote = (identifier: string) => `"${identifier.replace(/"/g, '""')}"`;
const selectColumn = (column: { column_name: string; data_type: string }) => column.data_type === "date"
  ? `${quote(column.column_name)}::text AS ${quote(column.column_name)}`
  : quote(column.column_name);

export async function transferTables(
  source: SyncSql,
  target: SyncSql,
  tables: TableSyncConfig[],
  direction: "push" | "pull",
  onProgress?: (update: SyncProgressUpdate) => void,
  signal?: AbortSignal
): Promise<{ totalRows: number; syncedTables: number }> {
  const deadline = Date.now() + 5 * 60 * 1000;
  const checkActive = () => {
    if (signal?.aborted) throw new Error("Cloud sync cancelled because the client disconnected. No transfer was committed.");
    if (Date.now() >= deadline) throw new Error("Cloud sync exceeded five minutes. No transfer was committed.");
  };
  checkActive();

  // Use the same lock ordering as member and relationship writes.
  if (tables.some(table=>table.name==='family_people')) {
    try {
      await target.unsafe('SELECT pg_advisory_xact_lock(170017)');
    } catch (err: any) {
      if (err?.code === "55P03") err._syncStep = "advisory_lock:family_people(170017)";
      throw err;
    }
  }

  // Fail before copying data if an unsupported schema difference remains.
  const columnQuery = `SELECT table_name, column_name, data_type FROM information_schema.columns
    WHERE table_schema = current_schema()`;
  const [sourceColumns, targetColumns] = await Promise.all([
    source.unsafe(columnQuery), target.unsafe(columnQuery)
  ]);
  const targetColumnSet = new Set(targetColumns.map(c => `${c.table_name}.${c.column_name}`));
  const sourceTableSet = new Set(sourceColumns.map(c => c.table_name));
  const targetTableSet = new Set(targetColumns.map(c => c.table_name));
  const invitationBoundary=sourceTableSet.has('invitation_sync_node') || targetTableSet.has('invitation_sync_node');
  if(invitationBoundary) {
    if(!sourceTableSet.has('invitation_sync_node')||!targetTableSet.has('invitation_sync_node')) throw new Error('Apply invitation synchronization migration 023 to both environments before Cloud Sync. No transfer was committed.');
    try {
      await target.unsafe('SELECT pg_advisory_xact_lock(237024)');
    } catch (err: any) {
      if (err?.code === "55P03") err._syncStep = "advisory_lock:invitation_sync(237024)";
      throw err;
    }
  }
  for (const { name } of tables) {
    if (!sourceTableSet.has(name) || !targetTableSet.has(name)) {
      throw new Error(`Cloud sync schema mismatch: table ${name} is missing. Apply the application migrations before retrying.`);
    }
    const missing = sourceColumns.filter(c => c.table_name === name && !targetColumnSet.has(`${name}.${c.column_name}`));
    if (missing.length) {
      throw new Error(`Cloud sync schema mismatch: ${missing.map(c => `${name}.${c.column_name}`).join(", ")} missing on destination. Apply the application migrations before retrying.`);
    }
  }

  // pg parses DATE as local-midnight Date objects; postgres.js uses a
  // different representation. Read calendar dates as ISO text on both sides
  // so identity matching and writes never apply a timezone conversion.
  await Promise.all([
    source.unsafe("SET LOCAL DateStyle = 'ISO, YMD'"),
    target.unsafe("SET LOCAL DateStyle = 'ISO, YMD'")
  ]);

  const foreignKeys = await source.unsafe(`
    SELECT child.relname AS table_name, attr.attname AS column_name,
           parent.relname AS referenced_table
    FROM pg_constraint fk
    JOIN pg_class child ON child.oid = fk.conrelid
    JOIN pg_namespace ns ON ns.oid = child.relnamespace
    JOIN pg_class parent ON parent.oid = fk.confrelid
    JOIN pg_attribute attr ON attr.attrelid = child.oid AND attr.attnum = fk.conkey[1]
    JOIN pg_attribute parent_attr ON parent_attr.attrelid = parent.oid AND parent_attr.attnum = fk.confkey[1]
    WHERE fk.contype = 'f' AND ns.nspname = current_schema()
      AND cardinality(fk.conkey) = 1 AND parent_attr.attname = 'id'
  `);
  const idMaps = new Map<string, Map<number, number>>();
  let totalRows = 0;

  for (const [index, config] of tables.entries()) {
    checkActive();
    // Invitation answers cross this boundary only through explicit per-submission Pull.
    if(invitationBoundary && config.name==='event_invitation_responses') continue;
    const table = quote(config.name);
    onProgress?.({ step: config.name, current: index, total: tables.length,
      percentage: Math.round(index / tables.length * 100), message: `Reading ${config.label}...` });
    // Connection settings and completion metadata belong to each server.
    const filter = config.name === "system_settings" ? " WHERE LEFT(key, 6) <> 'cloud_' AND LEFT(key,16) <> 'invitation_sync_'" : "";
    const columns = sourceColumns.filter(column => column.table_name === config.name);
    const sourceRows = await source.unsafe(`SELECT ${columns.map(selectColumn).join(", ")} FROM ${table}${filter}${config.isSerial ? " ORDER BY id" : ""}`);
    let rows = sourceRows.map(row => ({ ...row }));
    const sourceProtected=new Set<string>();
    if(invitationBoundary&&config.name==='event_registrations') {
      const protectedRows=await source.unsafe('SELECT DISTINCT event_id,member_id FROM event_invitation_responses WHERE member_id IS NOT NULL');
      for(const p of protectedRows) sourceProtected.add(p.event_id+':'+p.member_id);
    }
    for (const fk of foreignKeys.filter(f => f.table_name === config.name)) {
      const mapping = idMaps.get(fk.referenced_table);
      if (mapping) for (const row of rows) {
        const value = row[fk.column_name];
        if (value != null && mapping.has(value)) row[fk.column_name] = mapping.get(value);
      }
    }
    if (config.name === "family_relationships") for (const row of rows) {
      if (row.kind === "spouse" && row.from_person_id > row.to_person_id) [row.from_person_id,row.to_person_id] = [row.to_person_id,row.from_person_id];
    }
    if(invitationBoundary && config.name==='event_registrations') {
      const protectedRows=await target.unsafe('SELECT DISTINCT event_id,member_id FROM event_invitation_responses WHERE member_id IS NOT NULL');
      const protectedKeys=new Set(protectedRows.map(r=>r.event_id+':'+r.member_id));
      const registrations=await target.unsafe('SELECT event_id,member_id,status FROM event_registrations');
      rows=rows.filter((r,index)=>{
        if(!protectedKeys.has(r.event_id+':'+r.member_id)&&!sourceProtected.has(sourceRows[index].event_id+':'+sourceRows[index].member_id)) return true;
        const existing=registrations.find(e=>e.event_id===r.event_id&&e.member_id===r.member_id);
        // Actual attendance decisions may transfer; a planned answer never creates or overwrites RSVP.
        if(existing&&['attended','checked_in','absent','excused'].includes(existing.status)) {r.status=existing.status;return true;}
        if(['attended','checked_in','absent','excused'].includes(r.status)) return true;
        if(!existing) return false;
        r.status=existing.status;return true;
      });
    }

    // Natural-key matches retain the destination ID. Allocate a new ID when a
    // different destination entity already occupies the incoming numeric ID.
    // Users can have no email, so match by either unique account identifier.
    const stableIdentity=invitationBoundary && ['events','members'].includes(config.name);
    const identityColumns = stableIdentity ? ['sync_identity'] : config.name === "users" ? ["email", "username"]
      : config.name === "family_people" ? ["stable_key", "member_id", "household_id", "household_entry_key"]
      : config.conflictTarget.split(",").map(c => c.trim());
    if (config.isSerial) {
      const mapping = new Map<number, number>();
      idMaps.set(config.name, mapping);
      if (config.conflictTarget !== "id" || stableIdentity) {
        const existingColumns = ["id", ...identityColumns,...(invitationBoundary&&config.name==='event_invitation_links'?['sync_identity']:[])].map(key =>
          targetColumns.find(column => column.table_name === config.name && column.column_name === key)
        );
        const existing = await target.unsafe(`SELECT ${existingColumns.map(selectColumn).join(", ")} FROM ${table}`);
        const usedIds = new Set(existing.map(row => Number(row.id)));
        let nextId = [...existing, ...rows].reduce((max, row) => Math.max(max, Number(row.id)), 0) + 1;
        for (const row of rows) {
          // Unlinked roster entries have no unique group/member identity.
          // Keep their existing stable ID; never infer a person from a name or
          // allocate a fresh ID on every retry of an ambiguous collision.
          const unlinkedRoster = config.name === "bible_study_members" && row.member_id == null;
          const occupied = unlinkedRoster ? existing.find(candidate => Number(candidate.id) === Number(row.id)) : undefined;
          if (occupied && (occupied.member_id != null || occupied.group_id !== row.group_id)) {
            throw new Error(`Cloud sync identity conflict in ${config.name} for unlinked source ID ${row.id}: the destination ID belongs to a different membership. No transfer was committed. Link the entry to a member before retrying.`);
          }
          const matches = unlinkedRoster ? (occupied ? [occupied] : []) : existing.filter(candidate => config.name === "family_people"
            ? (row.stable_key === candidate.stable_key || (row.member_id != null && row.member_id === candidate.member_id) || (row.household_entry_key != null && row.household_id != null && row.household_entry_key === candidate.household_entry_key && row.household_id === candidate.household_id))
            : config.name === "users"
            ? identityColumns.some(key => row[key] != null && candidate[key] === row[key])
            : identityColumns.every(key => row[key] != null && candidate[key] === row[key]));
          if (new Set(matches.map(match => match.id)).size > 1) {
            throw new Error(`Cloud sync identity conflict in ${config.name} for source ID ${row.id}: unique identifiers match different destination records.`);
          }
          const sourceId = row.id;
          if(stableIdentity && !matches.length && usedIds.has(Number(sourceId))) throw new Error(`Cloud sync identity conflict in ${config.name}: numeric IDs cannot establish invitation provenance. Arrange explicit identity repair. No transfer was committed.`);
          if(invitationBoundary && config.name==='event_invitation_links' && matches[0] && matches[0].sync_identity!==undefined && matches[0].sync_identity!==row.sync_identity) throw new Error('Invitation identity conflict. Arrange explicit provenance repair before publication.');
          row.id = matches[0]?.id ?? (usedIds.has(Number(sourceId)) ? nextId++ : sourceId);
          mapping.set(sourceId, row.id);
          usedIds.add(Number(row.id));
        }
      } else {
        for (const row of rows) mapping.set(row.id, row.id);
      }
    }

    if (rows.length) {
      const ownMap=idMaps.get(config.name);
      for (const fk of foreignKeys.filter(f=>f.table_name===config.name && f.referenced_table===config.name)) for(const row of rows) {
        const value=row[fk.column_name]; if(value!=null && ownMap?.has(value)) row[fk.column_name]=ownMap.get(value);
      }
      if(config.name==='family_relationships') for(const row of rows.filter(row=>row.deleted_at)) {
        await target.unsafe('UPDATE family_relationships SET deleted_at=$1 WHERE from_person_id=$2 AND to_person_id=$3 AND kind=$4',[row.deleted_at,row.from_person_id,row.to_person_id,row.kind]);
      }
      const keys = Object.keys(rows[0]);
      const jsonKeys = new Set(sourceColumns.filter(c => c.table_name === config.name &&
        (c.data_type === "json" || c.data_type === "jsonb")).map(c => c.column_name));
      // Preserve every source field, including preferences and newer schema fields.
      const conflictKeys = config.isSerial ? ["id"] : identityColumns;
      const updates = keys.filter(key => !conflictKeys.includes(key) && key !== "created_at");
      const conflict = updates.length
        ? `DO UPDATE SET ${updates.map(key => `${quote(key)} = EXCLUDED.${quote(key)}`).join(", ")}`
        : "DO NOTHING";
      // Nullable self-references (spouses and merged groups) may point to rows
      // in a later batch. Restore them after all IDs exist, in this transaction.
      const selfKeys = foreignKeys.filter(f => f.table_name === config.name &&
        f.referenced_table === config.name).map(f => f.column_name);
      const deferredRows = rows.filter(row => selfKeys.some(key => row[key] != null));
      const initialRows = deferredRows.length ? rows.map(row => {
        const staged = { ...row };
        for (const key of selfKeys) staged[key] = null;
        return staged;
      }) : rows;
      const batchSize = Math.min(100, Math.floor(60000 / keys.length));
      for (const [pass, passRows] of [initialRows, deferredRows].entries()) {
        for (let start = 0; start < passRows.length; start += batchSize) {
          checkActive();
          const batch = passRows.slice(start, start + batchSize);
          const values: any[] = [];
          const placeholders = batch.map(row => `(${keys.map(key => {
            const value = row[key];
            values.push(value == null ? null : jsonKeys.has(key) ? JSON.stringify(value)
              : value instanceof Date ? value.toISOString() : value);
            // Both pg and postgres.js accept text parameters consistently; their
            // default handling of JSON arrays differs.
            return jsonKeys.has(key) ? `$${values.length}::text::jsonb` : `$${values.length}`;
          }).join(", ")})`).join(", ");
          try {
            const saved = await target.unsafe(`INSERT INTO ${table} (${keys.map(quote).join(", ")}) VALUES ${placeholders}
              ON CONFLICT (${conflictKeys.map(quote).join(", ")}) ${conflict} RETURNING ${quote(conflictKeys[0])}`, values);
            if (pass === 0) totalRows += saved.length;
          } catch (error: any) {
            // Never skip rows, erase relationships, or claim a partial transfer succeeded.
            // Avoid surfacing database detail containing account data or credentials.
            throw new Error(`Cloud sync failed in ${config.name} (database code ${error.code || "unknown"}${error.constraint_name || error.constraint ? `, constraint ${error.constraint_name || error.constraint}` : ""}). No transfer was committed. Check schema and conflicting records.`);
          }
        }
      }
    }
    if (config.isSerial && rows.length) {
      await target.unsafe(`SELECT setval(pg_get_serial_sequence($1, 'id'),
        GREATEST(COALESCE((SELECT MAX(id) FROM ${table}), 1), nextval(pg_get_serial_sequence($1, 'id'))), true)`, [config.name]);
    }
    checkActive();
    onProgress?.({ step: config.name, current: index + 1, total: tables.length,
      percentage: Math.min(99, Math.round((index + 1) / tables.length * 100)),
      message: `${direction === "push" ? "Uploaded" : "Imported"} ${rows.length} ${config.label}; awaiting commit` });
  }
  checkActive();
  return { totalRows, syncedTables: tables.length };
}
