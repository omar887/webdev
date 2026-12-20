const express = require("express");
const scripts = require("../Cashe/postService.js");
const verifytoken = require("../Authentication/authenticate.js")
const { publish } = require("../Queue/wrapper")
const router = express.Router();
router.use(express.json());

router.get("/posts/:postid" ,verifytoken, async (req , res) => {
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

        const OwnerID = await scripts.getOwnerId(post_id);
        if (OwnerID === null) {
            return res.status(404).json({ error: "Post not found" });
        }

        if (String(OwnerID) !== String(req.user.id)) {
            return res.status(403).json({ error: "You can only delete your own posts" });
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

module.exports = router