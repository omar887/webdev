const { Partitioners } = require("kafkajs")
const kafka = require("./client")

const producer = kafka.producer({
    createPartitioner: Partitioners.DefaultPartitioner // stupid warning
})

let connecting = null
function connectOnce() {
    if (!connecting) {
        connecting = producer.connect().catch((err) => {
            connecting = null // on error
            throw err
        })
    }
    return connecting
}

async function publish(topic, key, payload) {
    await connectOnce()
    await producer.send({
        topic,
        messages: [{ key: String(key), value: JSON.stringify(payload) }],
    })
}

module.exports = { publish }