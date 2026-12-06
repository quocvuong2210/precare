import { AppState, type AppStateStatus, type NativeEventSubscription } from 'react-native';
import { buildConsultationWsUrl } from './consultation.service';
import type { WsClientEvent, WsServerEvent } from '../types/consultation.types';

const HEARTBEAT_INTERVAL_MS = 25_000;
const BASE_RECONNECT_DELAY_MS = 1_000;
const MAX_RECONNECT_DELAY_MS = 30_000;
const AUTH_ERROR_CLOSE_CODES = new Set<number>([4001, 4003]);

export type ConsultationEventListener = (event: WsServerEvent) => void;
export type ConnectionStateListener = (connected: boolean) => void;
export type TokenProvider = () => Promise<string | null>;

export class ConsultationSocketClient {
  private ws: WebSocket | null = null;
  private tokenProvider: TokenProvider | null = null;
  private eventListeners = new Set<ConsultationEventListener>();
  private connectionListeners = new Set<ConnectionStateListener>();
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private appStateSubscription: NativeEventSubscription | null = null;
  private reconnectAttempts = 0;
  private shouldReconnect = false;
  private isConnecting = false;
  private connected = false;
  private connectionEpoch = 0;

  async connect(tokenProvider: TokenProvider): Promise<void> {
    this.clearTimers();
    this.tokenProvider = tokenProvider;
    this.shouldReconnect = true;
    this.reconnectAttempts = 0;
    this.ensureAppStateListener();
    await this.openSocket();
  }

  disconnect(): void {
    this.connectionEpoch += 1;
    this.shouldReconnect = false;
    this.isConnecting = false;
    this.clearTimers();
    this.removeAppStateListener();

    if (this.ws) {
      this.ws.onopen = null;
      this.ws.onmessage = null;
      this.ws.onerror = null;
      this.ws.onclose = null;
      if (
        this.ws.readyState === WebSocket.OPEN ||
        this.ws.readyState === WebSocket.CONNECTING
      ) {
        this.ws.close(1000, 'Client disconnected');
      }
      this.ws = null;
    }

    this.setConnected(false);
  }

  isConnected(): boolean {
    return this.connected && this.ws?.readyState === WebSocket.OPEN;
  }

  subscribe(listener: ConsultationEventListener): () => void {
    this.eventListeners.add(listener);
    return () => {
      this.eventListeners.delete(listener);
    };
  }

  onConnectionChange(listener: ConnectionStateListener): () => void {
    this.connectionListeners.add(listener);
    return () => {
      this.connectionListeners.delete(listener);
    };
  }

  send(event: WsClientEvent): boolean {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      return false;
    }
    this.ws.send(JSON.stringify(event));
    return true;
  }

  private async openSocket(): Promise<void> {
    if (!this.shouldReconnect || !this.tokenProvider || this.isConnecting) {
      return;
    }
    if (
      this.ws &&
      (this.ws.readyState === WebSocket.OPEN ||
        this.ws.readyState === WebSocket.CONNECTING)
    ) {
      return;
    }

    this.isConnecting = true;
    const epoch = this.connectionEpoch;
    try {
      const token = await this.tokenProvider();
      if (
        !token ||
        !this.shouldReconnect ||
        epoch !== this.connectionEpoch ||
        AppState.currentState === 'background'
      ) {
        this.isConnecting = false;
        return;
      }

      const wsUrl = buildConsultationWsUrl(token);
      const socket = new WebSocket(wsUrl);
      this.ws = socket;

      socket.onopen = () => {
        this.isConnecting = false;
        this.reconnectAttempts = 0;
        this.setConnected(true);
        this.startHeartbeat();
      };

      socket.onmessage = (messageEvent) => {
        try {
          if (typeof messageEvent.data !== 'string') {
            return;
          }
          const parsed = JSON.parse(messageEvent.data) as WsServerEvent;
          if (!parsed || typeof parsed.event !== 'string') {
            return;
          }
          this.eventListeners.forEach((listener) => listener(parsed));
        } catch {
          // Ignore malformed server frames without logging PII
        }
      };

      socket.onerror = () => {
        this.isConnecting = false;
      };

      socket.onclose = (closeEvent) => {
        this.isConnecting = false;
        this.stopHeartbeat();
        this.ws = null;
        this.setConnected(false);

        if (AUTH_ERROR_CLOSE_CODES.has(closeEvent.code)) {
          this.shouldReconnect = false;
          return;
        }

        if (this.shouldReconnect && AppState.currentState !== 'background') {
          this.scheduleReconnect();
        }
      };
    } catch {
      this.isConnecting = false;
      if (this.shouldReconnect && AppState.currentState !== 'background') {
        this.scheduleReconnect();
      }
    }
  }

  private ensureAppStateListener(): void {
    if (this.appStateSubscription) {
      return;
    }
    this.appStateSubscription = AppState.addEventListener(
      'change',
      this.handleAppStateChange
    );
  }

  private removeAppStateListener(): void {
    if (this.appStateSubscription) {
      this.appStateSubscription.remove();
      this.appStateSubscription = null;
    }
  }

  private handleAppStateChange = (nextState: AppStateStatus): void => {
    if (nextState === 'active') {
      if (
        this.shouldReconnect &&
        (!this.ws || this.ws.readyState !== WebSocket.OPEN)
      ) {
        if (this.reconnectTimer) {
          clearTimeout(this.reconnectTimer);
          this.reconnectTimer = null;
        }
        this.reconnectAttempts = 0;
        void this.openSocket();
      }
      return;
    }

    if (nextState === 'background') {
      this.connectionEpoch += 1;
      this.clearTimers();
      this.isConnecting = false;
      if (this.ws) {
        this.ws.onopen = null;
        this.ws.onmessage = null;
        this.ws.onerror = null;
        this.ws.onclose = null;
        if (
          this.ws.readyState === WebSocket.OPEN ||
          this.ws.readyState === WebSocket.CONNECTING
        ) {
          this.ws.close(1000, 'App backgrounded');
        }
        this.ws = null;
      }
      this.setConnected(false);
    }
  };

  private startHeartbeat(): void {
    this.stopHeartbeat();
    this.heartbeatTimer = setInterval(() => {
      this.send({
        event: 'ping',
        payload: { timestamp: new Date().toISOString() },
      });
    }, HEARTBEAT_INTERVAL_MS);
  }

  private stopHeartbeat(): void {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }

  private scheduleReconnect(): void {
    if (this.reconnectTimer || !this.shouldReconnect) {
      return;
    }
    const delay = Math.min(
      BASE_RECONNECT_DELAY_MS * Math.pow(2, this.reconnectAttempts),
      MAX_RECONNECT_DELAY_MS
    );
    this.reconnectAttempts += 1;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      void this.openSocket();
    }, delay);
  }

  private clearTimers(): void {
    this.stopHeartbeat();
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  private setConnected(nextConnected: boolean): void {
    if (this.connected === nextConnected) {
      return;
    }
    this.connected = nextConnected;
    this.connectionListeners.forEach((listener) => listener(nextConnected));
  }
}

export const consultationSocket = new ConsultationSocketClient();
