const {createHash, timingSafeEqual} = require('node:crypto');

// Only runtime configuration is authoritative. No bundled credential or
// access-key-derived OAuth signing secret is permitted.
function createAuthConfig(getEnv) {
  function accessKeyHash() {
    const value = String(getEnv('AGENT_IDEAS_MCP_ACCESS_KEY_HASH') || '').trim().toLowerCase();
    return /^[a-f0-9]{64}$/.test(value) ? value : '';
  }
  function configuredSigningKey() {
    const value = String(getEnv('AGENT_IDEAS_MCP_SIGNING_KEY') || '').trim();
    const verifier = accessKeyHash();
    return value.length >= 32 && value.toLowerCase() !== verifier ? value : '';
  }
  function signingKey() {
    const value = configuredSigningKey();
    if (!value) throw new Error('Dedicated MCP OAuth signing key is not configured');
    return value;
  }
  function sameAccessKey(value) {
    const expected = accessKeyHash();
    if (!expected || typeof value !== 'string' || !value) return false;
    const actual = createHash('sha256').update(value).digest();
    return timingSafeEqual(actual, Buffer.from(expected, 'hex'));
  }
  function oauthConfigured() {
    return Boolean(accessKeyHash() && configuredSigningKey());
  }
  return {accessKeyHash, configuredSigningKey, signingKey, sameAccessKey, oauthConfigured};
}

module.exports = {createAuthConfig};
