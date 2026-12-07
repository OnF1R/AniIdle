// The Android debug build also runs on Chromium 70.
if (!globalThisAvailable()) window.globalThis = window;
function globalThisAvailable() { return typeof globalThis !== 'undefined'; }
if (!window.structuredClone) window.structuredClone = function (x) { return x === undefined ? undefined : JSON.parse(JSON.stringify(x)); };
if (!Object.fromEntries) Object.fromEntries = function (pairs) { var result = {}; for (var pair of pairs) result[pair[0]] = pair[1]; return result; };
if (!String.prototype.replaceAll) String.prototype.replaceAll = function (search, replacement) { return this.split(search).join(replacement); };
if (!Array.prototype.at) Array.prototype.at = function (index) { return this[index < 0 ? this.length + index : index]; };
