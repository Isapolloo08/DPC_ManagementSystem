import { io, Socket } from "socket.io-client";
import { useEffect, useState, useRef } from "react";
import { getApiBase } from "./api";
import { isGuideSandbox } from "./components/help/sandbox/runtime";

export const getSocketUrl = () => getApiBase().replace(/\/api\/?$/i, "");

const SOCKET_URL = getSocketUrl();

export const socket: Socket = io(SOCKET_URL, {
  transports: ["websocket", "polling"],
  autoConnect: false,
  reconnection: true,
  reconnectionAttempts: Infinity,
  reconnectionDelay: 1000,
  reconnectionDelayMax: 5000
});

export function setSocketAuthToken(token: string | null): void {
  if (isGuideSandbox()) return;
  if (!token) {
    socket.disconnect();
    socket.auth = {};
    return;
  }
  const currentToken = (socket.auth as { token?: string } | undefined)?.token;
  socket.auth = { token };
  if (socket.connected && currentToken !== token) socket.disconnect();
  if (!socket.connected) socket.connect();
}

socket.on("connect", () => {
  console.log("⚡ [Socket.IO Client] Connected to real-time server:", socket.id);
});

socket.on("disconnect", (reason) => {
  console.log("🔌 [Socket.IO Client] Disconnected from real-time server:", reason);
});

/**
 * Custom React hook to subscribe to Socket.IO events and automatically cleanup on unmount
 */
export function useSocketEvent<T = any>(
  eventName: string,
  handler: (data: T) => void,
  deps: any[] = []
) {
  const handlerRef = useRef(handler);
  handlerRef.current = handler;

  useEffect(() => {
    const listener = (data: T) => {
      if (handlerRef.current) {
        handlerRef.current(data);
      }
    };
    socket.on(eventName, listener);
    return () => {
      socket.off(eventName, listener);
    };
  }, [eventName, ...deps]);
}

/**
 * React hook to get live connection status
 */
export function useSocketConnection() {
  const [isConnected, setIsConnected] = useState<boolean>(socket.connected);

  useEffect(() => {
    const onConnect = () => setIsConnected(true);
    const onDisconnect = () => setIsConnected(false);

    socket.on("connect", onConnect);
    socket.on("disconnect", onDisconnect);

    setIsConnected(socket.connected);

    return () => {
      socket.off("connect", onConnect);
      socket.off("disconnect", onDisconnect);
    };
  }, []);

  return isConnected;
}
