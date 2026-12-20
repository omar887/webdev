class Cache {
  constructor(redis, { prefix, ttl }) {
    this.redis = redis;
    this.prefix = prefix; 
    this.ttl = ttl;       
  }

  key(id) {
    return `${this.prefix}:${id}`;
  }

  async get(id, loader) {
    try {
      const cached = await this.redis.get(this.key(id));
      if (cached) return JSON.parse(cached);  
    } catch (err) {
      console.error("cache read failed:", err.message);
    }

    const value = await loader(id);           
    if (value) {
      try {
        await this.redis.set(this.key(id), JSON.stringify(value), { EX: this.ttl });
      } catch (err) {
        console.error("cache write failed:", err.message);
      }
    }
    return value;
  }

  async invalidate(id) {
    try {
      await this.redis.del(this.key(id));
    } catch (err) {
      console.error("cache delete failed:", err.message);
    }
  }
}

module.exports = Cache;