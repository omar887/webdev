const {getchannel} = require('./connection')
async function sendmsg(r, handler, msg) {
    try {
        const payload = JSON.parse(msg.content.toString())
        await handler(payload,msg.fields.routingKey)
        r.ack(msg)
    } catch (err) {
        console.error("error:", err.message)
        r.nack(msg, false, false)
    }
}
async function consume(queuename,handler) {
    const r = await getchannel()
    await r.prefetch(5)
    await r.consume(queuename,(msg)=>sendmsg(r,handler,msg))
}

module.exports={consume}