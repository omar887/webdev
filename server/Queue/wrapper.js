const crypto = require('crypto')
const {getchannel,exchange} = require('./connection')

async function publish(key,data) {
    if (!process.env.RABBITMQ_URL) return
    const msg={
        eventId:crypto.randomUUID(),data
    }
    const r = await getchannel()
    r.publish(exchange,key,Buffer.from(JSON.stringify(msg)),{contentType:"application/json",messageId:msg.eventId})
    
}


module.exports = {publish}