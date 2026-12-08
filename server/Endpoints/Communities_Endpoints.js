const express = require("express");
const app = express();
app.use(express.json());
app.get("/communities", (req, res) => {
    res.json({
name:"anything",
title:"startHeapProfile",
descripton: "blabla"
    })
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