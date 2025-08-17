import Bottleneck from "bottleneck";
import Redis from "ioredis";

const redisOptions = {
  clientOptions: {
    host: "localhost",
    port: 6379,
    username: "default",
    password: "redis",
  },
  Redis: Redis, // Redis constructor
  datastore: "ioredis", // This tells Bottleneck to use Redis
};

const limiter1 = new Bottleneck({
  maxConcurrent: 5,
  ...redisOptions,
});

const limiter2 = new Bottleneck({
  id: "limiter2", // Required for Redis clustering
  maxConcurrent: 1,
  ...redisOptions,
});

const createBottleneckRetry = (
  maxRetries: number = 3,
  baseDelay: number = 500
) => {
  return async (error: any, jobInfo: Bottleneck.EventInfoRetryable) => {
    const id = jobInfo.options.id || "unknown";
    console.warn(`🔄 Job ${id} failed: ${error.message}`);

    if (jobInfo.retryCount < maxRetries) {
      const delay = baseDelay * Math.pow(2, jobInfo.retryCount); // Exponential backoff
      console.log(
        `⏳ Retrying job ${id} in ${delay}ms (attempt ${
          jobInfo.retryCount + 1
        }/${maxRetries})`
      );
      return delay;
    }

    console.error(
      `❌ Job ${id} failed permanently after ${jobInfo.retryCount} retries`
    );
  };
};

// Apply retry logic to limiters
limiter1.on("failed", createBottleneckRetry(3, 500)); // 3 retries, 500ms base delay
limiter2.on("failed", createBottleneckRetry(2, 1000)); // 2 retries, 1000ms base delay

limiter1.on("retry", (error, jobInfo) => {
  console.log(`🔄 Now retrying job ${jobInfo.options.id}`);
});

limiter1.on("error", (err) => {
  console.log("limiter1 error", err);
});
limiter2.on("error", (err) => {
  console.log("limiter2 error", err);
});

const testFnBase = async (arg1: string, arg2: {}): Promise<number> => {
  const randomDelay = Math.floor(10000 * Math.random());

  if (Math.random() < 0.5) {
    throw new Error("test error");
  }
  console.log(arg1, arg2, randomDelay);
  return new Promise<number>((resolve) => {
    setTimeout(() => {
      resolve(randomDelay);
    }, randomDelay);
  });
};

const testFn1 = limiter1.wrap(testFnBase);
const testFn2 = limiter2.wrap(testFnBase);

const test = async () => {
  console.log("🚀 Testing Bottleneck built-in retry functionality...\n");

  const results = await Promise.all(
    Array.from({ length: 5 }).map(async (_, index) => {
      // Use limiter.schedule() with job ID for better retry tracking
      return await testFn1(`\nlimiter1-${index}\n`, {
        arg2: `arg2-${index}-1\n`,
      });
    })
  );
  console.log("\n📊 Final results:", results);

  const results2 = await Promise.all(
    Array.from({ length: 10 }).map(async (_, index) => {
      return await testFn2(`\nlimiter2-${index}\n`, {
        arg2: `arg2-${index}-2\n`,
      });
    })
  );
  console.log("\n📊 Final results2:", results2);
};

test().catch(console.error);
