const express = require("express");
const scripts = require("../Cashe/postService.js");
const verifytoken = require("../Authentication/authenticate.js")
const { publish } = require("../Queue/wrapper")
const leaderboard = require("../Cashe/leaderboards.js");
const votes = require("../Database_scripts/votes_scripts");
const isimageurl = require("./imageurl");
const router = express.Router();

router.get("/posts/:postid", verifytoken.optional, async (req, res) => {
    try{
        const post = await scripts.getPost(req.params.postid);
        
        if (!post) {
            return res.status(404).json({ error: "Post not found" });
        }

        res.json(post);

    } catch (err) {
        console.error(err);
        res.status(500).json({ error: "Internal server error" });
    }

}); // get a specific post

router.post("/posts" ,verifytoken , async (req , res) => {
    try{
       
        const {comm_id, title, body, image_url } = req.body
        
        const user_id = req.user.id;
        
        if (!comm_id || !title?.trim()) {
          return res.status(400).json({ error: "comm_id and title are required" });
        }

        if (!body?.trim() && !image_url) {
          return res.status(400).json({ error: "must have some content" });
        }

        if (image_url && !isimageurl(image_url)) {
          return res.status(400).json({ error: "image url must be an http or https link" });
        }

        const thing = await scripts.createPost(comm_id, user_id, title, body, image_url);
        publish("post.created", { postId: thing.id });
        
        res.status(201).json(thing);

    } catch (err) {
        console.error(err);
        res.status(500).json({ error: "Internal server error" });
    }

}); // post a new post

router.patch("/posts/:postid", verifytoken, async (req, res) => {
  try {
    const postId = req.params.postid;
    const { title, body, image_url} = req.body;

    if (title === undefined && body==undefined&& image_url === undefined ) {
      return res.status(400).json({ error: "Nothing to update" });
    }

    if (image_url && !isimageurl(image_url)) {
      return res.status(400).json({ error: "image url must be an http or https link" });
    }

    const OwnerID = await scripts.getOwnerId(postId);
    if (OwnerID === null) {
        return res.status(404).json({ error: "Post not found" });
    }

    if (String(OwnerID) !== String(req.user.id)) {
        return res.status(403).json({ error: "You can only edit your own posts" });
    }

    const updated = await scripts.updatePost(postId, { title, body, image_url });
    publish("post.updated", { postId: postId });

    res.status(200).json(updated);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Internal server error" });
  }
}); //update a post

router.delete("/posts/:postid" , verifytoken, async (req , res) => {
    try{
        
        const post_id = req.params.postid

        const access = await scripts.getPostAccess(post_id);
        if (!access) {
            return res.status(404).json({ error: "Post not found" });
        }

        const isOwner = String(access.user_id) === String(req.user.id);
        const isMod = String(access.creator) === String(req.user.id);
        if (!isOwner && !isMod) {
            return res.status(403).json({ error: "Only the post author or community creator can remove this post" });
        }
        
        let val = await scripts.deletePost(post_id);
        if(val){
        publish("post.deleted", { postId: post_id });
        res.status(204).end();
        }else{
            res.status(404).json({error:"item not found"})
        }
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: "Internal server error" });
    }
}); // delete a post yes

router.get("/posts", verifytoken.optional, async (req, res) => {
  try {

    const inpLimit = parseInt(req.query.limit);
    const inpOffset = parseInt(req.query.offset);

    const sort = req.query.sort === "top" ? "top" : "hot";
    const offset = Math.max(Number.isNaN(inpOffset) ? 0 : inpOffset, 0);
    const limit = Math.min(Math.max(Number.isNaN(inpLimit) ? 25 : inpLimit, 1), 50);

    const { ids, hasMore } = await leaderboard.getPostIds(sort, null, offset, limit);
    const posts = await scripts.getPosts(ids);

    let myVotes = {};
    if (req.user && ids.length > 0) {
      const status = await votes.getVotesStatus(req.user.id, ids, []);
      myVotes = status.posts;
    }

    res.json({
      posts: posts.map((p) => ({ ...p, user_vote: myVotes[p.id] ?? 0 })),
      hasMore,
      nextOffset: offset + ids.length,
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Internal server error" });
  }
});


module.exports = router
