// `./lib/env` loads dotenv and validates configuration. It must be the first
// import so no other module reads an unvalidated process.env.
import { env, reportEnvironment, hasAnyAiKey } from './lib/env';
import { app, verifySupabaseConnection } from './app';
import { resolveModelName, warmUpModel } from './lib/aiConfig';
import { repairLeads } from './services/repairLeads';
import { startSequenceLoop } from './services/sequences';
import { startBillingLoop } from './services/billing';

reportEnvironment();

app.listen(env.PORT, '0.0.0.0', async () => {
  console.log(`Server running on port ${env.PORT} (bound to 0.0.0.0) in ${env.NODE_ENV} mode`);
  await verifySupabaseConnection();

  // Background, idempotent clean-up of leads saved under older rules.
  void repairLeads();

  // Automatic follow-up emails: checks every 5 minutes for ones that are due.
  startSequenceLoop();
  startBillingLoop();

  // Resolve the chat model once at boot so background lead scoring
  // (POST /api/leads/discover) uses a model this API key can actually reach.
  // Skipped without a key: the probe would fail and every AI route already
  // reports 503 in that state.
  if (hasAnyAiKey) {
    await resolveModelName();
    // Learn which model answers now, in the background (does not delay startup).
    void warmUpModel();
  } else {
    console.warn('[AI] Skipping model resolution — no provider key configured.');
  }
});
