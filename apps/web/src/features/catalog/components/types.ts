export interface ComboComponentItem {
  id?: string;
  componentProductId: string;
  componentName?: string;
  quantity: number;
  unitCostCop?: number;
}

export interface Product {
  id: string;
  name: string;
  priceCop: number;
  basePriceCop?: number;
  priceCopOverride?: number | null;
  costCop?: number;
  trackInventory: boolean;
  stock: number;
  openPortions?: number;
  minStock: number;
  sendToKds: boolean;
  stationKey?: string;
  stationId?: string | null;
  isCombo?: boolean;
  isPortion?: boolean;
  parentProductId?: string | null;
  parentProductName?: string | null;
  portionsPerBottle?: number | null;
  trackBottleCount?: boolean;
  comboComponents?: ComboComponentItem[];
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
