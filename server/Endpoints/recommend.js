const express = require('express')
const verifytoken = require('../Authentication/authenticate')
const embeddings = require('../Database_scripts/embeddings')
const { embded } = require('../AI/embed')
const router = express.Router()

router.get('/posts/:postid/similar',async (req,res)=>{
    try{
        const posts = await embeddings.getsimilarposts(req.params.postid,5)
        res.json(posts)
    } catch(err){
        res.status(400).json({error:err.message})
    }
})

router.get('/search/semantic',async (req,res) =>{
    try{
        const vector = await embded(req.query.q,'RETRIEVAL_QUERY')
        const posts = await embeddings.searchpostsbyvector(vector,20)
        res.json(posts)


    } catch(err){
        res.status(400).json({error : err.message})
    }
})
router.get('/foryou',verifytoken,async (req,res)=>{
    const posts = await embeddings.getforyouposts(req.user.id,100)
    res.json(posts)
})

module.exports = router