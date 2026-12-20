const redis = require("./client.js");
const posts = require("../Database_scripts/posts_scripts.js");

const MAX = 5000;
const SUFFIX = { hot: "hot", top: "top:alltime" };
const SCORE_COLUMN = { hot: "hot_score", top: "score" };

function boardKey(type, communityId = null) {
  const suffix = SUFFIX[type];
  if (!suffix) throw new Error(`Unknown board type: ${type}`);
  return communityId ? `lb:sub:${communityId}:${suffix}` : `lb:posts:${suffix}`;
}

function hotScore(score, createdAtMs) {
  const order = Math.log10(Math.max(Math.abs(score), 1));
  const sign = score > 0 ? 1 : score < 0 ? -1 : 0;
  const seconds = createdAtMs / 1000 - 1134028003;
  return sign * order + seconds / 45000;
}

// post = { id, community_id, score, created_at, is_pinned }
async function setPostHotScore(post) {
  const hot = hotScore(post.score, new Date(post.created_at).getTime());
  await posts.setHotScore(post.id, hot);            

  try {  
   
    const cid = post.community_id;

    const boards = [
      { key: boardKey("hot", cid), score: hot },
      { key: boardKey("top", cid), score: post.score },
      { key: boardKey("hot"),      score: hot },
      { key: boardKey("top"),      score: post.score },
    ];                                           
   
    const m = redis.multi();

    for (const b of boards) {
      if (post.is_pinned) {
        m.zRem(b.key, post.id);                        // pinned posts stay off every board
      } else {
        m.zAdd(b.key, { score: b.score, value: post.id });
        m.zRemRangeByRank(b.key, 0, -(MAX + 1));       // keep the top 5000 per board
      }
    }
    await m.exec();
  } catch (err) {
    console.error("Leaderboard update failed:", err); 
  }
  return hot;
}

async function removePost(post) {
  try {
    const cid = post.community_id;
    await redis.multi()
      .zRem(boardKey("hot", cid), post.id)
      .zRem(boardKey("top", cid), post.id)
      .zRem(boardKey("hot"), post.id)
      .zRem(boardKey("top"), post.id)
      .exec();
  } catch (err) { console.error(err); }
}

async function removeCommunity(communityId, postIds) {
    const postIds = await posts.getIdsByCommunity(communityId);  
    //i should call community deleltion from here                           
    //if the communitie arent fount i should return   
  
    try {
    const m = redis.multi()
      .del(boardKey("hot", communityId))
      .del(boardKey("top", communityId));

    for (let i = 0; i < postIds.length; i += 500) {
      const chunk = postIds.slice(i, i + 500);
      m.zRem(boardKey("hot"), chunk);
      m.zRem(boardKey("top"), chunk);
    }
    await m.exec();
  } catch (err) {
    console.error(err);
  }
}

async function rebuildBoard(type, communityId = null) {
  const rows = await posts.getBoardRows(SCORE_COLUMN[type], communityId, MAX);
  if (rows.length === 0) return;
  await redis.zAdd(
    boardKey(type, communityId),
    rows.map(r => ({ score: r.score, value: r.id }))
  );
}

async function getPostIds(type, communityId = null, start = 0, size = 25) {
  const key = boardKey(type, communityId);
  if (!(await redis.exists(key))) await rebuildBoard(type, communityId);

  // ask for one extra so we can tell whether more exist
  const ids = await redis.zRange(key, start, start + size, { REV: true });

  return {
    ids: ids.slice(0, size),
    hasMore: ids.length > size,
  };
}


module.exports = { hotScore, setPostHotScore, removePost, removeCommunity, getPostIds };