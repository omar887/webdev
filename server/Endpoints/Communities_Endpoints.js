const express = require("express");
const app = express();
const scripts = require("../Database_scripts/community_scripts")
app.use(express.json());

app.get("/communities", async (req, res) => {
    res.json(  {communities: await scripts.getAllCommunities()})
});
app.get("/communities/:id",(req,res)=>{
    const id= req.params.id
    res.json({
        images:"url must be here",
        
    })
});
app.get("/communities/:id/posts", (req, res) => {
    const id = req.params.id;

    res.json({
        posts: [
            {
                id: "post-1",
                title: "Best games this year",
                body: "What is your favorite game?",
                score: 15
            },
            {
                id: "post-2",
                title: "Gaming setup",
                body: "Here is my new setup",
                score: 20
            }
        ]
    });
});
app.get("/communities/:id/members",(req,res)=>{
    const id= req.params.id
    res.json({
        members:[
            "ahmed", "mohamed"
        ]
    })
});


app.post("/communities",(req,res)=>{
    const {name,title,descripton,creator,visibility,is_nsfw} = req.body
    res.json({message: "created successfully"})
});
app.post

app.post("/communities/:id/members", (req, res) => {
    const id = req.params.id;

    res.json({
        community_id: id,
        is_member: true,
        member_count: 101
    });
});

app.patch("/communities/:id", (req, res) => {
    const id = req.params.id;

    const {
        title,
        description,
        visibility,
        is_nsfw,
        image
    } = req.body;

    res.json({
        message: "Community update data received"
    });
});
app.delete("/communities/:id", (req, res) => {
    const id = req.params.id;

    res.json({
        message: "Community deletion request received"
    });
});
app.delete("/communities/:id/members/me", (req, res) => {//ask omar abt the me 
    const id = req.params.id;

    res.json({
        is_member: false,
        member_count: 100
    });
});