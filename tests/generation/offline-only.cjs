// Install before loading any application modules. Specs can replace fetch
// with recorded data but accidental HTTP requests must fail locally.
const deny = () => {
    throw new Error('Network disabled for offline production tests');
};
require('node:net').Socket.prototype.connect = deny;
globalThis.fetch = deny;
