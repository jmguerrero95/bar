import { createContext, useContext, useEffect, useRef, useState, useCallback } from "react";
import type { ReactNode } from "react";
import { io, Socket } from "socket.io-client";
import { SOCKET_EVENTS } from "@app/shared";
import { syncOfflineQueue } from "./offline/offlineSync";

interface SocketContextValue {
  connected: boolean;
  subscribe: (event: string, handler: (payload: unknown) => void) => () => void;
}

const Ctx = createContext<SocketContextValue>({
  connected: false,
  subscribe: () => () => {},
});

export function SocketProvider({
  token,
  branchId,
  children,
}: {
  token: string | null;
  branchId: string | null;
  children: ReactNode;
}) {
  const socketRef = useRef<Socket | null>(null);
  const initialBranchRef = useRef<string | null>(branchId);
  const handlersRef = useRef<Map<string, Set<(p: unknown) => void>>>(new Map());
  const [connected, setConnected] = useState(false);

  useEffect(() => {
    if (!token) return;
    initialBranchRef.current = branchId;
    const socket = io("/", {
      auth: { token, ...(branchId ? { branchId } : {}) },
      transports: ["websocket", "polling"],
      reconnection: true,
    });
    socketRef.current = socket;

    socket.on("connect", () => {
      setConnected(true);
      if (initialBranchRef.current) {
        socket.emit("branch:switch", { branchId: initialBranchRef.current });
      }
    });
    socket.on("disconnect", () => setConnected(false));

    const handleManagerReconnect = () => {
      setConnected(true);
      if (initialBranchRef.current) {
        socket.emit("branch:switch", { branchId: initialBranchRef.current });
      }
      handlersRef.current.get("reconnect")?.forEach((h) => h(null));
      void syncOfflineQueue();
    };
    socket.io.on("reconnect", handleManagerReconnect);

    const allEvents = [...Object.values(SOCKET_EVENTS)];
    allEvents.forEach((ev) => {
      socket.on(ev, (payload: unknown) => {
        handlersRef.current.get(ev)?.forEach((h) => h(payload));
      });
    });

    return () => {
      socket.io.off("reconnect", handleManagerReconnect);
      socket.disconnect();
      socketRef.current = null;
      setConnected(false);
    };
  }, [token]);

  useEffect(() => {
    initialBranchRef.current = branchId;
    if (socketRef.current && socketRef.current.connected && branchId) {
      socketRef.current.emit("branch:switch", { branchId });
    }
  }, [branchId]);

  const subscribe = useCallback((event: string, handler: (payload: unknown) => void) => {
    if (!handlersRef.current.has(event)) handlersRef.current.set(event, new Set());
    handlersRef.current.get(event)!.add(handler);
    return () => {
      handlersRef.current.get(event)?.delete(handler);
    };
  }, []);

  return <Ctx.Provider value={{ connected, subscribe }}>{children}</Ctx.Provider>;
}

export function useSocketContext() {
  return useContext(Ctx);
}

export function useSocketEvent(event: string, handler: (payload: unknown) => void) {
  const { subscribe } = useSocketContext();
  const handlerRef = useRef(handler);
  handlerRef.current = handler;
  useEffect(() => {
    const wrapped = (payload: unknown) => handlerRef.current(payload);
    return subscribe(event, wrapped);
  }, [subscribe, event]);
}
