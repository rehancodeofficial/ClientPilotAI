/**
 * src/api/audits.ts
 * Digital audit API — triggers real website crawl via backend
 */

import { apiPost } from './client';
import type { DigitalAudit } from '@/types';

export async function runAudit(leadId: string): Promise<DigitalAudit> {
  return apiPost<DigitalAudit>(`/audits/${leadId}/run`, {});
}

