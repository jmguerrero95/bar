export const SOCKET_EVENTS = {
  TABLE_UPDATED: "table:updated",
  ORDER_UPDATED: "order:updated",
  KDS_ROUND_CREATED: "kds:round_created",
  KDS_ITEM_READY: "kds:item_ready",
  VOID_CREATED: "void:created",
  SHIFT_UPDATED: "shift:updated",
} as const;

export type SocketEventName = (typeof SOCKET_EVENTS)[keyof typeof SOCKET_EVENTS];