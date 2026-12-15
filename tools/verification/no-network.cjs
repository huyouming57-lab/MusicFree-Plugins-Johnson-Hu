"use strict";
// Tripwire for accidental Node HTTP(S), fetch or UDP traffic in the offline
// harness. Not a security sandbox for running untrusted plugins.
const deny = () => {
  process.exitCode = 1;
  throw Error("network disabled by verification");
};
require("node:net").Socket.prototype.connect = deny;
require("node:dgram").Socket.prototype.send = deny;
globalThis.fetch = deny;
