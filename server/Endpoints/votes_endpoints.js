const express = require("express");
const verifytoken = require("../Authentication/authenticate");
const votes = require("../Database_scripts/votes_scripts");
const post_service = require("../Cashe/postService.js");



const router = express.Router();

const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const intRegex = /^[1-9]\d*$/;

function readVoteBody(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return null;
  }
  if (body.value !== undefined) {
    if (body.value === 1 || body.value === -1 || body.value === 0) {
      return { value: body.value };
    }
    return null;
  }
  if (typeof body.isUpvote === "boolean") {
    return { isUpvote: body.isUpvote };
  }
  return null;
}

function parseIdList(raw, regex) {
  if (raw === undefined || raw === "") {
    return [];
  }
  if (typeof raw !== "string") {
    return null;
  }
  const items = raw
    .split(",")
    .map((id) => id.trim())
    .filter(Boolean);
  if (items.length > 100) {
    return null;
  }
  const unique = [...new Set(items)];
  for (const id of unique) {
    if (!regex.test(id)) {
      return null;
    }
  }
  return unique;
}

router.post("/posts/:postId/vote", verifytoken, async (req, res) => {
  try {
    const postId = String(req.params.postId || "").trim();
    if (!uuidRegex.test(postId)) {
      return res.status(400).json({ error: "Invalid post id" });
    }

    const input = readVoteBody(req.body);
    if (!input) {
      return res.status(400).json({ error: "value must be 1, -1, or 0" });
    }

    const result = await post_service.votePost(req.user.id, postId, input.value, input.isUpvote);
    if (!result) {
      return res.status(404).json({ error: "Post not found" });
    }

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
    console.error(err);
    return res.status(500).json({ error: "Internal server error" });
  }
});

router.get("/posts/:postId/vote", verifytoken, async (req, res) => {
  try {
    const postId = String(req.params.postId || "").trim();
    if (!uuidRegex.test(postId)) {
      return res.status(400).json({ error: "Invalid post id" });
    }

    const result = await votes.getPostVote(req.user.id, postId);
    if (!result) {
      return res.status(404).json({ error: "Post not found" });
    }

    return res.json({
      postId: result.postId,
      score: result.score,
      userVote: result.userVote,
      upvotes: result.score,
    });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: "Internal server error" });
  }
});

router.post("/comments/:commentId/vote", verifytoken, async (req, res) => {
  try {
    const commentId = String(req.params.commentId || "").trim();
    if (!intRegex.test(commentId)) {
      return res.status(400).json({ error: "Invalid comment id" });
    }

    const input = readVoteBody(req.body);
    if (!input) {
      return res.status(400).json({ error: "value must be 1, -1, or 0" });
    }

    const result = await votes.voteComment(req.user.id, commentId, input.value, input.isUpvote);
    if (!result) {
      return res.status(404).json({ error: "Comment not found" });
    }

    return res.json({
      commentId: result.commentId,
      score: result.score,
      userVote: result.userVote,
      upvotes: result.score,
    });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: "Internal server error" });
  }
});

router.get("/comments/:commentId/vote", verifytoken, async (req, res) => {
  try {
    const commentId = String(req.params.commentId || "").trim();
    if (!intRegex.test(commentId)) {
      return res.status(400).json({ error: "Invalid comment id" });
    }

    const result = await votes.getCommentVote(req.user.id, commentId);
    if (!result) {
      return res.status(404).json({ error: "Comment not found" });
    }

    return res.json({
      commentId: result.commentId,
      score: result.score,
      userVote: result.userVote,
      upvotes: result.score,
    });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: "Internal server error" });
  }
});

router.get("/votes/status", verifytoken, async (req, res) => {
  try {
    const postIds = parseIdList(req.query.postIds, uuidRegex);
    if (postIds === null) {
      return res.status(400).json({ error: "Invalid postIds" });
    }

    const commentIds = parseIdList(req.query.commentIds, intRegex);
    if (commentIds === null) {
      return res.status(400).json({ error: "Invalid commentIds" });
    }

    const data = await votes.getVotesStatus(req.user.id, postIds, commentIds);
    return res.json(data);
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: "Internal server error" });
  }
});

module.exports = router;
