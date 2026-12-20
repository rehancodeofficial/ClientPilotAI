/**
 * Updates a lead row even when the live database is missing a column the code
 * writes. The schema is applied by hand and can lag behind the code; one
 * missing column used to fail the whole update, so a website the finder had
 * just found was never saved even though the audit ran on it.
 *
 * PostgREST names the unknown column (PGRST204: "Could not find the 'x'
 * column of 'leads'"). That column is dropped, logged loudly, and the update
 * retried with the rest.
 */
import { supabaseAdmin } from '../lib/supabase';

const missingColumn = (error: { code?: string; message?: string } | null): string | null => {
  if (!error) return null;
  const match = /Could not find the '([^']+)' column/i.exec(error.message || '');
  return match ? match[1] : null;
};

export async function updateLead(
  id: string,
  workspaceId: string | null,
  updates: Record<string, unknown>,
  select?: string
) {
  const fields = { ...updates };
  const dropped: string[] = [];

  for (let attempt = 0; attempt < 8; attempt++) {
    let query = supabaseAdmin.from('leads').update(fields).eq('id', id);
    if (workspaceId) query = query.eq('workspace_id', workspaceId);
    const result = select ? await query.select(select).single() : await query;

    const column = missingColumn(result.error);
    if (!column || !(column in fields)) {
      if (dropped.length > 0) {
        console.error(
          `[LeadUpdate] The live "leads" table has no column(s): ${dropped.join(', ')}. ` +
            'Saved everything else. Apply the matching migration in Supabase.'
        );
      }
      return { ...result, dropped };
    }
    delete fields[column];
    dropped.push(column);
  }
  return { data: null, error: { message: 'Too many missing columns' }, dropped };
}
