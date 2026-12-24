// Validate a GraphQL query file against GitHub's public schema (offline).
// Usage: node scripts/check-graphql.mjs [path]   (default: public/swarm.graphql)
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildSchema, parse, validate } from "graphql";
import { schema as github } from "@octokit/graphql-schema";

let cachedSchema = null;

/**
 * Validate GraphQL source text against the GitHub schema.
 *
 * Parameters
 * ----------
 * source
 *     GraphQL query text.
 *
 * Returns
 * -------
 * Array of error messages (empty when valid).
 */
export function checkQuery(source) {
  if (!cachedSchema) {
    cachedSchema = buildSchema(github.idl);
    // The upstream schema has deprecation conflicts that graphql-js would
    // otherwise report on every validate call.
    cachedSchema.__validationErrors = [];
  }
  let doc;
  try {
    doc = parse(source);
  } catch (err) {
    return [err.message];
  }
  return validate(cachedSchema, doc).map((e) => e.message);
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const file = process.argv[2] || "public/swarm.graphql";
  const errors = checkQuery(fs.readFileSync(file, "utf8"));
  if (errors.length) {
    console.error(`${file}: ${errors.length} error(s)`);
    for (const e of errors) console.error(`- ${e}`);
    process.exit(1);
  }
  console.log(`${file}: valid`);
}
