import { io, Socket } from 'socket.io-client';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { SOCKET_URL } from '../constants/config';

class SocketService {
  private socket: Socket | null = null;
  private onReconnectCallback: (() => void) | null = null;
  private currentIdentity: { role: string; id: string } | null = null;
  private currentRestaurantId: string | null = null;

  async connect(role: string, id: string, tokenParam?: string) {
    this.currentIdentity = { role, id };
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
        if (this.currentIdentity) {
          this.socket?.emit('join', this.currentIdentity);
        }
        if (this.currentRestaurantId) {
          this.socket?.emit('join_restaurant', { restaurant_id: this.currentRestaurantId });
        }
      });

      this.socket.on('reconnect', () => {
        console.log('WebSocket reconnected — re-joining rooms');
        if (this.currentIdentity) {
          this.socket?.emit('join', this.currentIdentity);
        }
        if (this.currentRestaurantId) {
          this.socket?.emit('join_restaurant', { restaurant_id: this.currentRestaurantId });
        }
        if (this.onReconnectCallback) {
          this.onReconnectCallback();
        }
      });

      this.socket.on('disconnect', (reason) => {
        console.log(`Disconnected from WebSocket server (${reason})`);
      });
    } else {
      this.socket.auth = { token: token || undefined };
      if (this.socket.connected) {
        this.socket.emit('join', { role, id });
      } else {
        this.socket.connect();
      }
    }
  }

  joinRestaurant(restaurantId: string) {
    this.currentRestaurantId = restaurantId;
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
    this.currentIdentity = null;
    this.currentRestaurantId = null;
    this.onReconnectCallback = null;
  }

  getSocket(): Socket | null {
    return this.socket;
  }
}

const socketService = new SocketService();
export { socketService };
export default socketService;
