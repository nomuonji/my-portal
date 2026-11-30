'use strict';
const { createHash, randomBytes, timingSafeEqual } = require('node:crypto');
const { getDocumentDb } = require('./documentDb');
const COLLECTION = 'chromeExtensionCredentials';
const DAYS = 90;
const digest = token => createHash('sha256').update(token).digest('hex');
function isOwner(user, getEnv) {
  const owner = String(getEnv('X_RESEARCH_MCP_OWNER_EMAIL') || '').trim().toLowerCase();
  return Boolean(owner && user?.email_verified === true && typeof user.email === 'string' && user.email.toLowerCase() === owner);
}
function makeStore(db = () => getDocumentDb('(default)'), now = Date.now) {
  const ref = () => db().collection(COLLECTION).doc('board-and-prompts');
  async function issue() {
    const token = 'portalext.' + randomBytes(32).toString('hex');
    const expiresAt = new Date(now() + DAYS * 86400000).toISOString();
    await ref().set({ digest: digest(token), issuedAt: new Date(now()).toISOString(), expiresAt });
    return { token, expiresAt };
  }
  async function revoke() { await ref().delete(); return { ok: true }; }
  async function verify(token) {
    if (!/^portalext\.[a-f0-9]{64}$/.test(token || '')) return false;
    const snap = await ref().get();
    if (!snap.exists) return false;
    const record = snap.data();
    if (!/^[a-f0-9]{64}$/.test(record.digest || '') || !(Date.parse(record.expiresAt) > now())) return false;
    return timingSafeEqual(Buffer.from(record.digest, 'hex'), Buffer.from(digest(token), 'hex'));
  }
  return { issue, revoke, verify };
}
module.exports = { ...makeStore(), makeStore, isOwner, COLLECTION };
