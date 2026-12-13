const Cache = require("./cache.js")
const redis = require("./client.js")
const posts = require("../Database_scripts/posts_scripts.js")

const postCache = new Cache(redis, { prefix: "post", ttl: 60 });

function getPost(id) {
  return postCache.get(id, posts.getById);
}

async function updatePost(id, fields) {
  const updated = await posts.update(id, fields);
  if (updated) await postCache.invalidate(id);
  return updated;
}

async function deletePost(id) {
  const deleted = await posts.deletePost(id);
  if (deleted) await postCache.invalidate(id);
  return deleted;
}

module.exports = { getPost, updatePost, deletePost, createPost: posts.create, getOwnerId: posts.getOwnerId };