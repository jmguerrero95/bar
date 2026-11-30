import { useEffect, useRef } from "react";
import { io, Socket } from "socket.io-client";
import { SOCKET_EVENTS } from "@app/shared";

export type SocketEventHandler = (event: string, payload: unknown) => void;

export function useSocket(token: string | null, onEvent: SocketEventHandler) {
  const socketRef = useRef<Socket | null>(null);
  const onEventRef = useRef(onEvent);
  onEventRef.current = onEvent;

  useEffect(() => {
    if (!token) return;
    const socket = io("/", {
      auth: { token },
      transports: ["websocket", "polling"],
      reconnection: true,
    });
    socketRef.current = socket;

    const handler = (event: string) => (payload: unknown) => {
      onEventRef.current(event, payload);
    };

    Object.values(SOCKET_EVENTS).forEach((ev) => {
      socket.on(ev, handler(ev));
    });

    socket.on("connect", () => onEventRef.current("connect", null));
    socket.on("reconnect", () => onEventRef.current("reconnect", null));
    socket.on("disconnect", () => onEventRef.current("disconnect", null));

    return () => {
      socket.disconnect();
      socketRef.current = null;
    };
  }, [token]);

  return socketRef.current;
}