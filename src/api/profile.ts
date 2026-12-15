/**
 * src/api/profile.ts
 * Profile and workspace membership. Real data only — no fallbacks.
 */

import { apiDelete, apiGet, apiPatch, apiPost } from './client';

export interface Profile {
  id: string;
  workspace_id: string | null;
  full_name: string | null;
  email: string | null;
  role: 'admin' | 'user' | string;
  avatar_url: string | null;
  timezone: string | null;
  phone?: string | null;
  bio?: string | null;
  job_title?: string | null;
  created_at: string;
}

export interface WorkspaceMember {
  id: string;
  full_name: string | null;
  email: string | null;
  role: string;
  created_at: string;
  last_sign_in_at: string | null;
  is_owner?: boolean;
}

export interface Workspace {
  id: string;
  name: string;
  plan?: 'free' | 'starter' | 'agency' | 'pro' | 'enterprise' | string;
  owner_id: string | null;
  created_at: string;
  /** Follows from the plan: free/starter = freelancer (1 seat), agency/pro/enterprise = agency. */
  accountType?: 'freelancer' | 'agency';
  /** null = unlimited. */
  seatLimit?: number | null;
  seatsUsed?: number;
}

export async function getProfile(): Promise<Profile> {
  const { profile } = await apiGet<{ profile: Profile }>('/profile');
  return profile;
}

/** Updates the caller's own profile. */
export async function updateProfile(
  updates: Partial<Pick<Profile, 'full_name' | 'timezone' | 'avatar_url' | 'phone' | 'bio' | 'job_title'>>
): Promise<Profile> {
  const { profile } = await apiPatch<{ profile: Profile }>('/profile', updates);
  return profile;
}

export async function getWorkspace(): Promise<{ workspace: Workspace; isOwner: boolean }> {
  return apiGet<{ workspace: Workspace; isOwner: boolean }>('/workspace');
}

/** Renames the workspace (owner only). Plans are granted by an admin, not here. */
export async function updateWorkspace(updates: { name: string }): Promise<{ workspace: Workspace }> {
  return apiPatch<{ workspace: Workspace }>('/workspace', updates);
}

export async function getWorkspaceMembers(): Promise<WorkspaceMember[]> {
  const { members } = await apiGet<{ members: WorkspaceMember[] }>('/workspace/members');
  return members;
}


/** Owner adds a teammate to an agency workspace with a temporary password. */
export async function addWorkspaceMember(input: {
  fullName: string;
  email: string;
  password: string;
}): Promise<WorkspaceMember> {
  const { member } = await apiPost<{ member: WorkspaceMember }>('/workspace/members', input);
  return member;
}

export async function removeWorkspaceMember(id: string): Promise<void> {
  await apiDelete(`/workspace/members/${id}`);
}
