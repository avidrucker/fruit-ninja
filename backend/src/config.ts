/**
 * Pages allowed to call this server from a browser (CORS), for both HTTP (/health) and the game
 * socket. Only the local frontend: this branch is for playing on your own machine.
 */
export const FRONTEND_ORIGINS = ['http://localhost:3050', 'http://127.0.0.1:3050'];
