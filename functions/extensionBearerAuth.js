'use strict';
// One shared parser for both Chrome extension API entrypoints.
async function authorizeExtensionBearer(header, authConfig, verifyScoped) {
  const match = /^Bearer\s+(\S+)\s*$/i.exec(String(header || ''));
  if (!match) return false;
  const token = match[1];
  if (authConfig.sameAccessKey(token)) return true;
  if (!token.startsWith('portalext.')) return false;
  return Boolean(await verifyScoped(token));
}
module.exports = { authorizeExtensionBearer };
