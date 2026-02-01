# MVP Web App (React + FastAPI + Supabase + Whisper local)

## Folder structure

```
.
├── backend/
│   ├── app/
│   │   └── main.py
│   ├── data/
│   │   └── phc_chc.csv
│   ├── .env.example
│   └── requirements.txt
├── frontend/
│   ├── src/
│   │   ├── lib/
│   │   │   ├── api.js
│   │   │   └── supabase.js
│   │   ├── App.jsx
│   │   ├── App.css
│   │   └── index.css
│   └── .env.example
└── supabase/
    └── schema.sql
```

## Supabase schema

Run `supabase/schema.sql` in Supabase SQL editor.
If you just created tables and the frontend says it can’t find `public.sessions`, go to Supabase Dashboard → **Settings → API** and click **Reload schema** (schema cache), then retry.

## Backend (FastAPI)

### 1) Create env

Copy `backend/.env.example` to `backend/.env` and fill:

```
SUPABASE_URL=...
SUPABASE_KEY=...
WHISPER_MODEL=base
FRONTEND_ORIGINS=http://localhost:5173,http://127.0.0.1:5173
```

### 2) Install + run

```
cd backend
python3 -m venv .venv
./.venv/bin/pip install -r requirements.txt

./.venv/bin/uvicorn app.main:app --reload --port 8000
```

Notes:
- Whisper transcription requires `ffmpeg` on your system.
  - macOS (Homebrew): `brew install ffmpeg`

## Deploy backend on Render (free)

- Root directory: `backend`
- Build command:
```
pip install -r requirements.txt
```
- Start command:
```
uvicorn app.main:app --host 0.0.0.0 --port $PORT
```
- Environment variables:
  - `SUPABASE_URL`
  - `SUPABASE_KEY`
  - `WHISPER_MODEL=base`
  - `FRONTEND_ORIGINS=https://<your-vercel-domain>`

## Deploy frontend on Vercel

- Root directory: `frontend`
- Framework preset: Vite (React)
- Environment variables:
  - `VITE_SUPABASE_URL`
  - `VITE_SUPABASE_ANON_KEY`
  - `VITE_API_BASE_URL=https://<your-render-backend-domain>`

## Replace vision model placeholders

- Eye model placeholder: `backend/app/main.py` → `POST /analyze_eye`
- Skin model placeholder: `backend/app/main.py` → `POST /analyze_skin`

## Google Maps redirection (HIGH urgency)

Frontend-only:
- If GPS available: opens `https://www.google.com/maps/search/hospital+near+me`
- If manual district entered: opens `https://www.google.com/maps/search/hospital+in+<district_name>`

## Frontend (React)

### 1) Create env

Copy `frontend/.env.example` to `frontend/.env` and fill:

```
VITE_SUPABASE_URL=...
VITE_SUPABASE_ANON_KEY=...
VITE_API_BASE_URL=http://localhost:8000
```

### 2) Install + run

```
cd frontend
npm install
npm run dev
```

