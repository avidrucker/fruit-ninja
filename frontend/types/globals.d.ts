// PIXI and io come from <script> tags (cdnjs), not imports; these give them their real types.
declare global {
  const PIXI: typeof import('pixi.js');
  const io: typeof import('socket.io-client').io;
}
export {};
