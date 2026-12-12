// Settings from environment variables. A local backend-node/.env file is loaded when present (Docker passes
// the same variables through docker-compose instead; .env files are never copied into the image).
// Secrets never live in the code.
const fs = require('fs');
const path = require('path');

const ENV_FILE = path.join(__dirname, '..', '.env');
if (fs.existsSync(ENV_FILE) && typeof process.loadEnvFile === 'function') process.loadEnvFile(ENV_FILE);

const ROOT = path.join(__dirname, '..');
const env = k => (process.env[k] || '').trim();

// MongoDB address: MONGODB_URI as given (Atlas or any server), otherwise built from parts (Docker Compose).
// Building it here URL-encodes the user name and password, so any character is safe in them.
function mongoUri() {
  if (env('MONGODB_URI')) return env('MONGODB_URI');
  if (!env('MONGO_HOST')) return '';
  const db = env('MONGODB_DB') || 'vayu';
  const cred = env('MONGO_USER') ? encodeURIComponent(env('MONGO_USER')) + ':' + encodeURIComponent(process.env.MONGO_PASSWORD || '') + '@' : '';
  return `mongodb://${cred}${env('MONGO_HOST')}:${env('MONGO_PORT') || '27017'}/${encodeURIComponent(db)}${cred ? '?authSource=' + encodeURIComponent(db) : ''}`;
}

module.exports = {
  // schemas and seed files ship with the code; photos live in a separate folder (a Docker volume in production)
  DATA_DIR: path.join(ROOT, 'data'),
  UPLOADS: env('UPLOADS_DIR') || path.join(ROOT, 'data', 'uploads'),
  MONGODB_URI: mongoUri(),
  MONGODB_DB: env('MONGODB_DB') || 'vayu',
  PORT: Number(env('PORT') || 4000),
  API_KEY: env('API_KEY'),
  ADMIN_TOKEN: env('ADMIN_TOKEN'),
  CORS_ORIGIN: env('CORS_ORIGIN'),
  JWT_SECRET: env('JWT_SECRET'),
  // 1 only when the API sits behind the HTTPS proxy container (and is not reachable directly): client IPs for
  // rate limiting then come from the proxy's X-Forwarded-For header
  TRUST_PROXY: env('TRUST_PROXY') === '1',
};
