// Holds the Socket.io server so HTTP controllers can notify a room.
let io = null;

export const setIO = (server) => { io = server; };

export const emitToRoom = (roomId, event, payload) => {
    if (io) io.to(String(roomId)).emit(event, payload);
};
