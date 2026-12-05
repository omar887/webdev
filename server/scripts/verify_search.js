// Smoke test for the search branch. Run it after db:migrate + db:reindex.
//
//   npm run db:verify
//
// Checks the query parser offline, then exercises every content type and sort against the
// database and prints the planner's access path. Exits non-zero on the first failure.

const path = require("path");
const dotenv = require("dotenv");
const { Client } = require("pg");
const {
  parseSearchQuery,
  searchPosts,
  suggest,
} = require("../Database_scripts/search_scripts");

dotenv.config({ path: path.join(__dirname, "..", ".env") });

let failures = 0;

function check(name, fn) {
  try {
    fn();
    console.log(`  ok   ${name}`);
  } catch (err) {
    failures += 1;
    console.log(`  FAIL ${name}: ${err.message}`);
  }
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

async function main() {
  console.log("[verify] parser");

  check("operators are stripped from free text", () => {
    const p = parseSearchQuery({ q: "kitten subreddit:cats author:ana title:\"door latch\"" });
    assert(p.text === "kitten", `text was "${p.text}"`);
    assert(p.filters.community === "cats", "community filter missing");
    assert(p.filters.author === "ana", "author filter missing");
    assert(p.filters.title === "door latch", "quoted field value lost");
  });

  check("boolean operators are translated", () => {
    const p = parseSearchQuery({ q: "hedgehog NOT sonic OR shadow" });
    assert(p.text.includes("-sonic"), `NOT not translated: ${p.text}`);
    assert(p.text.includes(" or "), `OR not translated: ${p.text}`);
  });

  check("empty query is rejected", () => {
    let threw = false;
    try {
      parseSearchQuery({ q: "   " });
    } catch (err) {
      threw = err.status === 400;
    }
    assert(threw, "expected a 400 SearchInputError");
  });

  check("unknown sort is rejected", () => {
    let threw = false;
    try {
      parseSearchQuery({ q: "cats", sort: "score" });
    } catch (err) {
      threw = err.status === 400;
    }
    assert(threw, "expected a 400 SearchInputError");
  });

  check("filters alone are a valid search", () => {
    const p = parseSearchQuery({ q: "", community: "cats" });
    assert(p.text === "" && p.filters.community === "cats", "filter-only search rejected");
  });

  const connectionString =
    process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
  if (!connectionString) {
    console.log("[verify] DATABASE_URL not set - skipping database checks");
    return;
  }

  const client = new Client({ connectionString });
  await client.connect();

  try {
    const { rows } = await client.query("SELECT search_reindex() AS documents");
    console.log(`[verify] reindexed ${rows[0].documents} documents`);

    const { rows: sample } = await client.query(
      `SELECT title FROM search_documents WHERE doc_type = 'post' ORDER BY score DESC LIMIT 1`
    );
    const term = (sample[0]?.title || "test").split(/\s+/)[0];

    for (const type of ["posts", "comments", "communities", "all"]) {
      for (const sort of ["relevance", "hot", "top", "new", "comments"]) {
        const started = Date.now();
        const result = await searchPosts({ q: term, type, sort, limit: 5 });
        const took = Date.now() - started;
        assert(Array.isArray(result.results), "results was not an array");
        if (sort === "relevance" && type === "all") {
          assert(typeof result.took_ms === "number", "took_ms missing");
        }
        console.log(`  ok   ${type}/${sort}: ${result.results.length} rows in ${took} ms (ranker ${result.ranker})`);
      }
    }

    console.log("[verify] suggestions");
    const suggestions = await suggest(term.slice(0, 3), 5);
    console.log(`  ok   ${suggestions.length} suggestions for "${term.slice(0, 3)}"`);

    console.log("[verify] planner");
    const { rows: plan } = await client.query(
      `EXPLAIN (ANALYZE, BUFFERS, FORMAT TEXT)
       SELECT doc_id
         FROM search_documents
        WHERE tsv @@ websearch_to_tsquery('english', $1)
        ORDER BY hot_score DESC
        LIMIT 25`,
      [term === "test" ? "reddit" : term]
    );
    plan.forEach((line) => console.log(`  ${line["QUERY PLAN"]}`));
  } finally {
    await client.end();
  }
}

main()
  .then(() => {
    if (failures > 0) {
      console.error(`[verify] ${failures} check(s) failed`);
      process.exit(1);
    }
    console.log("[verify] all checks passed");
  })
  .catch((err) => {
    console.error("[verify] failed:", err);
    process.exit(1);
  });
