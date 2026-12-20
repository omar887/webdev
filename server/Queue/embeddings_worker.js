require('dotenv').config()
const { consume } = require('./consume')
const embeddings = require('../Database_scripts/embeddings')
const {embded,cleantext} = require('../AI/embed')

async function handle(payload,routingKey) {
    const postid = payload.data.postid
    const post = await embeddings.gettext(postid)
    const text = cleantext(post)
    const vector = await embded(text,'RETRIEVAL_DOCUMENT')
    await embeddings.saveembedding(postid,vector)
    consume('embedding', handle)
}