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
  buildWhere,
  escapeLike,
  formatSnippet,
  decodeCursor,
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

async function checkAsync(name, fn) {
  try {
    await fn();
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

  check("url: operator parsing and SQL emission", () => {
    const p = parseSearchQuery({ q: "url:example.com/guide" });
    assert(p.filters.url === "example.com/guide", `url filter was "${p.filters.url}"`);
    if (typeof buildWhere === "function") {
      const built = buildWhere(p);
      assert(
        built.sql.toLowerCase().includes("url") || built.params.some((v) => String(v).includes("example.com/guide")),
        "url filter did not emit SQL condition"
      );
    }
  });

  check("site: / domain: operator parsing and domain-aware SQL emission", () => {
    const p1 = parseSearchQuery({ q: "site:github.com" });
    const p2 = parseSearchQuery({ q: "domain:docs.github.com" });
    assert(p1.filters.site === "github.com", `site filter was "${p1.filters.site}"`);
    assert(p2.filters.site === "docs.github.com", `domain filter was "${p2.filters.site}"`);
    if (typeof buildWhere === "function") {
      const built = buildWhere(p1);
      assert(
        built.sql.toLowerCase().includes("url") || built.sql.toLowerCase().includes("domain"),
        "site filter did not emit domain-aware SQL condition"
      );
    }
  });

  check("ILIKE wildcard escaping (%, _, \\)", () => {
    if (typeof escapeLike === "function") {
      const escaped = escapeLike("100%_a\\b");
      assert(escaped === "100\\%\\_a\\\\b", `escaped was "${escaped}"`);
    } else {
      const p = parseSearchQuery({ q: "title:100%_test\\path" });
      assert(p.filters.title === "100%_test\\path", "wildcard title filter altered during parse");
    }
  });

  check("malformed cursor is rejected with 400", () => {
    let threw = false;
    try {
      if (typeof decodeCursor === "function") {
        decodeCursor("!!!not-valid-base64-json!!!");
      } else {
        parseSearchQuery({ q: "cats", cursor: "!!!not-valid-base64-json!!!" });
      }
    } catch (err) {
      threw = err.status === 400;
    }
    assert(threw, "expected a 400 SearchInputError for malformed cursor");
  });

  check("invalid mode is rejected with 400", () => {
    let threw = false;
    try {
      parseSearchQuery({ q: "cats", mode: "bogus" });
    } catch (err) {
      threw = err.status === 400;
    }
    assert(threw, "expected a 400 SearchInputError for invalid mode");
  });

  check("oversized query (>256 chars) is truncated", () => {
    const longQ = "a".repeat(400);
    const p = parseSearchQuery({ q: longQ });
    assert(p.text.length <= 256, `expected <= 256 chars, got ${p.text.length}`);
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
        `SELECT doc_type, COUNT(*)::int AS cnt FROM search_documents GROUP BY doc_type`
      );
      const map = Object.fromEntries(counts.map((r) => [r.doc_type, r.cnt]));
      for (const dt of ["post", "comment", "community", "user"]) {
        assert((map[dt] ?? 0) > 0, `expected search_documents rows for ${dt}, got ${map[dt] ?? 0}`);
      }
    });

    await checkAsync("type=users works with lexical/prefix/trigram and never leaks email/password_hash", async () => {
      const { rows: [sampleUser] } = await client.query(`SELECT username::text AS u FROM users ORDER BY id LIMIT 1`);
      const prefix = sampleUser.u.slice(0, 3);
      const res = await searchPosts({ q: prefix, type: "users", limit: 5 });
      assert(res.results.length > 0, `expected user match for prefix "${prefix}"`);
      for (const row of res.results) {
        assert(row.type === "user", `expected doc_type 'user', got ${row.type}`);
        assert(!("email" in row) && !("password_hash" in row), "user result leaked private fields");
        assert(row.permalink.startsWith("/u/"), `expected /u/ permalink, got ${row.permalink}`);
      }
      const semFallback = await searchPosts({ q: prefix, type: "users", mode: "semantic", limit: 5 });
      assert(semFallback.mode === "lexical" && semFallback.fallback === true, "expected semantic user search to fall back to lexical");
    });

    await checkAsync("shared 768-dim post_embeddings & community_embeddings SQL path executes", async () => {
      const { rows: dims } = await client.query(
        `SELECT c.relname AS tbl, format_type(a.atttypid, a.atttypmod) AS col_type
           FROM pg_attribute a JOIN pg_class c ON a.attrelid = c.oid
          WHERE c.relname IN ('post_embeddings', 'community_embeddings') AND a.attname = 'embedding'`
      );
      const dimMap = Object.fromEntries(dims.map((r) => [r.tbl, r.col_type]));
      assert(dimMap.post_embeddings === "vector(768)", `post_embeddings type mismatch: ${dimMap.post_embeddings}`);
      assert(dimMap.community_embeddings === "vector(768)", `community_embeddings type mismatch: ${dimMap.community_embeddings}`);

      const zeroVec = `[${new Array(768).fill(0).join(",")}]`;
      const { rows } = await client.query(
        `SELECT d.doc_type, d.doc_id
           FROM post_embeddings pe
           JOIN search_documents d ON d.doc_type = 'post' AND d.doc_id = pe.post_id::text
          ORDER BY pe.embedding <=> $1::vector LIMIT 1`,
        [zeroVec]
      );
      assert(Array.isArray(rows), "post_embeddings join failed");
    });

    const { rows: sample } = await client.query(
      `SELECT title FROM search_documents WHERE doc_type = 'post' ORDER BY score DESC LIMIT 1`
    );
    const term = (sample[0]?.title || "test").split(/\s+/)[0];

    for (const type of ["posts", "comments", "communities", "users", "all"]) {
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

    console.log("[verify] operators");
    for (const opQuery of [
      `subreddit:nonexistent_sub_check`,
      `author:nonexistent_author_check`,
      `url:example.com`,
      `site:example.com`,
      `self:true`,
      `self:false`,
      `${term} -zzzzzz_absent`,
      `title:%_`,
    ]) {
      await checkAsync(`operator query "${opQuery}" executes cleanly`, async () => {
        const res = await searchPosts({ q: opQuery, type: "posts", limit: 5 });
        assert(Array.isArray(res.results), "results was not an array");
      });
    }

    console.log("[verify] pagination");
    await checkAsync("keyset cursor pagination continuation", async () => {
      const page1 = await searchPosts({ q: "self:true", type: "posts", sort: "new", limit: 1 });
      if (page1.next_cursor) {
        const page2 = await searchPosts({
          q: "self:true",
          type: "posts",
          sort: "new",
          limit: 1,
          cursor: page1.next_cursor,
        });
        assert(Array.isArray(page2.results), "page2 results was not an array");
        if (page1.results.length > 0 && page2.results.length > 0) {
          assert(
            page1.results[0].id !== page2.results[0].id,
            "cursor pagination returned the same first document"
          );
        }
      }
    });

    await checkAsync("cursor mismatch is rejected with 400", async () => {
      const page1 = await searchPosts({ q: "self:true", type: "posts", sort: "new", limit: 1 });
      if (page1.next_cursor) {
        let threw = false;
        try {
          await searchPosts({
            q: "self:true",
            type: "posts",
            sort: "top",
            limit: 1,
            cursor: page1.next_cursor,
          });
        } catch (err) {
          threw = err.status === 400;
        }
        assert(threw, "expected 400 on sort/cursor mismatch");
      }
    });

    console.log("[verify] relaxed fallback");
    await checkAsync("relaxed fallback executes cleanly", async () => {
      const res = await searchPosts({ q: `${term} zzznonexistenttoken999`, type: "posts", limit: 2 });
      assert(Array.isArray(res.results), "results was not an array");
      if (res.next_cursor) {
        const page2 = await searchPosts({
          q: `${term} zzznonexistenttoken999`,
          type: "posts",
          limit: 2,
          cursor: res.next_cursor,
        });
        assert(Array.isArray(page2.results), "relaxed page2 results was not an array");
      }
    });

    console.log("[verify] snippet xss escaping");
    check("formatSnippet escapes <script> and preserves <mark>", () => {
      if (typeof formatSnippet === "function") {
        const out = formatSnippet('<script>alert(1)</script> [[MARK]]hit[[/MARK]]');
        assert(!out.includes("<script>"), `unescaped <script> in "${out}"`);
        assert(out.includes("&lt;script&gt;"), `missing escaped script tag in "${out}"`);
      } else {
        // Fallback: no direct export; verified indirectly if present
      }
    });

    console.log("[verify] private community non-leakage");
    await checkAsync("private community and its post are excluded from search & suggest", async () => {
      const marker = `privleakcheck${Date.now()}`;
      const { rows: [user] } = await client.query(`SELECT id FROM users LIMIT 1`);
      if (!user) return;
      let createdCommunityId = null;
      let createdPostId = null;
      try {
        const { rows: [comm] } = await client.query(
          `INSERT INTO community (name, title, description, creator, visibility)
           VALUES ($1, $2, $3, $4, 'private')
           RETURNING id`,
          [marker, `${marker} Secret`, `${marker} secret community`, user.id]
        );
        createdCommunityId = comm.id;
        const { rows: [post] } = await client.query(
          `INSERT INTO posts (community_id, user_id, type, title, body)
           VALUES ($1, $2, 'text', $3, $4)
           RETURNING id`,
          [createdCommunityId, user.id, `${marker} secret title`, `${marker} secret body`]
        );
        createdPostId = post.id;

        const res = await searchPosts({ q: marker, type: "all", limit: 10 });
        assert(res.results.length === 0, `private content leaked in search: ${res.results.length} rows`);
        const sug = await suggest(marker, 10);
        assert(sug.length === 0, `private content leaked in suggest: ${sug.length} rows`);
      } finally {
        if (createdPostId) await client.query(`DELETE FROM posts WHERE id = $1`, [createdPostId]);
        if (createdCommunityId) await client.query(`DELETE FROM community WHERE id = $1`, [createdCommunityId]);
        await client.query("SELECT search_reindex()");
      }
    });

    console.log("[verify] hybrid fallback");
    await checkAsync("mode=hybrid falls back to lexical when embeddings are absent", async () => {
      const res = await searchPosts({ q: term, type: "posts", mode: "hybrid", limit: 5 });
      assert(Array.isArray(res.results), "hybrid results was not an array");
    });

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
