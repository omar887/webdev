


const express = require("express");
const scripts = require("../Database_scripts/community_scripts");
const verifytoken = require("../Authentication/authenticate");
app.use(express.json());
const router = express.Router();

app.get("/communities",verifytoken, async (req, res) => {
    res.json(  {communities: await scripts.getAllCommunities()})
});
router.get("/communities/:id", verifytoken, async (req, res) => {
    const id = req.params.id;

    const community = await scripts.getCommunityById(id);

    if (!community) {
        return res.status(404).json({
            error: "Community not found"
        });
    }

    res.json({ community });
});
router.get("/communities/:id/posts", verifytoken, async (req, res) => {
    const id = req.params.id;
    const community = await scripts.getCommunityById(id);
    if (!community) {
        return res.status(404).json({
            error: "Community not found"
        });
    }
    const posts = await scripts.getCommunityPosts(id);
    res.json({ posts });


});get("/communities/:id/members",(req,res)=>{
    const id= req.params.id
    res.json({
        members:[
            "ahmed", "mohamed"
        ]
    })
});


router.post("/communities",(req,res)=>{
    const {name,title,descripton,creator,visibility,is_nsfw} = req.body
    res.json({message: "created successfully"})
});
app.post

router.post("/communities/:id/members", (req, res) => {
    const id = req.params.id;

    res.json({
        community_id: id,
        is_member: true,
        member_count: 101
    });
});

router.patch("/communities/:id", (req, res) => {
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
router.delete("/communities/:id", (req, res) => {
    const id = req.params.id;

    res.json({
        message: "Community deletion request received"
    });
});
router.delete("/communities/:id/members/me", (req, res) => {//ask omar abt the me 
    const id = req.params.id;

    res.json({
        is_member: false,
        member_count: 100
    });
});
module.exports = router;