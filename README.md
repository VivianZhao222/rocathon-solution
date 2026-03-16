# RoC Hackathon — Semantic Projected Score Engine

## Solution Overview

This implementation builds a **hybrid creator search engine** that combines:

- **Semantic relevance** (cosine similarity via OpenAI embeddings + pgvector)
- **Commercial viability** (RoC projected_score, 60–100)
- **Audience alignment** (gender + age-range overlap with brand target)
- **Industry match** (creator content tags vs brand industries)

### Hybrid Scoring Formula

```
final_score = 0.50 × semantic_score
            + 0.35 × projected_score_norm   (normalized: (score − 60) / 40)
            + 0.10 × audience_match         (gender + age overlap)
            + 0.05 × industry_match         (tag intersection)
```

**Weight rationale:**
- `0.50` semantic — brand queries are free-text; semantic match is the primary filter
- `0.35` projected — anchors commercial viability, prevents vibe-only matches with $0 GMV
- `0.10` audience — soft boost for creators whose demographics overlap the brand's target
- `0.05` industry — small tie-breaker for exact industry alignment

---

## Setup

### 1. Clone & Install

```bash
git clone https://github.com/VivianZhao222/rocathon-solution.git
cd rocathon-solution
npm install
```

### 2. Configure Environment

```bash
cp .env.example .env
# Fill in your OPENAI_API_KEY and DATABASE_URL
```

### 3. Set Up Vector DB

**Option A — Supabase (recommended, no Docker):**

1. Create a free project at [supabase.com](https://supabase.com)
2. Open **SQL Editor** and run:
   ```sql
   CREATE EXTENSION IF NOT EXISTS vector;

   CREATE TABLE creators (
     username            TEXT PRIMARY KEY,
     bio                 TEXT,
     content_style_tags  TEXT[],
     projected_score     FLOAT,
     metrics             JSONB,
     embedding           vector(1536)
   );

   CREATE INDEX ON creators USING ivfflat (embedding vector_cosine_ops)
     WITH (lists = 50);
   ```
3. Copy the **Connection String** (Settings → Database → URI) into `DATABASE_URL`

**Option B — Local Docker:**

```bash
docker run -d \
  --name pgvector \
  -e POSTGRES_PASSWORD=password \
  -p 5432:5432 \
  pgvector/pgvector:pg15
```

Then set `DATABASE_URL=postgresql://postgres:password@localhost:5432/postgres`

And run the same SQL from Option A in psql or any SQL client.

### 4. Ingest Creators

Embeds all 200 creators with `text-embedding-3-small` and upserts them into your DB:

```bash
npm run ingest
```

Expected output:
```
Schema ready.
Loaded 200 creators.
Ingested 20/200 creators...
...
Ingestion complete!
```

### 5. Run Demo

```bash
npm run demo
```

Runs the query `"Affordable home decor for small apartments"` with the `brand_smart_home` profile and writes results to `output/top10_results.json`.

---

## Project Structure

```
.
├── creators.json              # 200 mock creators dataset
├── src/
│   ├── types.ts               # TypeScript interfaces
│   └── searchCreators.ts      # Hybrid search implementation
├── scripts/
│   ├── ingest.ts              # Embed + store creators in pgvector
│   └── demo.ts                # Run the example query
├── output/
│   └── top10_results.json     # Pre-computed results for submission
├── .env.example
├── package.json
└── tsconfig.json
```

---

## Example Output

Query: `"Affordable home decor for small apartments"`  
Brand: `brand_smart_home`

| Rank | Username | Semantic | Projected | Final |
|------|----------|----------|-----------|-------|
| 1 | small_space_living_lee | 1.000 | 90.2 | 0.7818 |
| 2 | home_gym_builds | 0.733 | 92.6 | 0.6402 |
| 3 | mid_century_milo | 0.817 | 83.0 | 0.6318 |
| 4 | cozy_home_eleanor | 1.000 | 72.0 | 0.6275 |
| 5 | garage_org_hal | 0.733 | 85.6 | 0.6004 |
| 6 | renter_decor_tips_kay | 1.000 | 66.1 | 0.5605 |
| 7 | plumbing_diy_skip | 0.450 | 96.9 | 0.5556 |
| 8 | paint_pro_tips_mick | 0.617 | 87.4 | 0.5487 |
| 9 | color_palette_home_cc | 0.717 | 78.4 | 0.5269 |
| 10 | home_office_setup_pam | 0.517 | 83.9 | 0.5229 |

Full results in [`output/top10_results.json`](output/top10_results.json).
