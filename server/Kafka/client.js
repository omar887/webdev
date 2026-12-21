require("dotenv").config()
const fs = require("fs")
const { Kafka } = require("kafkajs")

let kafka = null
if (process.env.KAFKA_BROKER && process.env.KAFKA_CA_PATH) {
    kafka = new Kafka({
        clientId: "mr-kafka",
        brokers: [process.env.KAFKA_BROKER],
        ssl: { ca: [fs.readFileSync(process.env.KAFKA_CA_PATH, "utf-8")] },
        sasl: {
            mechanism: "scram-sha-256",
            username: process.env.KAFKA_USERNAME,
            password: process.env.KAFKA_PASSWORD,
        },
    })
}

module.exports = kafka
