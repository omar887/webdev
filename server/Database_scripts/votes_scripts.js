const pool = require("./pool");

function resolveNextVote(oldVote, value, isUpvote) {
  if (value !== undefined) {
    return value;
  }
  const dir = isUpvote ? 1 : -1;
  return oldVote === dir ? 0 : dir;
}

async function votePost(userId, postId, value, isUpvote) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    const postRes = await client.query(
      "SELECT id, user_id, score, community_id, created_at, is_pinned FROM posts WHERE id = $1 FOR UPDATE",
      [postId]

    );
    const post = postRes.rows[0];
    if (!post) {
      await client.query("ROLLBACK");
      return null;
    }

    const existing = await client.query(
      "SELECT voted FROM user_interaction_posts WHERE user_id = $1 AND post_id = $2",
      [userId, postId]
    );
    const oldVote = existing.rows[0] ? Number(existing.rows[0].voted) : 0;
    const newVote = resolveNextVote(oldVote, value, isUpvote);
    const delta = newVote - oldVote;

    if (delta !== 0) {
      if (newVote === 0) {
        await client.query(
          "DELETE FROM user_interaction_posts WHERE user_id = $1 AND post_id = $2",
          [userId, postId]
        );
      } else {
        await client.query(
          `INSERT INTO user_interaction_posts (user_id, post_id, voted)
           VALUES ($1, $2, $3)
           ON CONFLICT (user_id, post_id)
           DO UPDATE SET voted = EXCLUDED.voted
           WHERE user_interaction_posts.voted IS DISTINCT FROM EXCLUDED.voted`,
          [userId, postId, newVote]
        );
      }

      if (String(post.user_id) !== String(userId)) {
        await client.query(
          "UPDATE users SET karma = karma + $1 WHERE id = $2",
          [delta, post.user_id]
        );
      }
    }

    const updated = await client.query(
      "SELECT score FROM posts WHERE id = $1",
      [postId]
    );
    await client.query("COMMIT");


    return {
      id: post.id,
      score: Number(updated.rows[0].score),
      userVote: newVote,
      changed: delta !== 0,
      community_id: post.community_id,
      created_at: post.created_at,
      is_pinned: post.is_pinned,
    };
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

async function voteComment(userId, commentId, value, isUpvote) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    const commentRes = await client.query(
      "SELECT id, user_id, score, deleted_at FROM comments WHERE id = $1 FOR UPDATE",
      [commentId]
    );
    const comment = commentRes.rows[0];
    if (!comment || comment.deleted_at !== null) {
      await client.query("ROLLBACK");
      return null;
    }

    const existing = await client.query(
      "SELECT voted FROM user_interaction_comments WHERE user_id = $1 AND comment_id = $2",
      [userId, commentId]
    );
    const oldVote = existing.rows[0] ? Number(existing.rows[0].voted) : 0;
    const newVote = resolveNextVote(oldVote, value, isUpvote);
    const delta = newVote - oldVote;

    if (delta !== 0) {
      if (newVote === 0) {
        await client.query(
          "DELETE FROM user_interaction_comments WHERE user_id = $1 AND comment_id = $2",
          [userId, commentId]
        );
      } else {
        await client.query(
          `INSERT INTO user_interaction_comments (user_id, comment_id, voted)
           VALUES ($1, $2, $3)
           ON CONFLICT (user_id, comment_id)
           DO UPDATE SET voted = EXCLUDED.voted
           WHERE user_interaction_comments.voted IS DISTINCT FROM EXCLUDED.voted`,
          [userId, commentId, newVote]
        );
      }

      if (String(comment.user_id) !== String(userId)) {
        await client.query(
          "UPDATE users SET karma = karma + $1 WHERE id = $2",
          [delta, comment.user_id]
        );
      }
    }

    const updated = await client.query(
      "SELECT score FROM comments WHERE id = $1",
      [commentId]
    );
    await client.query("COMMIT");

    return {
      commentId: Number(comment.id),
      score: Number(updated.rows[0].score),
      userVote: newVote,
    };
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

async function getPostVote(userId, postId) {
  const postRes = await pool.query(
    "SELECT id, score FROM posts WHERE id = $1",
    [postId]
  );
  const post = postRes.rows[0];
  if (!post) {
    return null;
  }

  const voteRes = await pool.query(
    "SELECT voted FROM user_interaction_posts WHERE user_id = $1 AND post_id = $2",
    [userId, postId]
  );

  return {
    postId: post.id,
    score: Number(post.score),
    userVote: voteRes.rows[0] ? Number(voteRes.rows[0].voted) : 0,
  };
}

async function getCommentVote(userId, commentId) {
  const commentRes = await pool.query(
    "SELECT id, score, deleted_at FROM comments WHERE id = $1",
    [commentId]
  );
  const comment = commentRes.rows[0];
  if (!comment || comment.deleted_at !== null) {
    return null;
  }

  const voteRes = await pool.query(
    "SELECT voted FROM user_interaction_comments WHERE user_id = $1 AND comment_id = $2",
    [userId, commentId]
  );

  return {
    commentId: Number(comment.id),
    score: Number(comment.score),
    userVote: voteRes.rows[0] ? Number(voteRes.rows[0].voted) : 0,
  };
}

async function getVotesStatus(userId, postIds = [], commentIds = []) {
  const posts = {};
  const comments = {};

  if (postIds.length > 0) {
    const postRes = await pool.query(
      "SELECT post_id, voted FROM user_interaction_posts WHERE user_id = $1 AND post_id = ANY($2::uuid[])",
      [userId, postIds]
    );
    for (const row of postRes.rows) {
      posts[row.post_id] = Number(row.voted);
    }
  }

  if (commentIds.length > 0) {
    const commentRes = await pool.query(
      "SELECT comment_id, voted FROM user_interaction_comments WHERE user_id = $1 AND comment_id = ANY($2::bigint[])",
      [userId, commentIds]
    );
    for (const row of commentRes.rows) {
      comments[String(row.comment_id)] = Number(row.voted);
    }
  }

  return { posts, comments };
}

module.exports = {
  votePost,
  voteComment,
  getPostVote,
  getCommentVote,
  getVotesStatus,
};
