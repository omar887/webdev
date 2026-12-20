const amqp = require("amqplib")
require('dotenv').config()
const exchange = "content"
const bindingskeys = [{queue:"classfier",key:"post.created"},
    {queue:"classfier",key:"post.updated"},
    {queue:"embedding",key:"post.created"},{queue:"embedding",key:"post.updated"},{queue:"embedding",key:"post.deleted"}]
let channel = null         
let connecting = null
async function setup(r) {
    await r.assertExchange(exchange,"direct",{durable:true})
    await r.assertQueue("classfier",{durable:true})
    await r.assertQueue("embedding",{durable:true})
    for( const b of bindingskeys){
        await r.bindQueue(b.queue,exchange,b.key)
    }  
}

async function connect() {
    const connection = await amqp.connect(process.env.RABBITMQ_URL)
    connection.on("close", () => {
        channel=null
    })
    connection.on("error", (err) => {
        console.error("error:", err.message)
    })
    const r=await connection.createChannel()
    await setup(r)
    return r
}

async function getchannel() {
    if (channel){
        return channel
    }
    if(!connecting){
        connecting =connect()
    }
    try {
        channel =await connecting
        return channel
    } finally {
        connecting=null
    }
}
module.exports = {getchannel,exchange};