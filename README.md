# ClientPilot AI

Find local businesses on a map, check their websites, and pitch them a fix.

- **Frontend** (`/`): React 19, Vite, Tailwind v4. Deployed on Vercel.
- **Backend** (`/backend`): Express + TypeScript. Deployed on Render (`render.yaml`).
- **Database** (`/supabase/migrations`): Supabase Postgres with row-level security.
- **Data**: businesses from OpenStreetMap; each website is fetched and audited.
- **AI**: Gemini (or OpenAI) writes outreach emails and proposals from audited facts only.
- **Email**: Resend.

## Run locally

```bash
npm install
npm --prefix backend install
cp backend/.env.example backend/.env   # fill in Supabase, AI and Resend keys
npm run dev                            # backend on :3001, frontend on :5173
```

The frontend needs `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` and, when the
API is not on the same origin, `VITE_API_URL` (see `.env.example`).

## Plans

What each plan includes is defined once in `backend/src/lib/plans.ts` and
enforced by the API; the pricing page lists the same numbers.

## Deploy

- **Render** runs `backend` (see `render.yaml`).
- **Vercel** builds the frontend with `npm run build`; set `VITE_API_URL` to the
  Render URL.
