require('dotenv').config()
const { consume } = require('./consumer')
const embeddings = require('../Database_scripts/embeddings')
const { embded, cleantext } = require('../AI/embed')

async function handle(payload, routingKey) {
    if (routingKey == "post.deleted") {
        return
    }
    const postid = payload.data.postId
    const post = await embeddings.gettext(postid)
    const text = cleantext(post)
    const vector = await embded(text, 'RETRIEVAL_DOCUMENT')
    await embeddings.saveembedding(postid, vector)
}

function startEmbeddingsWorker() {
    if (!process.env.RABBITMQ_URL) {
        return Promise.resolve()
    }
    return consume('embedding', handle)
}

if (require.main === module) {
    startEmbeddingsWorker()
}

module.exports = { startEmbeddingsWorker }
