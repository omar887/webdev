const { createClient } = require("redis");

const client = createClient({
    url: process.env.REDIS_URL,
    socket: {
        reconnectStrategy: (retries) => Math.min(retries * 500, 10000),
    },
});
client.on('error', err => console.log('Redis Client Error', err));

if (process.env.REDIS_URL) {
    client.connect().catch(err => console.error("Redis connect failed:", err.message));
}

module.exports = client;
