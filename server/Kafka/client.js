require("dotenv").config()
const { Kafka } = require("kafkajs")

const kafka = new Kafka({
    clientId: "mr-kafka",
    brokers: [process.env.KAFKA_BROKER || "localhost:9092"],
})

module.exports = kafka