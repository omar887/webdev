const Cache = require("./cache.js")
const redis = require("./client.js")
const leaderboard = require("./leaderboards.js");
const posts = require("../Database_scripts/posts_scripts.js")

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

module.exports = { getPost, updatePost, deletePost, createPost, getOwnerId: posts.getOwnerId };