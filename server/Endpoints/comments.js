const express = require("express")
const cors = require("cors");

const app = express()
app.use(express.json());
app.use(cors({ origin: "http://localhost:5173", credentials: true }));

app.get("/posts/:postid/comments", (req,res) => {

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
        }
    ])
})

app.listen(3000)

console.log("ts active")