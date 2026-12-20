/**
 * Replaces the administrator account(s) in Supabase with one new administrator
 * who signs in at /login/admin with a username (default "Admin").
 *
 *   cd backend && npm run admin:create
 *
 * - Connects to the Supabase project in backend/.env (SUPABASE_URL and the
 *   service role key) and prints it, so you can check it is the live one.
 * - Lists every existing administrator and deletes them only if you type "yes".
 * - Asks for the new password twice, without showing it. The password is never
 *   read from a file or the command line, so it does not end up in shell history.
 *
 * Optional: ADMIN_USERNAME (default Admin), ADMIN_ACCOUNT_EMAIL (the address
 * kept on the account; default admin@clientpilotai.rehanhussain.dev).
 */
import crypto from 'node:crypto';
import readline from 'node:readline';
import { supabaseAdmin } from '../lib/supabase';
import { env } from '../lib/env';
import { hashPassword, type CustomAuthMetadata } from '../services/auth';

const MIN_PASSWORD_LENGTH = 12;

function ask(question: string): Promise<string> {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolve) => rl.question(question, (answer) => { rl.close(); resolve(answer.trim()); }));
}

/** Reads a line without echoing it to the terminal. */
function askHidden(question: string): Promise<string> {
  return new Promise((resolve) => {
    const stdin = process.stdin;
    process.stdout.write(question);
    let value = '';
    const onData = (buf: Buffer) => {
      for (const ch of buf.toString('utf8')) {
        if (ch === '\r' || ch === '\n' || ch === '\u0004') {
          stdin.setRawMode?.(false);
          stdin.pause();
          stdin.removeListener('data', onData);
          process.stdout.write('\n');
          resolve(value);
          return;
        }
        if (ch === '\u0003') { process.stdout.write('\n'); process.exit(130); }
        if (ch === '\u007f' || ch === '\b') { value = value.slice(0, -1); continue; }
        value += ch;
      }
    };
    stdin.setRawMode?.(true);
    stdin.resume();
    stdin.on('data', onData);
  });
}

async function listAllUsers() {
  const users = [];
  for (let page = 1; page <= 50; page++) {
    const { data, error } = await supabaseAdmin.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) throw new Error(`Could not list users: ${error.message}`);
    users.push(...data.users);
    if (data.users.length < 1000) break;
  }
  return users;
}

async function main() {
  console.log(`\nSupabase project: ${env.supabaseUrl}`);
  const sure = await ask('Is this the live project you want to change? (yes/no) ');
  if (sure.toLowerCase() !== 'yes') { console.log('Stopped. Nothing was changed.'); return; }

  const username = (process.env.ADMIN_USERNAME || 'Admin').trim();
  const usernameKey = username.toLowerCase();
  if (!/^[a-z0-9._-]{3,40}$/.test(usernameKey)) throw new Error('ADMIN_USERNAME may use letters, digits, dot, dash and underscore (3-40).');
  const accountEmail = (process.env.ADMIN_ACCOUNT_EMAIL || 'admin@clientpilotai.rehanhussain.dev').trim().toLowerCase();

  // ── 1. Existing administrators ───────────────────────────────────────────
  const users = await listAllUsers();
  const { data: adminProfiles, error: profErr } = await supabaseAdmin.from('profiles').select('id, email, role').eq('role', 'admin');
  if (profErr) throw new Error(`Could not read profiles: ${profErr.message}`);

  const adminIds = new Set<string>((adminProfiles ?? []).map((p) => p.id as string));
  for (const u of users) {
    const meta = u.user_metadata ?? {};
    if ((meta.custom_auth as CustomAuthMetadata | undefined)?.role === 'admin') adminIds.add(u.id);
    if (u.email?.toLowerCase() === accountEmail) adminIds.add(u.id); // the address is about to be reused
  }

  if (adminIds.size) {
    console.log('\nExisting administrator accounts:');
    for (const id of adminIds) {
      const u = users.find((x) => x.id === id);
      const p = adminProfiles?.find((x) => x.id === id);
      console.log(`  - ${u?.email || p?.email || '(no email)'}  [${id}]${u ? '' : '  (profile only)'}`);
    }
    const del = await ask(`\nDelete these ${adminIds.size} account(s)? This cannot be undone. Type "yes" to delete: `);
    if (del.toLowerCase() !== 'yes') { console.log('Stopped. Nothing was changed.'); return; }

    for (const id of adminIds) {
      const { error: pErr } = await supabaseAdmin.from('profiles').delete().eq('id', id);
      if (pErr) console.warn(`  profile ${id}: ${pErr.message}`);
      if (users.some((x) => x.id === id)) {
        const { error: uErr } = await supabaseAdmin.auth.admin.deleteUser(id);
        if (uErr) throw new Error(`Could not delete ${id}: ${uErr.message}`);
      }
      console.log(`  deleted ${id}`);
    }
  } else {
    console.log('\nNo existing administrator accounts found.');
  }

  // ── 2. New administrator ─────────────────────────────────────────────────
  const password = await askHidden(`\nNew password for "${username}" (at least ${MIN_PASSWORD_LENGTH} characters, hidden): `);
  if (password.length < MIN_PASSWORD_LENGTH) throw new Error(`The password must be at least ${MIN_PASSWORD_LENGTH} characters. Nothing was created.`);
  const again = await askHidden('Type it again: ');
  if (again !== password) throw new Error('The two passwords did not match. Nothing was created.');

  const customAuth: CustomAuthMetadata = {
    password_hash: await hashPassword(password),
    email_verified: true,
    is_active: true,
    full_name: 'Administrator',
    role: 'admin',
  };

  const { data: created, error: createErr } = await supabaseAdmin.auth.admin.createUser({
    email: accountEmail,
    // The app checks custom_auth.password_hash; Supabase's own password is a random one nobody uses.
    password: crypto.randomBytes(32).toString('base64url'),
    email_confirm: true,
    user_metadata: { full_name: 'Administrator', username: usernameKey, custom_auth: customAuth },
  });
  if (createErr || !created.user) throw new Error(`Could not create the administrator: ${createErr?.message}`);
  const id = created.user.id;

  // A signup trigger may already have made the profile and workspace.
  const { data: existingProfile } = await supabaseAdmin.from('profiles').select('id, workspace_id').eq('id', id).maybeSingle();
  let workspaceId = existingProfile?.workspace_id as string | undefined;
  if (!workspaceId) {
    const { data: ws, error: wsErr } = await supabaseAdmin.from('workspaces').insert({ name: 'Administration', owner_id: id }).select('id').single();
    if (wsErr) throw new Error(`Could not create the admin workspace: ${wsErr.message}`);
    workspaceId = ws.id;
  }
  const { error: upErr } = await supabaseAdmin
    .from('profiles')
    .upsert({ id, email: accountEmail, role: 'admin', full_name: 'Administrator', workspace_id: workspaceId }, { onConflict: 'id' });
  if (upErr) throw new Error(`Could not save the admin profile: ${upErr.message}`);

  console.log(`\nDone. Sign in at /login/admin with username "${username}" and the password you just typed.`);
}

main().then(() => process.exit(0)).catch((err) => {
  console.error(`\n${err instanceof Error ? err.message : err}`);
  process.exit(1);
});
