const express = require("express")
const cors = require("cors");

const app = express()
app.use(express.json());
app.use(cors({ origin: "http://localhost:5173", credentials: true }));

app.get("/posts/:postid/comments", (req,res) => {
    try{
        postid = req.params.postid
        // post = getPostByID(postid)
        // comments = getPostComments(postid, n=20) (maybe a cap? idk)

        res.json([
            {
                "id": 1,
                "username": "SigmaUser",
                "body": "sigma comment",
                "created_at": 100,
                "upvotes": 10
            },
            {
                "id": 2,
                "username": "NotSoSigmaUser",
                "body": "mid",
                "created_at": 200,
                "upvotes": -100
            }
        ])

    } catch (err){
        console.error(err);
        res.status(500).json({ error: "Internal server error" });
    }
})

app.post("/posts/:postid/comments", (req,res) => {
    try{

    } catch (err){
        console.error(err);
        res.status(500).json({ error: "Internal server error" });
    }
})

app.get("/comments/:id", (req,res) => {
    try{

        postid = req.params.postid
        id = req.params.id
        // comment = getCommentByID(id)

        res.json([
            {
                "id": {id},
                "username": "SigmaUser",
                "body": "sigma comment",
                "created_at": 100,
                "upvotes": 10
            }
        ])

    } catch (err){
        console.error(err);
        res.status(500).json({ error: "Internal server error" });
    }
})

app.patch("/comments/:id", (req,res) => {
    try{

    } catch (err){
        console.error(err);
        res.status(500).json({ error: "Internal server error" });
    }
})

app.delete("/comments/:id", (req,res) => {
    try{
        
    } catch (err){
        console.error(err);
        res.status(500).json({ error: "Internal server error" });
    }
})

app.post("/comments/:id/vote", (req,res) => {
    try{
        console.log("HEEEEEEEEEEEEELP HE IS VOTING")
    } catch (err){
        console.error(err);
        res.status(500).json({ error: "Internal server error" });
    }
})

app.listen(3000)

console.log("ts active")