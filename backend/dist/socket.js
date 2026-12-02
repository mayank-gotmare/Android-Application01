import { Server as SocketIOServer, Socket } from 'socket.io';
import { Server as HttpServer } from 'http';
import { getAllowedOrigins } from './utils/cors.js';
import { authenticateSocketToken, authorizeRestaurantRoomJoin, resolveUserSocketRooms, verifyDeliveryLocationAccess, } from './utils/socketAuth.js';
let io;
export const initSocket = (server) => {
    io = new SocketIOServer(server, {
        cors: {
            origin: getAllowedOrigins(),
            methods: ['GET', 'POST'],
            credentials: true,
        },
    });
    io.use(async (socket, next) => {
        try {
            const authToken = typeof socket.handshake.auth?.token === 'string' ? socket.handshake.auth.token : '';
            socket.data.user = await authenticateSocketToken(authToken);
            return next();
        }
        catch (err) {
            return next(new Error(err?.message || 'Unauthorized'));
        }
    });
    io.on('connection', async (socket) => {
        const authenticatedUser = socket.data.user;
        if (!authenticatedUser) {
            socket.disconnect(true);
            return;
        }
        const joinVerifiedRooms = async () => {
            const rooms = await resolveUserSocketRooms(authenticatedUser);
            for (const room of rooms) {
                socket.join(room);
            }
            return rooms[0];
        };
        try {
            const primaryRoom = await joinVerifiedRooms();
            console.log(`Socket connected: ${socket.id} (${primaryRoom})`);
        }
        catch (err) {
            console.warn('[Socket] Initial room join failed:', err);
        }
        socket.on('join', async (data) => {
            if (!data || data.id !== authenticatedUser.id || data.role !== authenticatedUser.role) {
                return;
            }
            const primaryRoom = await joinVerifiedRooms();
            console.log(`Socket ${socket.id} confirmed room ${primaryRoom}`);
        });
        socket.on('join_restaurant', async (data) => {
            const restaurantId = typeof data?.restaurant_id === 'string' ? data.restaurant_id.trim() : '';
            if (!restaurantId)
                return;
            try {
                const authorized = await authorizeRestaurantRoomJoin(authenticatedUser, restaurantId);
                if (!authorized)
                    return;
                const room = `restaurant_${restaurantId}`;
                socket.join(room);
                console.log(`Socket ${socket.id} joined restaurant room ${room}`);
            }
            catch (err) {
                console.warn('[Socket] join_restaurant failed:', err);
            }
        });
        socket.on('update_location', async (data) => {
            const customerId = typeof data?.customerId === 'string' ? data.customerId.trim() : '';
            const orderId = typeof data?.orderId === 'string' ? data.orderId.trim() : '';
            const lat = Number(data?.lat);
            const lng = Number(data?.lng);
            if (!customerId ||
                !orderId ||
                !Number.isFinite(lat) ||
                !Number.isFinite(lng) ||
                lat < -90 ||
                lat > 90 ||
                lng < -180 ||
                lng > 180) {
                return;
            }
            try {
                const isAuthorized = await verifyDeliveryLocationAccess(authenticatedUser, orderId, customerId);
                if (!isAuthorized)
                    return;
                io?.to(`customer_${customerId}`).emit('rider_location_update', {
                    orderId,
                    lat,
                    lng,
                    timestamp: new Date().toISOString(),
                });
            }
            catch (err) {
                console.warn('[Socket] update_location verification failed:', err);
            }
        });
        socket.on('disconnect', () => {
            console.log(`Socket disconnected: ${socket.id}`);
        });
    });
    return io;
};
export const isSocketActive = () => Boolean(io);
export const getIO = () => {
    if (!io) {
        throw new Error('Socket.io not initialized!');
    }
    return io;
};
//# sourceMappingURL=socket.js.map