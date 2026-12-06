const express = require("express");
const scripts = require("posts_scripts")
const verifytoken = require("server/Authentication/authenticate.js")
app.use(express.json());
const app = express()

app.get("/posts/:postid" , async (req , res) => {
    try{
        const post = await scripts.getbyId(req.params.postid);
        
        if (!post) {
            return res.status(404).json({ error: "Post not found" });
        }

        res.json(post);

    } catch (err) {
        console.error(err);
        res.status(500).json({ error: "Internal server error" });
    }

}); // get a specific post

app.post("/posts" ,verifytoken , async (req , res) => {
    try{
       
        const {comm_id, title, image_url } = req.body
        
        const user_id = req.user.user_id;
        
        if (!comm_id || !title) {
          return res.status(400).json({ error: "comm_id and title are required" });
        }
        
        thing = {
            comm_id : comm_id,
            user_id : user_id,
            title : title,
            image_url : image_url,
        }
        
        await scripts.create(comm_id , user_id , title , image_url);
        
        res.status(201).json(thing);

    } catch (err) {
        console.error(err);
        res.status(500).json({ error: "Internal server error" });
    }

}); // post a new post

app.patch("/posts/:postid", auth, async (req, res) => {
  try {
    const postId = req.params.postid;
    const { title, image_url} = req.body;

    if (title === undefined && image_url === undefined) {
      return res.status(400).json({ error: "Nothing to update" });
    }

    const existing = await scripts.getbyId(postId);
    if (!existing) {
      return res.status(404).json({ error: "Post not found" });
    }

    if (existing.user_id !== req.user.id) {
      return res.status(403).json({ error: "You can only edit your own posts" });
    }

    const updated = await scripts.update(postId, { title, image_url });

    res.status(200).json(updated);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Internal server error" });
  }
}); //update a post

app.delete("/posts/:postid" , async (req , res) => {
    try{
        
        const post_id = req.params.postid

        const existing = await scripts.getbyId(postId);
        if (!existing) {
            return res.status(404).json({ error: "Post not found" });
        }

        if (existing.user_id !== req.user.id) {
            return res.status(403).json({ error: "You can only delete your own posts" });
        }
        
        await scripts.delete(postid);
        
        res.status(204);

    } catch (err) {
        console.error(err);
        res.status(500).json({ error: "Internal server error" });
    }
}); // delete a post yes