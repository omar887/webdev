require('dotenv').config()
const {consume} = require('./consumer')
const posts = require('../Database_scripts/posts_scripts')

async function handle(data,key) {
    const postid = data.data.postid
    const post = await posts.getById(postid)
}
consume("classfier",handle)