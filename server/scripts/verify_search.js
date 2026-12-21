// Verifies the simplified search engine: parser/cursor unit checks always run;
// database checks run when DATABASE_URL_UNPOOLED or DATABASE_URL is set.
//
//   npm run db:verify

const path = require("path");
const dotenv = require("dotenv");
const { Client } = require("pg");

dotenv.config({ path: path.join(__dirname, "..", ".env") });

const {
  SearchInputError,
  parseSearchQuery,
  buildSearchSql,
  buildSiteRegex,
  escapeLike,
  cursorFingerprint,
  formatSnippet,
  searchPosts,
  suggest,
} = require("../Database_scripts/search_scripts");

let failures = 0;

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function check(label, fn) {
  try {
    fn();
    console.log(`  ok   ${label}`);
  } catch (err) {
    failures += 1;
    console.error(`  FAIL ${label}: ${err.message}`);
  }
}

async function checkAsync(label, fn) {
  try {
    await fn();
    console.log(`  ok   ${label}`);
  } catch (err) {
    failures += 1;
    console.error(`  FAIL ${label}: ${err.message}`);
  }
}

async function main() {
  console.log("[verify] parser");

  check("operators are stripped from free text", () => {
    const p = parseSearchQuery({ q: 'subreddit:cats author:ana title:"door latch" hinge' });
    assert(p.text === "hinge", `expected "hinge", got "${p.text}"`);
    assert(p.filters.community === "cats", "community filter missing");
    assert(p.filters.author === "ana", "author filter missing");
    assert(p.filters.title === "door latch", "title filter missing");
  });

  check("boolean operators are translated", () => {
    const p = parseSearchQuery({ q: "rust NOT sonic" });
    assert(p.text.includes("-sonic"), `expected -sonic, got "${p.text}"`);
    const p2 = parseSearchQuery({ q: 'rust AND "exact phrase" OR go' });
    assert(p2.text.includes('"exact phrase"') && p2.text.includes(" or "), `unexpected "${p2.text}"`);
  });

  check("empty query is rejected", () => {
    let threw = false;
    try { parseSearchQuery({ q: "   " }); } catch (e) { threw = e instanceof SearchInputError && e.status === 400; }
    assert(threw, "expected SearchInputError(400)");
  });

  check("unknown sort is rejected", () => {
    let threw = false;
    try { parseSearchQuery({ q: "cats", sort: "bogus" }); } catch (e) { threw = e instanceof SearchInputError && e.status === 400; }
    assert(threw, "expected SearchInputError(400)");
  });

  check("removed mode=semantic is rejected with 400", () => {
    let threw = false;
    try { parseSearchQuery({ q: "cats", mode: "semantic" }); } catch (e) { threw = e instanceof SearchInputError && e.status === 400; }
    assert(threw, "expected SearchInputError(400)");
  });

  check("url: and site: SQL filters emitted cleanly", () => {
    const p = parseSearchQuery({ q: "url:example.com/a site:https://sub.example.com/path" });
    assert(p.filters.url === "example.com/a", "url filter missing");
    assert(buildSiteRegex(p.filters.site).includes("sub\\.example\\.com"), "site regex invalid");
    const sql = buildSearchSql({ ranker: "native", relaxed: false, hasText: false, sort: "new" });
    assert(sql.includes("d.url ILIKE") && sql.includes("d.url ~*"), "SQL missing url/site predicates");
    assert(!sql.includes("flair"), "removed flair column should not appear in SQL");
  });

  check("ILIKE wildcard escaping (%, _, \\)", () => {
    assert(escapeLike("100%_a\\b") === "100\\%\\_a\\\\b", `got ${escapeLike("100%_a\\b")}`);
  });

  check("oversized query (>256 chars) is truncated", () => {
    const p = parseSearchQuery({ q: "a".repeat(400) });
    assert(p.raw.length === 256, `expected 256, got ${p.raw.length}`);
  });

  check("snippet escaping blocks XSS and preserves <mark>", () => {
    const out = formatSnippet('<script>alert(1)</script> <mark>ok</mark>');
    assert(out.includes("&lt;script&gt;") && out.includes("<mark>ok</mark>"), `got ${out}`);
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

    await checkAsync("search_documents populated for post, comment, community, user", async () => {
      const { rows: counts } = await client.query(
        "SELECT doc_type, COUNT(*)::int AS cnt FROM search_documents GROUP BY doc_type"
      );
      const map = Object.fromEntries(counts.map((r) => [r.doc_type, r.cnt]));
      for (const dt of ["post", "comment", "community", "user"]) {
        assert((map[dt] ?? 0) > 0, `missing rows for ${dt}`);
      }
    });

    await checkAsync("community search (FTS + prefix/trigram + suggest)", async () => {
      const { rows: [comm] } = await client.query(
        "SELECT name::text AS name FROM community WHERE visibility = 'public' ORDER BY id LIMIT 1"
      );
      const prefix = comm.name.slice(0, Math.min(3, comm.name.length));
      const res = await searchPosts({ q: prefix, type: "communities", limit: 5 });
      assert(res.results.length > 0, `expected community match for "${prefix}"`);
      assert(res.results.every((r) => r.type === "community" && r.permalink.startsWith("/r/")), "bad community row");
      assert(!("items" in res) && !("nextCursor" in res), "legacy duplicate response keys should be gone");
      const sug = await suggest(prefix, 6);
      assert(Array.isArray(sug), "suggest failed");
    });

    await checkAsync("type=users lexical/prefix/trigram and privacy", async () => {
      const { rows: [u] } = await client.query("SELECT username::text AS u FROM users ORDER BY id LIMIT 1");
      const prefix = u.u.slice(0, 3);
      const res = await searchPosts({ q: prefix, type: "users", limit: 5 });
      assert(res.results.length > 0, `expected user match for "${prefix}"`);
      assert(res.results.every((r) => r.type === "user" && !("email" in r) && !("password_hash" in r)), "user privacy leak");
      const hyb = await searchPosts({ q: prefix, type: "users", mode: "hybrid", limit: 5 });
      assert(hyb.mode === "lexical" && hyb.fallback === true && hyb.fallback_reason === "users_lexical_only", "expected users_lexical_only fallback");
    });

    await checkAsync("type=comments hybrid skips Gemini (comments_lexical_only)", async () => {
      const hyb = await searchPosts({ q: "Postgres", type: "comments", mode: "hybrid", limit: 5 });
      assert(hyb.mode === "lexical" && hyb.fallback === true && hyb.fallback_reason === "comments_lexical_only", "expected comments_lexical_only fallback");
    });

    await checkAsync("post permalink matches App.jsx /posts/:postId/comments route", async () => {
      const res = await searchPosts({ q: "Postgres", type: "posts", limit: 3 });
      assert(res.results.length > 0, "expected post result");
      assert(res.results[0].permalink.endsWith("/comments"), `unexpected permalink: ${res.results[0].permalink}`);
    });

    await checkAsync("shared 768-dim post_embeddings & community_embeddings SQL path", async () => {
      const { rows: dims } = await client.query(
        `SELECT c.relname AS tbl, format_type(a.atttypid, a.atttypmod) AS col_type
           FROM pg_attribute a JOIN pg_class c ON a.attrelid = c.oid
          WHERE c.relname IN ('post_embeddings', 'community_embeddings') AND a.attname = 'embedding'`
      );
      const map = Object.fromEntries(dims.map((r) => [r.tbl, r.col_type]));
      assert(map.post_embeddings === "vector(768)", `post_embeddings: ${map.post_embeddings}`);
      assert(map.community_embeddings === "vector(768)", `community_embeddings: ${map.community_embeddings}`);
      const zeroVec = `[${new Array(768).fill(0).join(",")}]`;
      await client.query(
        `SELECT d.doc_id FROM community_embeddings ce JOIN search_documents d ON d.doc_type = 'community' AND d.doc_id = ce.community_id::text ORDER BY ce.embedding <=> $1::vector LIMIT 1`,
        [zeroVec]
      );
    });

    await checkAsync("keyset pagination & cursor mismatch rejection", async () => {
      const p1 = await searchPosts({ q: "self:true", type: "posts", sort: "new", limit: 1 });
      if (p1.next_cursor) {
        const p2 = await searchPosts({ q: "self:true", type: "posts", sort: "new", limit: 1, cursor: p1.next_cursor });
        assert(p1.results[0].id !== p2.results[0]?.id, "cursor returned duplicate row");
        let threw = false;
        try {
          await searchPosts({ q: "self:false", type: "posts", sort: "new", limit: 1, cursor: p1.next_cursor });
        } catch (e) {
          threw = e instanceof SearchInputError && e.status === 400;
        }
        assert(threw, "mismatched cursor should throw 400");
      }
      assert(cursorFingerprint(parseSearchQuery({ q: "cats" })).length === 12, "bad fingerprint");
    });

    await checkAsync("private community non-leakage (live trigger test)", async () => {
      const marker = `privcheck${Date.now()}`;
      const { rows: [user] } = await client.query("SELECT id FROM users LIMIT 1");
      let cid = null;
      let pid = null;
      try {
        const { rows: [c] } = await client.query(
          "INSERT INTO community (name, title, description, creator, visibility) VALUES ($1, $2, $3, $4, 'private') RETURNING id",
          [marker, `${marker} Secret`, `${marker} secret community`, user.id]
        );
        cid = c.id;
        const { rows: [p] } = await client.query(
          "INSERT INTO posts (community_id, user_id, type, title, body) VALUES ($1, $2, 'text', $3, $4) RETURNING id",
          [cid, user.id, `${marker} title`, `${marker} body`]
        );
        pid = p.id;
        const res = await searchPosts({ q: marker, type: "all", limit: 10 });
        assert(res.results.length === 0, "private content leaked into search");
        const sug = await suggest(marker, 10);
        assert(sug.length === 0, "private content leaked into suggest");
      } finally {
        if (pid) await client.query("DELETE FROM posts WHERE id = $1", [pid]);
        if (cid) await client.query("DELETE FROM community WHERE id = $1", [cid]);
      }
    });

    const useBm25 = String(process.env.SEARCH_RANKER || "native").toLowerCase() === "bm25";
    const { rows: plan } = useBm25
      ? await client.query(
          `EXPLAIN (ANALYZE, BUFFERS, FORMAT TEXT)
           SELECT doc_id, -(tsv <@> to_bm25query(to_tsvector('english', 'Postgres'), 'search_documents_bm25')) AS bm25
             FROM search_documents
            WHERE tsv @@ websearch_to_tsquery('english', 'Postgres')
            ORDER BY bm25 DESC LIMIT 25`
        )
      : await client.query(
          `EXPLAIN (ANALYZE, BUFFERS, FORMAT TEXT)
           SELECT doc_id FROM search_documents
            WHERE tsv @@ websearch_to_tsquery('english', 'Postgres')
            ORDER BY hot_score DESC LIMIT 25`
        );
    console.log(`[verify] planner (${useBm25 ? "bm25" : "native"}):`, plan[plan.length - 1]["QUERY PLAN"]);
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
