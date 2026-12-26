// @ts-check
/**
 * JSDoc aliases for the server's socket contract (backend/src/shared/protocol.ts), so the frontend
 * is type-checked against the same event names and payloads as the server.
 *
 * @typedef {import('../../../backend/src/shared/protocol').PlayerView} PlayerView
 * @typedef {import('../../../backend/src/shared/protocol').LaunchedFruit} LaunchedFruit
 * @typedef {import('../../../backend/src/shared/protocol').World} World
 * @typedef {import('../../../backend/src/shared/protocol').FieldPoint} FieldPoint
 * @typedef {import('../../../backend/src/shared/protocol').Seat} Seat
 * @typedef {import('../../../backend/src/shared/protocol').ClientToServerEvents} ClientToServerEvents
 * @typedef {import('../../../backend/src/shared/protocol').ServerToClientEvents} ServerToClientEvents
 * @typedef {import('socket.io-client').Socket<ServerToClientEvents, ClientToServerEvents>} GameSocket
 */
/** @typedef {import('../../../backend/src/shared/protocol').Ack<Seat>} SeatAck */
/** @typedef {import('../../../backend/src/shared/protocol').Ack} PlainAck */
/** @typedef {import('../../../backend/src/shared/protocol').Refusal} Refusal */
/** @typedef {import('../../../backend/src/shared/protocol').RefusalCode} RefusalCode */
export {};
