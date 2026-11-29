import { io, Socket } from 'socket.io-client';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { SOCKET_URL } from '../constants/config';

class SocketService {
  private socket: Socket | null = null;
  private onReconnectCallback: (() => void) | null = null;

  async connect(role: string, id: string, tokenParam?: string) {
    const token = tokenParam || (await AsyncStorage.getItem('token'));
    if (!this.socket) {
      this.socket = io(SOCKET_URL, {
        auth: { token: token || undefined },
        transports: ['websocket', 'polling'],
        reconnection: true,
        reconnectionDelay: 1000,
        reconnectionAttempts: Infinity,
      });

      this.socket.on('connect', () => {
        console.log('Connected to WebSocket server');
        this.socket?.emit('join', { role, id });
      });

      this.socket.on('reconnect', () => {
        console.log('WebSocket reconnected — re-joining rooms');
        this.socket?.emit('join', { role, id });
        if (this.onReconnectCallback) {
          this.onReconnectCallback();
        }
      });

      this.socket.on('disconnect', (reason) => {
        console.log(`Disconnected from WebSocket server (${reason})`);
      });
    } else if (this.socket.connected) {
      this.socket.emit('join', { role, id });
    }
  }

  joinRestaurant(restaurantId: string) {
    if (this.socket?.connected) {
      this.socket.emit('join_restaurant', { restaurant_id: restaurantId });
    } else {
      this.socket?.once('connect', () => {
        this.socket?.emit('join_restaurant', { restaurant_id: restaurantId });
      });
    }
  }

  setReconnectCallback(cb: () => void) {
    this.onReconnectCallback = cb;
  }

  disconnect() {
    if (this.socket) {
      this.socket.disconnect();
      this.socket = null;
    }
    this.onReconnectCallback = null;
  }

  getSocket(): Socket | null {
    return this.socket;
  }
}

const socketService = new SocketService();
export { socketService };
export default socketService;
