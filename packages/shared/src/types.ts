import type { OrderItemStatus } from "./enums";

export interface KdsItemDto {
  id: string;
  productName: string;
  quantity: number;
  notes?: string | null;
  status: OrderItemStatus;
  roundNumber: number;
}

export interface TableSummaryDto {
  id: string;
  name: string;
  number: number;
  capacity: number;
  status: string;
  orderId: string | null;
  openedAt: string | null;
  totalCop: number;
  paidCop: number;
  waiterName: string | null;
}