export interface Product {
  id: string;
  name: string;
  priceCop: number;
  basePriceCop?: number;
  priceCopOverride?: number | null;
  trackInventory: boolean;
  stock: number;
  minStock: number;
  sendToKds: boolean;
  stationKey?: string;
  stationId?: string | null;
  isActive: boolean;
  branchIsActive?: boolean;
  categoryId: string;
}

export interface Category {
  id: string;
  name: string;
  sortOrder: number;
  isActive: boolean;
  products: Product[];
}

export interface StationOption {
  id: string;
  name: string;
  key: string;
  isActive?: boolean;
}
