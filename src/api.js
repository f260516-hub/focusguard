// Pages talk to the service worker through one function. Outside the extension (the
// project's web page) the same pages run against an in-page demo instead.
const inExtension = Boolean(globalThis.chrome?.runtime?.id);
let demo;

export async function send(msg) {
  if (inExtension) return chrome.runtime.sendMessage(msg);
  demo ??= import('./demo.js').then((m) => m.createDemo());
  return (await demo)(msg);
}
