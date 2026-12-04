export const SOCKET_EVENTS = {
  TABLE_UPDATED: "table:updated",
  ZONE_UPDATED: "zone:updated",
  ORDER_UPDATED: "order:updated",
  KDS_ROUND_CREATED: "kds:round_created",
  KDS_ITEM_READY: "kds:item_ready",
  VOID_CREATED: "void:created",
  SHIFT_UPDATED: "shift:updated",
  PRINTER_STATUS: "printer:status",
  PRINT_JOB: "print:job",
  PRINT_ACK: "print:ack",
  HQ_ALERT: "hq:alert",
  DIAN_UPDATED: "dian:updated",
  COVER_UPDATED: "cover:updated",
  TELEGRAM_STATUS: "telegram:status",
  EVENT_UPDATED: "event:updated",
  OCCUPANCY_UPDATED: "occupancy:updated",
  RESERVATION_UPDATED: "reservation:updated",
} as const;

export type SocketEventName = (typeof SOCKET_EVENTS)[keyof typeof SOCKET_EVENTS];
