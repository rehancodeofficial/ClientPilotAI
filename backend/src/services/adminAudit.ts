/**
 * Records administrator actions in admin_audit_log (migration 00021).
 * Never throws: a missing table must not block the action itself.
 */
import type { Request } from 'express';
import { supabaseAdmin } from '../lib/supabase';

export async function logAdminAction(req: Request, action: string, target: {
  type?: string; id?: string; label?: string | null; details?: Record<string, unknown>;
} = {}): Promise<void> {
  try {
    const { error } = await supabaseAdmin.from('admin_audit_log').insert({
      admin_id: req.user?.sub ?? null,
      admin_email: req.user?.email ?? null,
      action,
      target_type: target.type ?? null,
      target_id: target.id ?? null,
      target_label: target.label ?? null,
      details: target.details ?? {},
    });
    if (error) console.warn(`[audit] ${action} not recorded: ${error.message}`);
  } catch (err) {
    console.warn(`[audit] ${action} not recorded: ${err instanceof Error ? err.message : err}`);
  }
}
