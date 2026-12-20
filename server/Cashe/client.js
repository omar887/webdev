const { createClient } = require("redis");

const pool = require("./server/Database_scripts/pool.js")

const client = createClient({
    url: 'redis://127.0.0.1:6379'
});
client.on('error', err => console.log('Redis Client Error', err));

await client.connect();

module.exports = client;