/** Usage: tsx pipeline/heroes/checkSpecs.ts [osmId…]. Validates agent specs in data/heroes against the fact sheets. */
import { existsSync, readFileSync } from "node:fs";
import { listSpecProblems, type HeroSpec } from "./spec";

const facts = JSON.parse(readFileSync("data/raw/panoramax/heroes.json", "utf8")) as { osmId: number; lidar: { p90: number; max: number } }[];
const only = process.argv.slice(2).map(Number); let failed = 0, passed = 0;
for (const fact of facts) {
  if (only.length && !only.includes(fact.osmId)) continue;
  const path = `data/heroes/${fact.osmId}.json`;
  let problems: string[];
  try { problems = existsSync(path) ? listSpecProblems(JSON.parse(readFileSync(path, "utf8")) as HeroSpec, fact) : ["missing file"]; } catch (error) { problems = [String(error)]; }
  if (problems.length) { failed++; console.log(fact.osmId, "PROBLEMS:", problems.join("; ")); } else passed++;
}
console.log(`${passed} ok, ${failed} to fix`); process.exitCode = failed ? 1 : 0;
