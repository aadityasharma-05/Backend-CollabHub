// Holds the Socket.io server so HTTP controllers can notify a room.
let io = null;

export const setIO = (server) => { io = server; };

export const emitToRoom = (roomId, event, payload) => {
    if (io) io.to(String(roomId)).emit(event, payload);
};

// Disconnects a user's sockets from a room (after they are removed or the room is deleted).
export const kickFromRoom = async (roomId, userId = null) => {
    if (!io) return;
    const sockets = await io.in(String(roomId)).fetchSockets();
    for (const s of sockets) {
        if (!userId || String(s.data?.userId) === String(userId)) {
            s.emit('removed-from-room', { projectId: String(roomId) });
            s.disconnect(true);
        }
    }
};
