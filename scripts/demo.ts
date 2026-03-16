/**
 * scripts/demo.ts
 *
 * Runs the example query from the hackathon brief and prints top-10 results.
 *
 * Usage:
 *   npm run demo
 */

import * as dotenv from 'dotenv';
dotenv.config();

import * as fs from 'fs';
import * as path from 'path';
import { searchCreators } from '../src/searchCreators';
import type { BrandProfile } from '../src/types';

const brandSmartHome: BrandProfile = {
  id: 'brand_smart_home',
  industries: ['Home', 'Computer & Office Equipment', 'Phones & Electronics'],
  target_audience: {
    gender: 'FEMALE',
    age_ranges: ['18-24', '25-34', '35-44'],
  },
  gmv: 50000,
};

async function main(): Promise<void> {
  const query = 'Affordable home decor for small apartments';
  console.log(`\nQuery: "${query}"`);
  console.log(`Brand: ${brandSmartHome.id}\n`);

  const results = await searchCreators(query, brandSmartHome, 10);

  console.log('Top 10 Creators:');
  console.log('─'.repeat(80));
  results.forEach((r, i) => {
    console.log(
      `${String(i + 1).padStart(2)}. @${r.username.padEnd(30)}` +
      ` sem=${r.scores.semantic_score.toFixed(3)}` +
      ` proj=${r.scores.projected_score.toFixed(1).padStart(5)}` +
      ` final=${r.scores.final_score.toFixed(4)}`
    );
    console.log(`    ${r.bio.slice(0, 75)}...`);
  });

  // Write output JSON
  const outPath = path.resolve(__dirname, '../output/top10_results.json');
  fs.writeFileSync(outPath, JSON.stringify(results, null, 2));
  console.log(`\nOutput written to ${outPath}`);
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
