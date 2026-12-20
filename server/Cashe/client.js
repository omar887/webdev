const { createClient } = require("redis");

const client = createClient({
    url: 'redis://127.0.0.1:6379'
});
client.on('error', err => console.log('Redis Client Error', err));

client.connect().catch(err => console.log('Redis connect failed', err.message));

module.exports = client;