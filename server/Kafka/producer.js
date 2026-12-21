const { Partitioners } = require("kafkajs")
const kafka = require("./client")

const producer = kafka
    ? kafka.producer({ createPartitioner: Partitioners.DefaultPartitioner })
    : null

let connecting = null
function connectOnce() {
    if (!connecting) {
        connecting = producer.connect().catch((err) => {
            connecting = null
            throw err
        })
    }
    return connecting
}

async function publish(topic, key, payload) {
    if (!producer) return
    await connectOnce()
    await producer.send({
        topic,
        messages: [{ key: String(key), value: JSON.stringify(payload) }],
    })
}

module.exports = { publish }
