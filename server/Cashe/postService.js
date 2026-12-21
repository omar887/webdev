const Cache = require("./cache.js")
const redis = require("./client.js")
const leaderboard = require("./leaderboards.js");
const posts = require("../Database_scripts/posts_scripts.js")
const votes = require("../Database_scripts/votes_scripts.js");

const postCache = new Cache(redis, { prefix: "post", ttl: 60 });

function getPost(id) {
  return postCache.get(id, posts.getById);
}

async function createPost(comm_id, user_id, title, body, image_url) {
  const post = await posts.create(comm_id, user_id, title, body, image_url);
  if (post) await leaderboard.setPostHotScore(post);
  return post;
}


async function updatePost(id, fields) {
  const updated = await posts.update(id, fields);
  if (updated) {
    await postCache.invalidate(id);
  }
  return updated;
}

async function deletePost(id) {
  const post = await posts.getById(id);       
  const deleted = await posts.deletePost(id);
  if (deleted) {
    await postCache.invalidate(id);
    if (post) await leaderboard.removePost(post);
  }
  return deleted;
}

async function votePost(userId, postId, value, isUpvote) {
  const result = await votes.votePost(userId, postId, value, isUpvote);
  if (!result) return null;                      // post not found

  if (result.changed) {
    await postCache.invalidate(postId);          // cached copy has the old score

    try {
      await leaderboard.setPostHotScore({
        id: result.id,
        community_id: result.community_id,
        score: result.score,
        created_at: result.created_at,
        is_pinned: result.is_pinned,
      });
    } catch (err) {
      console.error("Leaderboard sync failed:", err);
    }
  }
  return result;
}

module.exports = { getPost, getPosts: posts.getByIds, updatePost, deletePost, createPost, votePost, getOwnerId: posts.getOwnerId, getPostAccess: posts.getPostAccess };