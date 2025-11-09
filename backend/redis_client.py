import os
import redis.asyncio as redis
from urllib.parse import quote

redis_host = os.environ.get('REDIS_HOST', 'localhost')
redis_port = int(os.environ.get('REDIS_PORT', 6379))

# Create Redis client with connection error handling
try:
    redis_client = redis.Redis(host=redis_host, port=redis_port, db=0, decode_responses=False)
except Exception as e:
    print(f"Warning: Redis connection failed: {e}")
    redis_client = None

async def add_key_value_redis(key, value, expire=None):
    if redis_client is None:
        raise Exception("Redis is not connected. Please start Redis server.")
    await redis_client.set(key, value)
    if expire:
        await redis_client.expire(key, expire)

async def get_value_redis(key):
    if redis_client is None:
        raise Exception("Redis is not connected. Please start Redis server.")
    return await redis_client.get(key)

async def delete_key_redis(key):
    if redis_client is None:
        raise Exception("Redis is not connected. Please start Redis server.")
    await redis_client.delete(key)
