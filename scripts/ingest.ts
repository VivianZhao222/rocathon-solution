/**
 * scripts/ingest.ts
 *
 * Embeds all creators from creators.json and upserts them into the
 * `creators` table in a pgvector-enabled Postgres database.
 *
 * Usage:
 *   npm run ingest
 */

import * as dotenv from 'dotenv';
dotenv.config();

import * as fs from 'fs';
import * as path from 'path';
import OpenAI from 'openai';
import { Pool } from 'pg';
import type { Creator } from '../src/types';

const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
const pool = new Pool({ connectionString: process.env.DATABASE_URL });

/** Build the text string that gets embedded for each creator. */
function buildEmbedText(creator: Creator): string {
  return [
    creator.bio,
    `Content categories: ${creator.content_style_tags.join(', ')}`,
    `Followers: ${creator.metrics.follower_count.toLocaleString()}`,
    `30-day GMV: $${creator.metrics.total_gmv_30d.toLocaleString()}`,
    `Avg views: ${creator.metrics.avg_views_30d.toLocaleString()}`,
    `Engagement rate: ${(creator.metrics.engagement_rate * 100).toFixed(1)}%`,
    `Audience gender: ${creator.metrics.demographics.major_gender} (${creator.metrics.demographics.gender_pct / 100}%)`,
    `Age ranges: ${creator.metrics.demographics.age_ranges.join(', ')}`,
  ].join('. ');
}

async function embedBatch(texts: string[]): Promise<number[][]> {
  const res = await openai.embeddings.create({
    model: 'text-embedding-3-small',
    input: texts,
  });
  return res.data.map(d => d.embedding);
}

async function ensureSchema(): Promise<void> {
  await pool.query(`CREATE EXTENSION IF NOT EXISTS vector`);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS creators (
      username            TEXT PRIMARY KEY,
      bio                 TEXT,
      content_style_tags  TEXT[],
      projected_score     FLOAT,
      metrics             JSONB,
      embedding           vector(1536)
    )
  `);
  console.log('Schema ready.');
}

async function main(): Promise<void> {
  const creatorsPath = path.resolve(__dirname, '../creators.json');
  const creators: Creator[] = JSON.parse(fs.readFileSync(creatorsPath, 'utf8'));
  console.log(`Loaded ${creators.length} creators.`);

  await ensureSchema();

  const BATCH_SIZE = 20;
  let inserted = 0;

  for (let i = 0; i < creators.length; i += BATCH_SIZE) {
    const batch = creators.slice(i, i + BATCH_SIZE);
    const texts = batch.map(buildEmbedText);
    const embeddings = await embedBatch(texts);

    for (let j = 0; j < batch.length; j++) {
      const c = batch[j];
      const vec = `[${embeddings[j].join(',')}]`;

      await pool.query(
        `INSERT INTO creators
           (username, bio, content_style_tags, projected_score, metrics, embedding)
         VALUES ($1, $2, $3, $4, $5, $6::vector)
         ON CONFLICT (username) DO UPDATE SET
           bio                = EXCLUDED.bio,
           content_style_tags = EXCLUDED.content_style_tags,
           projected_score    = EXCLUDED.projected_score,
           metrics            = EXCLUDED.metrics,
           embedding          = EXCLUDED.embedding`,
        [
          c.username,
          c.bio,
          c.content_style_tags,
          c.projected_score,
          JSON.stringify(c.metrics),
          vec,
        ]
      );
    }

    inserted += batch.length;
    console.log(`Ingested ${inserted}/${creators.length} creators...`);
  }

  console.log('Ingestion complete!');
  await pool.end();
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
