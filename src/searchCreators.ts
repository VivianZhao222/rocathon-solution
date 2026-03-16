import * as dotenv from 'dotenv';
dotenv.config();

import OpenAI from 'openai';
import { Pool } from 'pg';
import type { BrandProfile, Creator, RankedCreator } from './types';

const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
const pool = new Pool({ connectionString: process.env.DATABASE_URL });

/**
 * Embed a text string using OpenAI text-embedding-3-small.
 */
async function embed(text: string): Promise<number[]> {
  const res = await openai.embeddings.create({
    model: 'text-embedding-3-small',
    input: text,
  });
  return res.data[0].embedding;
}

/**
 * Compute audience alignment bonus (0–0.2) between a creator and a brand profile.
 * Rewards gender match and overlapping age ranges.
 */
function audienceMatchBonus(creator: Creator, brand: BrandProfile): number {
  let score = 0;
  const demo = creator.metrics.demographics;

  if (demo.major_gender === brand.target_audience.gender) score += 0.10;

  const overlap = demo.age_ranges.filter(a =>
    brand.target_audience.age_ranges.includes(a)
  ).length;
  score += Math.min(overlap * 0.05, 0.10);

  return score;
}

/**
 * Compute industry alignment bonus (0 or 0.05) between a creator and a brand.
 */
function industryMatchBonus(creator: Creator, brand: BrandProfile): number {
  return creator.content_style_tags.some(t => brand.industries.includes(t)) ? 0.05 : 0;
}

/**
 * Search and rank creators for a given natural-language query and brand profile.
 *
 * Hybrid scoring formula:
 *   final_score = 0.50 × semantic_score        (cosine similarity from pgvector)
 *               + 0.35 × projected_score_norm  (commercial viability, normalized 60–100 → 0–1)
 *               + 0.10 × audience_match        (gender + age overlap with brand target)
 *               + 0.05 × industry_match        (creator tags ∩ brand industries)
 *
 * Weights rationale:
 *   - Semantic relevance is the primary driver so brands surface contextually relevant creators.
 *   - Projected score anchors commercial viability — pure vibe-matches with $0 GMV rank lower.
 *   - Audience and industry match are small tie-breakers, not primary filters.
 */
export async function searchCreators(
  query: string,
  brandProfile: BrandProfile,
  topN = 10
): Promise<RankedCreator[]> {
  // 1. Embed the query
  const queryVector = await embed(query);
  const vectorLiteral = `[${queryVector.join(',')}]`;

  // 2. Retrieve top-N candidates by cosine similarity from pgvector
  //    We over-fetch (topN * 5) to leave room for re-ranking
  const { rows } = await pool.query<Creator & { semantic_score: number }>(
    `SELECT
       username,
       bio,
       content_style_tags,
       projected_score,
       metrics,
       1 - (embedding <=> $1::vector) AS semantic_score
     FROM creators
     ORDER BY embedding <=> $1::vector
     LIMIT $2`,
    [vectorLiteral, topN * 5]
  );

  // 3. Re-rank with hybrid formula
  const ranked: RankedCreator[] = rows.map(row => {
    const semanticScore = Number(row.semantic_score);
    const projectedScore = row.projected_score;
    const projectedNorm = (projectedScore - 60) / 40; // normalise 60–100 → 0–1

    const audience = audienceMatchBonus(row, brandProfile);
    const industry = industryMatchBonus(row, brandProfile);

    const finalScore =
      0.50 * semanticScore +
      0.35 * projectedNorm +
      0.10 * audience +
      0.05 * industry;

    return {
      username: row.username,
      bio: row.bio,
      content_style_tags: row.content_style_tags,
      projected_score: projectedScore,
      metrics: row.metrics,
      scores: {
        semantic_score: Math.round(semanticScore * 10000) / 10000,
        projected_score: projectedScore,
        final_score: Math.round(finalScore * 10000) / 10000,
      },
    };
  });

  ranked.sort((a, b) => b.scores.final_score - a.scores.final_score);
  return ranked.slice(0, topN);
}
