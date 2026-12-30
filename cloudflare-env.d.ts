declare namespace Cloudflare {
  interface Env {
    DB?: D1Database;
    BUCKET?: R2Bucket;
    GEMINI_API_KEY?: string;
    NEWS_SETTINGS_OWNER_EMAIL?: string;
  }
}
